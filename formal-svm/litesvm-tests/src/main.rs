use {
    lean_svm_jit::{JitMode, LiteSVM as JitLiteSVM},
    litesvm::LiteSVM as RefLiteSVM,
    solana_account::Account,
    solana_address::Address,
    solana_instruction::{account_meta::AccountMeta, Instruction},
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::{versioned::VersionedTransaction, Transaction},
    std::{path::PathBuf, time::Instant},
};

const POLICY_ACCOUNT_SIZE: usize = 64;
const ONE_SOL: u64 = 1_000_000_000;
const BENCH_TXS: u64 = 1_000;
/// Canonical SPL Token-2022 program ID (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`)
const TOKEN_2022_BYTES: [u8; 32] = [
    6, 221, 246, 225, 238, 117, 143, 222, 24, 66, 93, 188, 228, 108, 205, 218,
    182, 26, 252, 77, 131, 185, 13, 39, 254, 189, 249, 40, 216, 161, 139, 252,
];

/// Enforces strict shipping sBPF v3 ELF64 header invariants (SIMD-0178 + SIMD-0189 +
/// SIMD-0377 + SIMD-0500): EM_BPF (247), e_entry == 0x100000000, e_flags == 3 (sBPF v3),
/// 1..=2 PT_LOAD program headers, zero PT_DYNAMIC.
fn assert_sbpf_v3_elf(name: &str, elf: &[u8]) {
    assert!(elf.len() >= 64, "{name}: ELF truncated (< 64 bytes)");
    assert_eq!(&elf[0..4], b"\x7fELF", "{name}: bad ELF magic");
    assert_eq!(elf[4], 2, "{name}: must be ELFCLASS64");
    assert_eq!(elf[5], 1, "{name}: must be ELFDATA2LSB");
    assert_eq!(
        u16::from_le_bytes(elf[16..18].try_into().unwrap()),
        3,
        "{name}: must be ET_DYN"
    );
    assert_eq!(
        u16::from_le_bytes(elf[18..20].try_into().unwrap()),
        247,
        "{name}: must be EM_BPF (247)"
    );
    assert_eq!(
        u64::from_le_bytes(elf[24..32].try_into().unwrap()),
        0x1_0000_0000,
        "{name}: e_entry must be 0x100000000"
    );
    assert_eq!(
        u64::from_le_bytes(elf[32..40].try_into().unwrap()),
        64,
        "{name}: e_phoff must be 64"
    );
    assert_eq!(
        u32::from_le_bytes(elf[48..52].try_into().unwrap()),
        3,
        "{name}: e_flags must be 3 (SBPFVersion::V3)"
    );
    let phnum = u16::from_le_bytes(elf[56..58].try_into().unwrap()) as usize;
    assert!(
        (1..=2).contains(&phnum),
        "{name}: strict sBPF v3 must have 1..=2 PHDRs, got {phnum}"
    );
    for i in 0..phnum {
        let off = 64 + i * 56;
        let p_type = u32::from_le_bytes(elf[off..off + 4].try_into().unwrap());
        assert_eq!(
            p_type, 1,
            "{name}: PHDR[{i}] must be PT_LOAD (1), got {p_type}"
        );
    }
}

fn load_policy_so() -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("build")
        .join("solshield_policy.so");
    let bytes = std::fs::read(&path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()));
    assert_sbpf_v3_elf("solshield_policy.so", &bytes);
    bytes
}

fn ix_init(
    program_id: Address,
    owner: Address,
    policy: Address,
    max_daily: u64,
    max_risk: u8,
    block_hooks: u8,
) -> Instruction {
    let mut data = Vec::with_capacity(11);
    data.push(0u8);
    data.extend_from_slice(&max_daily.to_le_bytes());
    data.push(max_risk);
    data.push(block_hooks);
    Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(policy, false),
        ],
        data,
    }
}

fn ix_set_lock(
    program_id: Address,
    owner: Address,
    policy: Address,
    locked: u8,
) -> Instruction {
    Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(policy, false),
        ],
        data: vec![1u8, locked],
    }
}

