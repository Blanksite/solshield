use {
    litesvm::LiteSVM,
    solana_account::Account,
    solana_address::Address,
    solana_instruction::{account_meta::AccountMeta, Instruction},
    solana_keypair::Keypair,
    solana_message::Message,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::path::PathBuf,
};

const POLICY_ACCOUNT_SIZE: usize = 64;
const ONE_SOL: u64 = 1_000_000_000;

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

fn send_ix(
    svm: &mut LiteSVM,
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

fn read_policy_state(svm: &LiteSVM, policy: &Address) -> (Vec<u8>, u64, u64, u64, u8, u8, u8, u8) {
    let acc = svm.get_account(policy).expect("policy account missing");
    assert_eq!(acc.data.len(), POLICY_ACCOUNT_SIZE);
    let d = &acc.data;
    let owner = d[0..32].to_vec();
    let max_daily = u64::from_le_bytes(d[32..40].try_into().unwrap());
    let spent_today = u64::from_le_bytes(d[40..48].try_into().unwrap());
    let audited_count = u64::from_le_bytes(d[48..56].try_into().unwrap());
    let max_risk = d[56];
    let block_hooks = d[57];
    let locked = d[58];
    let initialized = d[59];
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

fn assert_err_contains(res: litesvm::types::TransactionResult, expected: &str, label: &str) {
    let failed = res.expect_err(&format!("{label}: expected transaction failure ({expected})"));
    let dbg = format!("{:?}", failed.err);
    assert!(
        dbg.contains(expected),
        "{label}: expected error containing '{expected}', got '{dbg}'"
    );
}

fn main() {
    let so = load_policy_so();
    println!(
        "[PASS] 01. Strict sBPF v3 ELF64 Header    | .so = {} B (SIMD-0178/0189/0377/0500)",
        so.len()
    );

    let mut svm = LiteSVM::new();
    let payer = Keypair::new();
    let owner = Keypair::new();
    let attacker = Keypair::new();
    let program_id = Address::new_unique();
    let policy_addr = Address::new_unique();
    let bad_init_policy = Address::new_unique();
    let foreign_owner_policy = Address::new_unique();

    svm.add_program(program_id, &so).unwrap();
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

    // 02. Reject invalid init params (maxRisk = 101 -> Custom(1), maxDaily = 0 -> Custom(2))
    let r_bad_risk = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_init(program_id, owner.pubkey(), bad_init_policy, 5 * ONE_SOL, 101, 1),
    );
    assert_err_contains(r_bad_risk, "Custom(1)", "init risk > 100");
    let r_bad_daily = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_init(program_id, owner.pubkey(), bad_init_policy, 0, 40, 1),
    );
    assert_err_contains(r_bad_daily, "Custom(2)", "init max_daily == 0");
    println!("[PASS] 02. Invalid Init Bounds Rejected   | Custom(1) risk>100 & Custom(2) cap=0");

    // 03. InitializePolicy happy path (5 SOL daily cap, max risk 40, block unknown hooks = 1)
    let init_meta = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_init(program_id, owner.pubkey(), policy_addr, 5 * ONE_SOL, 40, 1),
    )
    .expect("InitializePolicy failed");
    let (stored_owner, max_daily, spent, count, max_risk, block_hooks, locked, init_flag) =
        read_policy_state(&svm, &policy_addr);
    assert_eq!(stored_owner.as_slice(), owner.pubkey().as_ref());
    assert_eq!(max_daily, 5 * ONE_SOL);
    assert_eq!(spent, 0);
    assert_eq!(count, 0);
    assert_eq!(max_risk, 40);
    assert_eq!(block_hooks, 1);
    assert_eq!(locked, 0);
    assert_eq!(init_flag, 1);
    println!(
        "[PASS] 03. InitializePolicy (op=0)        | CUs = {:>4} | 64B state initialized",
        init_meta.compute_units_consumed
    );

    // 04. Reject double initialization
    let r_reinit = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_init(program_id, owner.pubkey(), policy_addr, 9 * ONE_SOL, 10, 0),
    );
    assert_err_contains(r_reinit, "AccountAlreadyInitialized", "re-initialize");
    println!("[PASS] 04. Double Init Rejected           | AccountAlreadyInitialized");

    // 05. VerifyAndRecordExecution #1: 2 SOL, risk 25, hook 0 -> succeeds
    let exec1_meta = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 2 * ONE_SOL, 25, 0),
    )
    .expect("VerifyAndRecordExecution #1 failed");
    let (_, _, spent1, count1, _, _, _, _) = read_policy_state(&svm, &policy_addr);
    assert_eq!(spent1, 2 * ONE_SOL);
    assert_eq!(count1, 1);
    println!(
        "[PASS] 05. VerifyAndRecordExec #1 (2 SOL) | CUs = {:>4} | spent=2.0 SOL, count=1",
        exec1_meta.compute_units_consumed
    );

    // 06. VerifyAndRecordExecution #2: +3 SOL (hits exact 5 SOL cap) -> succeeds
    let exec2_meta = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 3 * ONE_SOL, 40, 0),
    )
    .expect("VerifyAndRecordExecution #2 failed");
    let (_, _, spent2, count2, _, _, _, _) = read_policy_state(&svm, &policy_addr);
    assert_eq!(spent2, 5 * ONE_SOL);
    assert_eq!(count2, 2);
    println!(
        "[PASS] 06. VerifyAndRecordExec #2 (3 SOL) | CUs = {:>4} | spent=5.0 SOL (exact cap), count=2",
        exec2_meta.compute_units_consumed
    );

    // 07. Daily spend cap exceeded (+1 lamport over 5 SOL) -> Custom(6)
    let r_over_cap = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 1, 10, 0),
    );
    assert_err_contains(r_over_cap, "Custom(6)", "daily cap exceeded");
    let (_, _, spent_after_cap, count_after_cap, _, _, _, _) = read_policy_state(&svm, &policy_addr);
    assert_eq!(spent_after_cap, 5 * ONE_SOL);
    assert_eq!(count_after_cap, 2);
    println!("[PASS] 07. Daily Spend Cap Enforced (+1L) | Custom(6) · state unchanged");

    // 08. Checked u64 wraparound overflow -> ArithmeticOverflow
    let r_ovf = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, u64::MAX, 10, 0),
    );
    assert_err_contains(r_ovf, "ArithmeticOverflow", "u64 wraparound overflow");
    println!("[PASS] 08. u64 Overflow Rejected          | ArithmeticOverflow · zero wraparound");

    // 09. Venice AI risk score ceiling (41 > 40) -> Custom(5)
    let r_risk = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 41, 0),
    );
    assert_err_contains(r_risk, "Custom(5)", "venice risk > max_risk");
    println!("[PASS] 09. Venice Risk Ceiling Enforced   | Custom(5) (risk=41 > max=40)");

    // 10. Token-2022 unverified transfer hook (has_hook = 1) -> Custom(4)
    let r_hook = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 10, 1),
    );
    assert_err_contains(r_hook, "Custom(4)", "unverified transfer hook");
    println!("[PASS] 10. Transfer Hook Guard Enforced   | Custom(4) (unverified hook blocked)");

    // 11. Emergency circuit breaker lock & unlock (op = 1)
    let lock_meta = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_set_lock(program_id, owner.pubkey(), policy_addr, 1),
    )
    .expect("SetEmergencyLock(1) failed");
    let r_locked = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_verify_exec(program_id, owner.pubkey(), policy_addr, 0, 0, 0),
    );
    assert_err_contains(r_locked, "Custom(3)", "execution while locked");
    let unlock_meta = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_set_lock(program_id, owner.pubkey(), policy_addr, 0),
    )
    .expect("SetEmergencyLock(0) failed");
    println!(
        "[PASS] 11. Emergency Lock / Unlock (op=1) | CUs = {:>4} / {:>4} | Custom(3) blocks while locked",
        lock_meta.compute_units_consumed, unlock_meta.compute_units_consumed
    );

    // 12. Signer, owner, and program ownership hardening
    let unsigned_ix = Instruction {
        program_id,
        accounts: vec![
            AccountMeta::new_readonly(owner.pubkey(), false),
            AccountMeta::new(policy_addr, false),
        ],
        data: vec![1u8, 1u8],
    };
    let r_unsigned = send_ix(&mut svm, &payer, &[], unsigned_ix);
    assert_err_contains(r_unsigned, "MissingRequiredSignature", "unsigned owner");

    let r_attacker = send_ix(
        &mut svm,
        &payer,
        &[&attacker],
        ix_set_lock(program_id, attacker.pubkey(), policy_addr, 1),
    );
    assert_err_contains(r_attacker, "IllegalOwner", "attacker signer != owner");

    let r_foreign = send_ix(
        &mut svm,
        &payer,
        &[&owner],
        ix_init(program_id, owner.pubkey(), foreign_owner_policy, ONE_SOL, 30, 1),
    );
    assert_err_contains(r_foreign, "IllegalOwner", "foreign account owner");
    println!("[PASS] 12. Auth & Ownership Hardening     | MissingRequiredSignature & IllegalOwner");

    println!("\n=== LITESVM SUMMARY (solshield_policy.so) ===");
    println!("Binary Size             : {} bytes (sBPF v3 ELF64)", so.len());
    println!("InitializePolicy CUs    : {} CUs", init_meta.compute_units_consumed);
    println!("VerifyAndRecordExec CUs : {} CUs", exec1_meta.compute_units_consumed);
    println!("SetEmergencyLock CUs    : {} CUs", lock_meta.compute_units_consumed);
    println!("All 12 LiteSVM end-to-end tests PASSED.");
}