fn ix_verify_exec(
    program_id: Address,
    owner: Address,
    policy: Address,
    spend_lamports: u64,
    venice_risk: u8,
    has_hook: u8,
) -> Instruction {
    let mut data = Vec::with_capacity(11);
    data.push(2u8);
    data.extend_from_slice(&spend_lamports.to_le_bytes());
    data.push(venice_risk);
    data.push(has_hook);
    Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(policy, false),
        ],
        data,
    }
}

fn ix_verify_mint_tlv(
    program_id: Address,
    owner: Address,
    policy: Address,
    mint: Address,
    spend_lamports: u64,
    venice_risk: u8,
) -> Instruction {
    let mut data = Vec::with_capacity(10);
    data.push(3u8);
    data.extend_from_slice(&spend_lamports.to_le_bytes());
    data.push(venice_risk);
    Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(policy, false),
            AccountMeta::new_readonly(mint, false),
        ],
        data,
    }
}

/// Builds an extended SPL Token-2022 Mint account buffer:
/// 82B base mint (initialized=1 at [45]) + padding to 165 + ACCT_TYPE_MINT(1) at [165] + 4B TLV header + ext_len.
fn make_token2022_mint_data(ext_type: u16, ext_len: u16) -> Vec<u8> {
    let total_len = 166usize + 4 + ext_len as usize;
    assert_ne!(total_len, 355);
    let mut data = vec![0u8; total_len];
    data[45] = 1; // is_initialized = true
    data[165] = 1; // ACCT_TYPE_MINT
    data[166..168].copy_from_slice(&ext_type.to_le_bytes());
    data[168..170].copy_from_slice(&ext_len.to_le_bytes());
    data
}

fn send_ref(
    svm: &mut RefLiteSVM,
    payer: &Keypair,
    extra_signers: &[&Keypair],
    ix: Instruction,
) -> litesvm::types::TransactionResult {
    let blockhash = svm.latest_blockhash();
    let msg = Message::new(&[ix], Some(&payer.pubkey()));
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra_signers);
    let tx = Transaction::new(&signers, msg, blockhash);
    svm.send_transaction(tx)
}

fn send_jit(
    svm: &mut JitLiteSVM,
    payer: &Keypair,
    extra_signers: &[&Keypair],
    ix: Instruction,
) -> lean_svm_jit::TransactionResult {
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra_signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &signers).unwrap();
    svm.send_transaction(tx)
}

fn read_policy_state(data: &[u8]) -> (Vec<u8>, u64, u64, u64, u8, u8, u8, u8) {
    assert_eq!(data.len(), POLICY_ACCOUNT_SIZE);
    let owner = data[0..32].to_vec();
    let max_daily = u64::from_le_bytes(data[32..40].try_into().unwrap());
    let spent_today = u64::from_le_bytes(data[40..48].try_into().unwrap());
    let audited_count = u64::from_le_bytes(data[48..56].try_into().unwrap());
    let max_risk = data[56];
    let block_hooks = data[57];
    let locked = data[58];
    let initialized = data[59];
    (
        owner,
        max_daily,
        spent_today,
        audited_count,
        max_risk,
        block_hooks,
        locked,
        initialized,
    )
}

struct SuiteCus {
    init_cu: u64,
    exec1_cu: u64,
    exec2_cu: u64,
    lock_cu: u64,
    unlock_cu: u64,
    mint_tlv_cu: u64,
    final_state: Vec<u8>,
}

fn run_ref_suite(so: &[u8]) -> SuiteCus {
    let mut svm = RefLiteSVM::new();
    let payer = Keypair::new();
    let owner = Keypair::new();
    let attacker = Keypair::new();
    let program_id = Address::new_unique();
    let policy_addr = Address::new_unique();
    let bad_init_policy = Address::new_unique();
    let foreign_owner_policy = Address::new_unique();
    let token2022_id = Address::from(TOKEN_2022_BYTES);
    let safe_mint = Address::new_unique();
    let perm_delegate_mint = Address::new_unique();
    let transfer_hook_mint = Address::new_unique();

    svm.add_program(program_id, so).unwrap();
    svm.airdrop(&payer.pubkey(), 10 * ONE_SOL).unwrap();
    for addr in [policy_addr, bad_init_policy] {
        svm.set_account(
            addr,
            Account {
                lamports: 10_000_000,
                data: vec![0u8; POLICY_ACCOUNT_SIZE],
                owner: program_id,
                ..Default::default()
            },
        )
        .unwrap();
    }
    svm.set_account(
        foreign_owner_policy,
        Account {
            lamports: 10_000_000,
            data: vec![0u8; POLICY_ACCOUNT_SIZE],
            owner: Address::new_unique(),
            ..Default::default()
        },
    )
    .unwrap();
    for (addr, data) in [
        (safe_mint, make_token2022_mint_data(18, 64)),          // MetadataPointer (allowed)
        (perm_delegate_mint, make_token2022_mint_data(12, 32)), // PermanentDelegate (rejected)
        (transfer_hook_mint, make_token2022_mint_data(14, 64)), // TransferHook (rejected)
    ] {
        svm.set_account(
            addr,
            Account {
                lamports: 10_000_000,
                data,
                owner: token2022_id,
                ..Default::default()
            },
        )
        .unwrap();
    }

    let assert_ref_err = |res: litesvm::types::TransactionResult, expected: &str, label: &str| {
        let failed = res.expect_err(&format!("{label}: expected failure ({expected})"));
        let dbg = format!("{:?}", failed.err);
        assert!(
            dbg.contains(expected),
            "{label}: expected '{expected}', got '{dbg}'"
        );
    };

    // 02. Reject invalid init params
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), bad_init_policy, 5 * ONE_SOL, 101, 1)),
        "Custom(1)",
        "init risk > 100",
    );
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), bad_init_policy, 0, 40, 1)),
        "Custom(2)",
        "init max_daily == 0",
    );
    println!("[PASS] 02. Invalid Init Bounds Rejected   | Custom(1) risk>100 & Custom(2) cap=0");

    // 03. InitializePolicy
    let init_meta = send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 5 * ONE_SOL, 40, 1))
        .expect("InitializePolicy failed");
    let (stored_owner, max_daily, spent, count, max_risk, block_hooks, locked, init_flag) =
        read_policy_state(&svm.get_account(&policy_addr).unwrap().data);
    assert_eq!(stored_owner.as_slice(), owner.pubkey().as_ref());
    assert_eq!((max_daily, spent, count, max_risk, block_hooks, locked, init_flag), (5 * ONE_SOL, 0, 0, 40, 1, 0, 1));
    println!(
        "[PASS] 03. InitializePolicy (op=0)        | CUs = {:>4} | 64B state initialized",
        init_meta.compute_units_consumed
    );

    // 04. Reject double initialization
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 9 * ONE_SOL, 10, 0)),
        "AccountAlreadyInitialized",
        "re-initialize",
    );
    println!("[PASS] 04. Double Init Rejected           | AccountAlreadyInitialized");

    // 05. VerifyAndRecordExecution #1
    let exec1_meta = send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 2 * ONE_SOL, 25, 0))
        .expect("VerifyAndRecordExecution #1 failed");
    let (_, _, spent1, count1, _, _, _, _) = read_policy_state(&svm.get_account(&policy_addr).unwrap().data);
    assert_eq!((spent1, count1), (2 * ONE_SOL, 1));
    println!(
        "[PASS] 05. VerifyAndRecordExec #1 (2 SOL) | CUs = {:>4} | spent=2.0 SOL, count=1",
        exec1_meta.compute_units_consumed
    );

    // 06. VerifyAndRecordExecution #2
    let exec2_meta = send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 3 * ONE_SOL, 40, 0))
        .expect("VerifyAndRecordExecution #2 failed");
    let (_, _, spent2, count2, _, _, _, _) = read_policy_state(&svm.get_account(&policy_addr).unwrap().data);
    assert_eq!((spent2, count2), (5 * ONE_SOL, 2));
    println!(
        "[PASS] 06. VerifyAndRecordExec #2 (3 SOL) | CUs = {:>4} | spent=5.0 SOL (exact cap), count=2",
        exec2_meta.compute_units_consumed
    );

    // 07. Daily spend cap exceeded (+1L)
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 1, 10, 0)),
        "Custom(6)",
        "daily cap exceeded",
    );
    let (_, _, spent_cap, count_cap, _, _, _, _) = read_policy_state(&svm.get_account(&policy_addr).unwrap().data);
    assert_eq!((spent_cap, count_cap), (5 * ONE_SOL, 2));
    println!("[PASS] 07. Daily Spend Cap Enforced (+1L) | Custom(6) · state unchanged");

    // 08. Checked u64 wraparound overflow
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, u64::MAX, 10, 0)),
        "ArithmeticOverflow",
        "u64 wraparound overflow",
    );
    println!("[PASS] 08. u64 Overflow Rejected          | ArithmeticOverflow · zero wraparound");

    // 09. Venice AI risk score ceiling
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 41, 0)),
        "Custom(5)",
        "venice risk > max_risk",
    );
    println!("[PASS] 09. Venice Risk Ceiling Enforced   | Custom(5) (risk=41 > max=40)");

    // 10. Token-2022 unverified transfer hook
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 10, 1)),
        "Custom(4)",
        "unverified transfer hook",
    );
    println!("[PASS] 10. Transfer Hook Guard Enforced   | Custom(4) (unverified hook blocked)");

    // 11. Emergency circuit breaker lock & unlock
    let lock_meta = send_ref(&mut svm, &payer, &[&owner], ix_set_lock(program_id, owner.pubkey(), policy_addr, 1))
        .expect("SetEmergencyLock(1) failed");
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 0, 0)),
        "Custom(3)",
        "execution while locked",
    );
    let unlock_meta = send_ref(&mut svm, &payer, &[&owner], ix_set_lock(program_id, owner.pubkey(), policy_addr, 0))
        .expect("SetEmergencyLock(0) failed");
    println!(
        "[PASS] 11. Emergency Lock / Unlock (op=1) | CUs = {:>4} / {:>4} | Custom(3) blocks while locked",
        lock_meta.compute_units_consumed, unlock_meta.compute_units_consumed
    );

    // 12. Auth & ownership hardening
    let unsigned_ix = Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner.pubkey(), false),
            AccountMeta::new(policy_addr, false),
        ],
        data: vec![1u8, 1u8],
    };
    assert_ref_err(send_ref(&mut svm, &payer, &[], unsigned_ix), "MissingRequiredSignature", "unsigned owner");
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&attacker], ix_set_lock(program_id, attacker.pubkey(), policy_addr, 1)),
        "IllegalOwner",
        "attacker signer != owner",
    );
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), foreign_owner_policy, ONE_SOL, 30, 1)),
        "IllegalOwner",
        "foreign account owner",
    );
    println!("[PASS] 12. Auth & Ownership Hardening     | MissingRequiredSignature & IllegalOwner");

    // 13. On-chain Token-2022 TLV custody gate (op=3 VerifyWithMintTlv)
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, perm_delegate_mint, 0, 15)),
        "InvalidAccountData",
        "Token-2022 PermanentDelegate mint",
    );
    assert_ref_err(
        send_ref(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, transfer_hook_mint, 0, 15)),
        "InvalidAccountData",
        "Token-2022 TransferHook mint",
    );
    let mint_tlv_meta = send_ref(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, safe_mint, 0, 15))
        .expect("VerifyWithMintTlv safe MetadataPointer mint failed");
    let (_, _, spent_tlv, count_tlv, _, _, _, _) = read_policy_state(&svm.get_account(&policy_addr).unwrap().data);
    assert_eq!((spent_tlv, count_tlv), (5 * ONE_SOL, 3));
    println!(
        "[PASS] 13. Token-2022 TLV Gate (op=3)     | CUs = {:>4} | safe MetadataPointer OK · PermanentDelegate/Hook rejected",
        mint_tlv_meta.compute_units_consumed
    );

    let final_state = svm.get_account(&policy_addr).unwrap().data[32..].to_vec();
    SuiteCus {
        init_cu: init_meta.compute_units_consumed,
        exec1_cu: exec1_meta.compute_units_consumed,
        exec2_cu: exec2_meta.compute_units_consumed,
        lock_cu: lock_meta.compute_units_consumed,
        unlock_cu: unlock_meta.compute_units_consumed,
        mint_tlv_cu: mint_tlv_meta.compute_units_consumed,
        final_state,
    }
}

fn run_jit_suite(so: &[u8], mode: JitMode, expected: &SuiteCus) {
    let mut svm = JitLiteSVM::new().with_jit_mode(mode);
    let payer = Keypair::new();
    let owner = Keypair::new();
    let attacker = Keypair::new();
    let program_id = Address::new_unique();
    let policy_addr = Address::new_unique();
    let bad_init_policy = Address::new_unique();
    let foreign_owner_policy = Address::new_unique();
    let token2022_id = Address::from(TOKEN_2022_BYTES);
    let safe_mint = Address::new_unique();
    let perm_delegate_mint = Address::new_unique();
    let transfer_hook_mint = Address::new_unique();

    svm.add_program(program_id, so).expect("lean-svm-jit add_program failed");
    svm.airdrop(&payer.pubkey(), 10 * ONE_SOL).unwrap();
    for addr in [policy_addr, bad_init_policy] {
        svm.set_account(
            addr,
            Account {
                lamports: 10_000_000,
                data: vec![0u8; POLICY_ACCOUNT_SIZE],
                owner: program_id,
                ..Default::default()
            },
        )
        .unwrap();
    }
    svm.set_account(
        foreign_owner_policy,
        Account {
            lamports: 10_000_000,
            data: vec![0u8; POLICY_ACCOUNT_SIZE],
            owner: Address::new_unique(),
            ..Default::default()
        },
    )
    .unwrap();
    for (addr, data) in [
        (safe_mint, make_token2022_mint_data(18, 64)),
        (perm_delegate_mint, make_token2022_mint_data(12, 32)),
        (transfer_hook_mint, make_token2022_mint_data(14, 64)),
    ] {
        svm.set_account(
            addr,
            Account {
                lamports: 10_000_000,
                data,
                owner: token2022_id,
                ..Default::default()
            },
        )
        .unwrap();
    }

    // 02. Invalid init bounds rejected
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), bad_init_policy, 5 * ONE_SOL, 101, 1)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), bad_init_policy, 0, 40, 1)).is_err());

    // 03. InitializePolicy (exact CU parity)
    let init_meta = send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 5 * ONE_SOL, 40, 1))
        .expect("JIT InitializePolicy failed");
    assert_eq!(init_meta.compute_units_consumed, expected.init_cu, "Init CU mismatch ({mode:?})");

    // 04. Double init rejected
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 9 * ONE_SOL, 10, 0)).is_err());

    // 05 & 06. VerifyAndRecordExec #1 & #2 (exact CU parity)
    let exec1_meta = send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 2 * ONE_SOL, 25, 0))
        .expect("JIT VerifyAndRecordExec #1 failed");
    assert_eq!(exec1_meta.compute_units_consumed, expected.exec1_cu, "Exec1 CU mismatch ({mode:?})");

    let exec2_meta = send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 3 * ONE_SOL, 40, 0))
        .expect("JIT VerifyAndRecordExec #2 failed");
    assert_eq!(exec2_meta.compute_units_consumed, expected.exec2_cu, "Exec2 CU mismatch ({mode:?})");

    // 07-10. Policy rejections leave state untouched
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 1, 10, 0)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, u64::MAX, 10, 0)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 41, 0)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 10, 1)).is_err());

    // 11. Lock / reject / unlock (exact CU parity)
    let lock_meta = send_jit(&mut svm, &payer, &[&owner], ix_set_lock(program_id, owner.pubkey(), policy_addr, 1))
        .expect("JIT SetEmergencyLock(1) failed");
    assert_eq!(lock_meta.compute_units_consumed, expected.lock_cu, "Lock CU mismatch ({mode:?})");
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 0, 0)).is_err());
    let unlock_meta = send_jit(&mut svm, &payer, &[&owner], ix_set_lock(program_id, owner.pubkey(), policy_addr, 0))
        .expect("JIT SetEmergencyLock(0) failed");
    assert_eq!(unlock_meta.compute_units_consumed, expected.unlock_cu, "Unlock CU mismatch ({mode:?})");

    // 12. Auth & ownership hardening
    let unsigned_ix = Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner.pubkey(), false),
            AccountMeta::new(policy_addr, false),
        ],
        data: vec![1u8, 1u8],
    };
    assert!(send_jit(&mut svm, &payer, &[], unsigned_ix).is_err());
    assert!(send_jit(&mut svm, &payer, &[&attacker], ix_set_lock(program_id, attacker.pubkey(), policy_addr, 1)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), foreign_owner_policy, ONE_SOL, 30, 1)).is_err());

    // 13. On-chain Token-2022 TLV custody gate (op=3 VerifyWithMintTlv, exact CU parity)
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, perm_delegate_mint, 0, 15)).is_err());
    assert!(send_jit(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, transfer_hook_mint, 0, 15)).is_err());
    let mint_tlv_meta = send_jit(&mut svm, &payer, &[&owner], ix_verify_mint_tlv(program_id, owner.pubkey(), policy_addr, safe_mint, 0, 15))
        .expect("JIT VerifyWithMintTlv safe mint failed");
    assert_eq!(mint_tlv_meta.compute_units_consumed, expected.mint_tlv_cu, "VerifyWithMintTlv CU mismatch ({mode:?})");

    // Bit-exact post-state parity on bytes [32..64) + owner match
    let post = svm.get_account(&policy_addr).unwrap().data;
    assert_eq!(&post[0..32], owner.pubkey().as_ref());
    assert_eq!(&post[32..], expected.final_state.as_slice(), "Post-state bytes diverged ({mode:?})");
    println!(
        "[DIFF PASS] lean-svm-jit ({:<8?}) | 13/13 PASS | CUs = {}/{}/{}/{} | 0 CU delta · bit-exact 64B state",
        mode, init_meta.compute_units_consumed, lock_meta.compute_units_consumed, exec1_meta.compute_units_consumed, mint_tlv_meta.compute_units_consumed
    );
}

fn bench_ref(so: &[u8]) -> (f64, u64) {
    let mut svm = RefLiteSVM::new();
    let payer = Keypair::new();
    let owner = Keypair::new();
    let program_id = Address::new_unique();
    let policy_addr = Address::new_unique();
    svm.add_program(program_id, so).unwrap();
    svm.airdrop(&payer.pubkey(), 100 * ONE_SOL).unwrap();
    svm.set_account(
        policy_addr,
        Account {
            lamports: 10_000_000,
            data: vec![0u8; POLICY_ACCOUNT_SIZE],
            owner: program_id,
            ..Default::default()
        },
    )
    .unwrap();
    send_ref(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 10_000 * ONE_SOL, 40, 1)).unwrap();

    // Warmup
    send_ref(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 1, 10, 0)).unwrap();

    // Pre-build unique txs so we time pure VM send_transaction execution (not Ed25519 signing)
    let bh = svm.latest_blockhash();
    let txs: Vec<Transaction> = (2..(2 + BENCH_TXS))
        .map(|i| {
            let ix = ix_verify_exec(program_id, owner.pubkey(), policy_addr, i, 10, 0);
            let msg = Message::new(&[ix], Some(&payer.pubkey()));
            Transaction::new(&[&payer, &owner], msg, bh)
        })
        .collect();

    let start = Instant::now();
    let mut total_cu = 0u64;
    for tx in txs {
        let meta = svm.send_transaction(tx).unwrap();
        total_cu += meta.compute_units_consumed;
    }
    let elapsed_us = start.elapsed().as_secs_f64() * 1_000_000.0;
    (elapsed_us / BENCH_TXS as f64, total_cu / BENCH_TXS)
}

fn bench_jit(so: &[u8], mode: JitMode) -> (f64, u64) {
    let mut svm = JitLiteSVM::new().with_jit_mode(mode);
    let payer = Keypair::new();
    let owner = Keypair::new();
    let program_id = Address::new_unique();
    let policy_addr = Address::new_unique();
    svm.add_program(program_id, so).unwrap();
    svm.airdrop(&payer.pubkey(), 100 * ONE_SOL).unwrap();
    svm.set_account(
        policy_addr,
        Account {
            lamports: 10_000_000,
            data: vec![0u8; POLICY_ACCOUNT_SIZE],
            owner: program_id,
            ..Default::default()
        },
    )
    .unwrap();
    send_jit(&mut svm, &payer, &[&owner], ix_init(program_id, owner.pubkey(), policy_addr, 10_000 * ONE_SOL, 40, 1)).unwrap();

    // Warmup
    send_jit(&mut svm, &payer, &[&owner], ix_verify_exec(program_id, owner.pubkey(), policy_addr, 1, 10, 0)).unwrap();

    // Pre-build unique txs so we time pure VM send_transaction execution
    let bh = svm.latest_blockhash();
    let txs: Vec<VersionedTransaction> = (2..(2 + BENCH_TXS))
        .map(|i| {
            let ix = ix_verify_exec(program_id, owner.pubkey(), policy_addr, i, 10, 0);
            let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &bh);
            VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[&payer, &owner]).unwrap()
        })
        .collect();

    let start = Instant::now();
    let mut total_cu = 0u64;
    for tx in txs {
        let meta = svm.send_transaction(tx).unwrap();
        total_cu += meta.compute_units_consumed;
    }
    let elapsed_us = start.elapsed().as_secs_f64() * 1_000_000.0;
    (elapsed_us / BENCH_TXS as f64, total_cu / BENCH_TXS)
}

fn main() {
    let so = load_policy_so();
    println!(
        "[PASS] 01. Strict sBPF v3 ELF64 Header    | .so = {} B (SIMD-0178/0189/0377/0500)",
        so.len()
    );

    // 1. Reference LiteSVM 0.18.2 (13/13 tests)
    let ref_cus = run_ref_suite(&so);

    // 2. Differential parity against aeyakovenko/lean-svm-jit (Eager + OnTheFly lazy trace JIT)
    run_jit_suite(&so, JitMode::Eager, &ref_cus);
    run_jit_suite(&so, JitMode::OnTheFly, &ref_cus);

    // 3. 1,000-tx warm execution benchmark (LiteSVM 0.18.2 vs lean-svm-jit Eager & OnTheFly)
    let (ref_us, ref_avg_cu) = bench_ref(&so);
    let (eager_us, eager_avg_cu) = bench_jit(&so, JitMode::Eager);
    let (otf_us, otf_avg_cu) = bench_jit(&so, JitMode::OnTheFly);
    assert_eq!(eager_avg_cu, ref_avg_cu, "Benchmark Eager CU diverged");
    assert_eq!(otf_avg_cu, ref_avg_cu, "Benchmark OnTheFly CU diverged");

    println!("\n=== LITESVM vs LEAN-SVM-JIT SUMMARY (solshield_policy.so) ===");
    println!("Binary Size                 : {} bytes (sBPF v3 ELF64)", so.len());
    println!("InitializePolicy CUs        : {} CUs (0 delta across all 3 VMs)", ref_cus.init_cu);
    println!("SetEmergencyLock CUs        : {} CUs (0 delta across all 3 VMs)", ref_cus.lock_cu);
    println!("VerifyAndRecordExec CUs     : {} CUs (0 delta across all 3 VMs)", ref_cus.exec1_cu);
    println!("VerifyWithMintTlv (op=3) CUs: {} CUs (0 delta across all 3 VMs)", ref_cus.mint_tlv_cu);
    println!("Differential Parity         : 39/39 PASS (13 x LiteSVM + 13 x Eager JIT + 13 x OnTheFly JIT)");
    println!("--- Warm Throughput ({} VerifyAndRecordExec txs) ---", BENCH_TXS);
    println!("litesvm 0.18.2 (Agave sBPF) : {:>7.2} us/tx ({:>8.0} tx/s) | {} CUs/tx", ref_us, 1_000_000.0 / ref_us, ref_avg_cu);
    println!("lean-svm-jit (Eager x86-64) : {:>7.2} us/tx ({:>8.0} tx/s) | {} CUs/tx ({:.2}x vs litesvm)", eager_us, 1_000_000.0 / eager_us, eager_avg_cu, ref_us / eager_us);
    println!("lean-svm-jit (OnTheFly JIT) : {:>7.2} us/tx ({:>8.0} tx/s) | {} CUs/tx ({:.2}x vs litesvm)", otf_us, 1_000_000.0 / otf_us, otf_avg_cu, ref_us / otf_us);
}
