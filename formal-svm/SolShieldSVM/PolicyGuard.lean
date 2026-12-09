/-
  SolShieldSVM.PolicyGuard
  Executable Solana sBPF v3 Policy Guardrail program written in Lean 4 on top of
  `aeyakovenko/lean-svm` Typed DSL (`svm_struct`, `svm_accounts`, `Token2022`),
  with kernel-checked pure Lean 4 safety theorems (`0 sorry`, `0 bv_decide`,
  strictly `[propext, Classical.choice, Quot.sound]`, Hygiene v3 audited).

  Compiles directly from Lean 4 LCNF IR into a certified Solana sBPF v3 ELF64 `.so`
  via `compileEntrypointCertified` (`--certify`) with zero heap allocations, zero Rust,
  and zero LLVM.

  Accounts:
    Core (`op = 0, 1, 2`):
      0. `[signer]`   Owner authority account
      1. `[writable]` Policy state account (owned by this program, exact 64 bytes)
    Token-2022 Custody TLV (`op = 3`):
      0. `[signer]`   Owner authority account
      1. `[writable]` Policy state account (owned by this program, exact 64 bytes)
      2. `[readonly]` Token-2022 mint account (extended TLV validated on-chain)

  64-byte Policy Account Layout (`svm_struct PolicyState`):
    [0..32)  owner Pubkey (32 bytes)
    [32..40) maxDailySpendLamports : UInt64
    [40..48) spentTodayLamports    : UInt64
    [48..56) auditedTxCount        : UInt64
    [56]     maxAllowedRiskScore   : UInt8 (<= 100)
    [57]     blockUnknownHooks     : UInt8 (0 or 1)
    [58]     emergencyLocked       : UInt8 (0 or 1)
    [59]     initialized           : UInt8 (1)
    [60..64) reserved              : UInt32 (4 bytes)

  Instructions:
    op = 0 (11 bytes): InitializePolicy (maxDaily: u64, maxRisk: u8, blockHooks: u8)
    op = 1 ( 2 bytes): SetEmergencyLock (locked: u8)
    op = 2 (11 bytes): VerifyAndRecordExecution (spend: u64, veniceRisk: u8, hasHook: u8)
    op = 3 (10 bytes): VerifyWithMintTlv (spend: u64, veniceRisk: u8) + on-chain Token-2022 TLV guard
-/
import LeanSVM
import LeanSVM.Verify
import LeanSVM.Verify.Hygiene

open LeanSVM
open LeanSVM.Token2022
open LeanSVM.Verify

namespace SolShieldSVM.PolicyGuard

abbrev POLICY_ACCOUNT_SIZE : UInt64 := 64

abbrev ERR_INVALID_RISK_THRESHOLD  : UInt64 := Err.custom 1
abbrev ERR_INVALID_DAILY_LIMIT     : UInt64 := Err.custom 2
abbrev ERR_EMERGENCY_LOCKED        : UInt64 := Err.custom 3
abbrev ERR_UNVERIFIED_HOOK_BLOCKED : UInt64 := Err.custom 4
abbrev ERR_RISK_EXCEEDS_POLICY     : UInt64 := Err.custom 5
abbrev ERR_DAILY_SPEND_EXCEEDED    : UInt64 := Err.custom 6

/-- Explicit 64-byte PolicyGuard account state layout (zero implicit padding). -/
svm_struct PolicyState where
  | owner           : pubkey @ 0
  | maxDaily        : u64    @ 32
  | spentToday      : u64    @ 40
  | auditedCount    : u64    @ 48
  | maxRisk         : u8     @ 56
  | blockHooks      : u8     @ 57
  | emergencyLocked : u8     @ 58
  | initialized     : u8     @ 59
  | reserved        : u32    @ 60

/-- Core 2-account instruction privileges (`op = 0, 1, 2`). -/
svm_accounts PolicyAccs where
  | owner  : signer
  | policy : writable, owned PolicyState.size

/-- Extended 3-account privileges including Token-2022 Mint account (`op = 3`). -/
svm_accounts PolicyMintAccs where
  | owner  : signer
  | policy : writable, owned PolicyState.size
  | mint   : readonly

/-- Initialize the 64-byte PolicyState account once. -/
@[inline] def processInit
    (pd uk : Ptr)
    (maxDaily : UInt64)
    (maxRisk blockHooks : UInt8) : SolanaM Unit := do
  let alreadyInit ← PolicyState.get_initialized pd
  SolanaM.require (alreadyInit == 0) Err.accountAlreadyInitialized
  SolanaM.require (maxRisk <= 100) ERR_INVALID_RISK_THRESHOLD
  SolanaM.require (maxDaily > 0) ERR_INVALID_DAILY_LIMIT
  PolicyState.copy_owner pd uk
  PolicyState.set_maxDaily pd maxDaily
  PolicyState.set_spentToday pd 0
  PolicyState.set_auditedCount pd 0
  PolicyState.set_maxRisk pd maxRisk
  PolicyState.set_blockHooks pd blockHooks
  PolicyState.set_emergencyLocked pd 0
  PolicyState.set_initialized pd 1

/-- Core `verify_and_record_execution` guardrail logic operating directly on `pd = dataPtr policy`.
    All safety checks execute BEFORE any state mutation so every rejection leaves memory unchanged. -/
@[inline] def verifyExecutionCore
    (pd : Ptr)
    (spendLamports : UInt64)
    (veniceRiskScore : UInt8)
    (hasUnverifiedHook : UInt8) : SolanaM Unit := do
  -- 1. Circuit breaker (emergency kill switch)
  let locked ← PolicyState.get_emergencyLocked pd
  SolanaM.require (locked == 0) ERR_EMERGENCY_LOCKED
  -- 2. Token-2022 unverified transfer hook guard
  let blockHooks ← PolicyState.get_blockHooks pd
  if blockHooks != 0 then
    SolanaM.require (hasUnverifiedHook == 0) ERR_UNVERIFIED_HOOK_BLOCKED
  -- 3. Venice AI risk score ceiling
  let maxRisk ← PolicyState.get_maxRisk pd
  SolanaM.require (veniceRiskScore <= maxRisk) ERR_RISK_EXCEEDS_POLICY
  -- 4. Checked u64 spend accumulation and daily cap enforcement
  let spent ← PolicyState.get_spentToday pd
  let maxDaily ← PolicyState.get_maxDaily pd
  let newSpent ← checkedAdd64 spent spendLamports
  SolanaM.require (newSpent <= maxDaily) ERR_DAILY_SPEND_EXCEEDED
  -- 5. Checked audit counter increment (checked before committing writes)
  let count ← PolicyState.get_auditedCount pd
  let nextCount ← checkedAdd64 count 1
  -- 6. Commit updated policy state
  PolicyState.set_spentToday pd newSpent
  PolicyState.set_auditedCount pd nextCount

/-- On-chain Token-2022 Mint TLV custody validation + policy guardrail execution. -/
@[noinline] def verifyExecutionWithMintTlv
    (mintAcc : AccountView)
    (pd : Ptr)
    (spendLamports : UInt64)
    (veniceRiskScore : UInt8) : SolanaM Unit := do
  let blockHooks ← PolicyState.get_blockHooks pd
  if blockHooks != 0 then
    LeanSVM.Token2022.requireSafeMintTlv mintAcc
  verifyExecutionCore pd spendLamports veniceRiskScore 0

/-- 3-account entrypoint helper for `op = 3` (VerifyWithMintTlv). -/
@[noinline] def processMintOp
    (input pd : Ptr)
    (spendLamports : UInt64)
    (veniceRiskScore : UInt8) : SolanaM Unit := do
  let (_ownerAcc, _policyAcc, mintAcc, _ix, _progId) ← PolicyMintAccs.unpack input
  verifyExecutionWithMintTlv mintAcc pd spendLamports veniceRiskScore

/-- Solana sBPF v3 program entrypoint compiled via `compileEntrypointCertified`. -/
def entrypoint (input : Ptr) : SolanaM Unit := do
  let (ownerAcc, policyAcc, ix, _progId) ← PolicyAccs.unpack input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  let op ← loadU8 ix.ptr 0
  let pd := AccountView.dataPtr policyAcc
  let uk := AccountView.keyPtr ownerAcc
  if op == 0 then
    SolanaM.require (ix.len >= 11) Err.invalidInstructionData
    let maxDaily ← loadU64 ix.ptr 1
    let maxRisk ← loadU8 ix.ptr 9
    let blockHooks ← loadU8 ix.ptr 10
    processInit pd uk maxDaily maxRisk blockHooks
  else
    let initFlag ← PolicyState.get_initialized pd
    SolanaM.require (initFlag == 1) Err.uninitializedAccount
    PolicyState.require_owner pd uk Err.illegalOwner
    if op == 1 then
      SolanaM.require (ix.len >= 2) Err.invalidInstructionData
      let locked ← loadU8 ix.ptr 1
      PolicyState.set_emergencyLocked pd locked
    else if op == 2 then
      SolanaM.require (ix.len >= 11) Err.invalidInstructionData
      let spendLamports ← loadU64 ix.ptr 1
      let veniceRisk ← loadU8 ix.ptr 9
      let hasHook ← loadU8 ix.ptr 10
      verifyExecutionCore pd spendLamports veniceRisk hasHook
    else if op == 3 then
      SolanaM.require (ix.len >= 10) Err.invalidInstructionData
      let spendLamports ← loadU64 ix.ptr 1
      let veniceRisk ← loadU8 ix.ptr 9
      processMintOp input pd spendLamports veniceRisk
    else
      SolanaM.fail Err.invalidInstructionData

/-! ### Machine-Checked Pure Kernel Safety & State-Transition Theorems
    Zero `sorry`, zero `bv_decide`, strictly `[propext, Classical.choice, Quot.sound]`. -/

/-- Theorem 1: Emergency circuit breaker unconditionally halts execution with
    `ERR_EMERGENCY_LOCKED` and leaves SVM memory completely untouched. -/
theorem policy_svm_emergency_lock_blocks_execution
    (pd spendLamports : UInt64) (veniceRisk hasHook : UInt8) (s : SvmState)
    (hLocked : (PolicyState.read s pd).emergencyLocked ≠ 0) :
    SolanaM.runEntry (verifyExecutionCore pd spendLamports veniceRisk hasHook) s =
      (ERR_EMERGENCY_LOCKED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore PolicyState.get_emergencyLocked
    loadU8 rawLoadU8 SolanaM.require SolanaM.fail
  dsimp only [PolicyState.read] at hLocked
  simp only [Bind.bind, SolanaM.bind, beq_iff_eq, hLocked, ↓reduceIte]

/-- Theorem 2: Unverified Token-2022 transfer hooks are unconditionally rejected
    whenever the hook guard is active, leaving SVM memory unchanged. -/
theorem policy_svm_unverified_hook_blocked
    (pd spendLamports : UInt64) (veniceRisk hasHook : UInt8) (s : SvmState)
    (hUnlocked : (PolicyState.read s pd).emergencyLocked = 0)
    (hGuardOn : (PolicyState.read s pd).blockHooks ≠ 0)
    (hHasHook : hasHook ≠ 0) :
    SolanaM.runEntry (verifyExecutionCore pd spendLamports veniceRisk hasHook) s =
      (ERR_UNVERIFIED_HOOK_BLOCKED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore PolicyState.get_emergencyLocked
    PolicyState.get_blockHooks loadU8 rawLoadU8 SolanaM.require SolanaM.fail
  dsimp only [PolicyState.read] at hUnlocked hGuardOn
  simp only [Bind.bind, SolanaM.bind, SolanaM.pure,
    hUnlocked, hGuardOn, hHasHook, beq_self_eq_true, beq_iff_eq, bne_iff_ne, ne_eq,
    not_false_eq_true, ↓reduceIte]

/-- Theorem 3: Any Venice AI risk score strictly above `maxRisk` is
    unconditionally rejected with `ERR_RISK_EXCEEDS_POLICY` and zero memory mutation. -/
theorem policy_svm_risk_exceeds_policy_rejected
    (pd spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : (PolicyState.read s pd).emergencyLocked = 0)
    (hNoHook : (PolicyState.read s pd).blockHooks = 0)
    (hRiskHigh : ¬ (veniceRisk ≤ (PolicyState.read s pd).maxRisk)) :
    SolanaM.runEntry (verifyExecutionCore pd spendLamports veniceRisk 0) s =
      (ERR_RISK_EXCEEDS_POLICY, s) := by
  unfold SolanaM.runEntry verifyExecutionCore PolicyState.get_emergencyLocked
    PolicyState.get_blockHooks PolicyState.get_maxRisk loadU8 rawLoadU8
    SolanaM.require SolanaM.fail
  dsimp only [PolicyState.read] at hUnlocked hNoHook hRiskHigh
  simp only [Bind.bind, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskHigh, beq_self_eq_true, bne_self_eq_false,
    decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 4: u64 wraparound overflow on `spentToday + spendLamports` is always
    rejected with `Err.arithmeticOverflow` and leaves SVM memory unchanged. -/
theorem policy_svm_spend_overflow_rejected
    (pd spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : (PolicyState.read s pd).emergencyLocked = 0)
    (hNoHook : (PolicyState.read s pd).blockHooks = 0)
    (hRiskOk : veniceRisk ≤ (PolicyState.read s pd).maxRisk)
    (hOvf : ¬ ((PolicyState.read s pd).spentToday + spendLamports ≥
               (PolicyState.read s pd).spentToday)) :
    SolanaM.runEntry (verifyExecutionCore pd spendLamports veniceRisk 0) s =
      (Err.arithmeticOverflow, s) := by
  unfold SolanaM.runEntry verifyExecutionCore PolicyState.get_emergencyLocked
    PolicyState.get_blockHooks PolicyState.get_maxRisk PolicyState.get_spentToday
    PolicyState.get_maxDaily checkedAdd64 loadU8 loadU64 rawLoadU8 rawLoadU64
    SolanaM.require SolanaM.fail
  dsimp only [PolicyState.read] at hUnlocked hNoHook hRiskOk hOvf
  simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskOk, hOvf, beq_self_eq_true, bne_self_eq_false,
    decide_true, decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 5: Exceeding `maxDaily` is unconditionally rejected with
    `ERR_DAILY_SPEND_EXCEEDED` and leaves SVM memory completely unchanged. -/
theorem policy_svm_daily_cap_exceeded_rejected
    (pd spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : (PolicyState.read s pd).emergencyLocked = 0)
    (hNoHook : (PolicyState.read s pd).blockHooks = 0)
    (hRiskOk : veniceRisk ≤ (PolicyState.read s pd).maxRisk)
    (hNoOvf : (PolicyState.read s pd).spentToday + spendLamports ≥
              (PolicyState.read s pd).spentToday)
    (hOverCap : ¬ ((PolicyState.read s pd).spentToday + spendLamports ≤
                   (PolicyState.read s pd).maxDaily)) :
    SolanaM.runEntry (verifyExecutionCore pd spendLamports veniceRisk 0) s =
      (ERR_DAILY_SPEND_EXCEEDED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore PolicyState.get_emergencyLocked
    PolicyState.get_blockHooks PolicyState.get_maxRisk PolicyState.get_spentToday
    PolicyState.get_maxDaily checkedAdd64 loadU8 loadU64 rawLoadU8 rawLoadU64
    SolanaM.require SolanaM.fail
  dsimp only [PolicyState.read] at hUnlocked hNoHook hRiskOk hNoOvf hOverCap
  simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskOk, hNoOvf, hOverCap, beq_self_eq_true, bne_self_eq_false,
    decide_true, decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 6: Non-signer transactions are unconditionally rejected at entrypoint
    level (`PolicyAccs.unpack`) with `Err.missingRequiredSignature` and zero memory mutation. -/
theorem policy_svm_unsigned_rejected
    (input ownerAcc policyAcc : AccountView) (ix : LeanSVM.ByteSlice) (progId : Ptr) (s : SvmState)
    (hParse : Input.parseStrict2 input Err.invalidAccountData s = .ok (ownerAcc, policyAcc, ix, progId) s)
    (hUnsigned : s.readU8 (ownerAcc + ABI.accIsSignerOffset) = 0) :
    SolanaM.runEntry (entrypoint input) s =
      (Err.missingRequiredSignature, s) := by
  have hUnpack : PolicyAccs.unpack input s = .err Err.missingRequiredSignature s := by
    unfold PolicyAccs.unpack unpack2
    dsimp only [Bind.bind, SolanaM.bind]
    rw [hParse]
    unfold checkSigner AccountView.requireSigner AccountView.isSigner rawLoadU8 SolanaM.require SolanaM.fail
    simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
      hUnsigned, bne_self_eq_false, Bool.false_eq_true, ↓reduceIte]
  unfold SolanaM.runEntry entrypoint
  dsimp only [Bind.bind, SolanaM.bind]
  rw [hUnpack]

/-- Theorem 7: Pure-record functional correctness & tight memory-frame invariant for `verifyExecutionCore`:
    any halting success implies all policy guards held and only `spentToday` and `auditedCount` mutate. -/
theorem policy_svm_verify_exec_spec
    {pd spendLamports : UInt64} {veniceRiskScore hasUnverifiedHook : UInt8}
    {s s' : SvmState} (hv : SpanValid pd PolicyState.size)
    (h : verifyExecutionCore pd spendLamports veniceRiskScore hasUnverifiedHook s = .ok () s') :
    let st0 := PolicyState.read s pd
    let st1 := PolicyState.read s' pd
    st0.emergencyLocked = 0 ∧
    (st0.blockHooks ≠ 0 → hasUnverifiedHook = 0) ∧
    veniceRiskScore.toNat ≤ st0.maxRisk.toNat ∧
    st0.spentToday.toNat + spendLamports.toNat < 2 ^ 64 ∧
    st0.spentToday.toNat + spendLamports.toNat ≤ st0.maxDaily.toNat ∧
    st0.auditedCount.toNat + 1 < 2 ^ 64 ∧
    st1 = { st0 with
      spentToday := st0.spentToday + spendLamports
      auditedCount := st0.auditedCount + 1 } ∧
    MemStackOr s s' (fun x =>
      inFieldSpans pd [⟨PolicyState.spentTodayOff, 8⟩] x ∨
      inFieldSpans pd [⟨PolicyState.auditedCountOff, 8⟩] x) := by
  unfold verifyExecutionCore at h
  obtain ⟨locked, hGetLock, h⟩ := SvmPeel.bind_pureM_ok h
  obtain ⟨hLock0, h⟩ := SvmPeel.bind_require_ok h
  have hLockEq : locked = (PolicyState.read s pd).emergencyLocked :=
    ((PolicyState.get_emergencyLocked_ok_iff pd locked s s).mp hGetLock).1
  have hLockZero : (PolicyState.read s pd).emergencyLocked = 0 := by
    rw [← hLockEq]; exact beq_iff_eq.mp hLock0
  obtain ⟨bh, hGetBh, h⟩ := SvmPeel.bind_pureM_ok h
  have hBhEq : bh = (PolicyState.read s pd).blockHooks :=
    ((PolicyState.get_blockHooks_ok_iff pd bh s s).mp hGetBh).1
  have hHookGuard : (PolicyState.read s pd).blockHooks ≠ 0 → hasUnverifiedHook = 0 := by
    intro hNe
    have hBne : (bh != 0) = true := bne_iff_ne.mpr (hBhEq ▸ hNe)
    simp only [hBne, ↓reduceIte] at h
    obtain ⟨hHookB, _⟩ := SvmPeel.bind_require_ok h
    exact beq_iff_eq.mp hHookB
  have hAfterHook : (do
      let maxRisk ← PolicyState.get_maxRisk pd
      SolanaM.require (veniceRiskScore <= maxRisk) ERR_RISK_EXCEEDS_POLICY
      let spent ← PolicyState.get_spentToday pd
      let maxDaily ← PolicyState.get_maxDaily pd
      let newSpent ← checkedAdd64 spent spendLamports
      SolanaM.require (newSpent <= maxDaily) ERR_DAILY_SPEND_EXCEEDED
      let count ← PolicyState.get_auditedCount pd
      let nextCount ← checkedAdd64 count 1
      PolicyState.set_spentToday pd newSpent
      PolicyState.set_auditedCount pd nextCount) s = .ok () s' := by
    by_cases hBne : (bh != 0) = true
    · simp only [hBne, ↓reduceIte] at h
      exact (SvmPeel.bind_require_ok h).2
    · simp only [hBne, Bool.false_eq_true, ↓reduceIte] at h
      exact h
  obtain ⟨mr, hGetMr, hAfterHook⟩ := SvmPeel.bind_pureM_ok hAfterHook
  obtain ⟨hRiskB, hAfterHook⟩ := SvmPeel.bind_require_ok hAfterHook
  have hMrEq : mr = (PolicyState.read s pd).maxRisk :=
    ((PolicyState.get_maxRisk_ok_iff pd mr s s).mp hGetMr).1
  have hRiskNat : veniceRiskScore.toNat ≤ (PolicyState.read s pd).maxRisk.toNat := by
    rw [← hMrEq]
    exact UInt8.le_iff_toNat_le.mp (of_decide_eq_true hRiskB)
  obtain ⟨sp, hGetSp, hAfterHook⟩ := SvmPeel.bind_pureM_ok hAfterHook
  have hSpEq : sp = (PolicyState.read s pd).spentToday :=
    ((PolicyState.get_spentToday_ok_iff pd sp s s).mp hGetSp).1
  obtain ⟨md, hGetMd, hAfterHook⟩ := SvmPeel.bind_pureM_ok hAfterHook
  have hMdEq : md = (PolicyState.read s pd).maxDaily :=
    ((PolicyState.get_maxDaily_ok_iff pd md s s).mp hGetMd).1
  obtain ⟨newSpent, hAddSp, hAfterHook⟩ := SvmPeel.bind_pureM_ok hAfterHook
  obtain ⟨hSpOvf, rfl, hSpNat, _⟩ := (checkedAdd64_ok_iff sp spendLamports newSpent s s).mp hAddSp
  obtain ⟨hCapB, hAfterHook⟩ := SvmPeel.bind_require_ok hAfterHook
  have hCapNat : (PolicyState.read s pd).spentToday.toNat + spendLamports.toNat ≤
      (PolicyState.read s pd).maxDaily.toNat := by
    rw [← hSpEq, ← hMdEq, ← hSpNat]
    exact UInt64.le_iff_toNat_le.mp (of_decide_eq_true hCapB)
  obtain ⟨cnt, hGetCnt, hAfterHook⟩ := SvmPeel.bind_pureM_ok hAfterHook
  have hCntEq : cnt = (PolicyState.read s pd).auditedCount :=
    ((PolicyState.get_auditedCount_ok_iff pd cnt s s).mp hGetCnt).1
  obtain ⟨nextCount, hAddCnt, hWrites⟩ := SvmPeel.bind_pureM_ok hAfterHook
  obtain ⟨hCntOvf, rfl, _, _⟩ := (checkedAdd64_ok_iff cnt 1 nextCount s s).mp hAddCnt
  obtain ⟨_, s1, hSetSp, hSetCnt⟩ := (bind_ok_iff _ _ () s s').mp hWrites
  have ⟨hr1, hw1⟩ := PolicyState.read_after_set_spentToday pd (sp + spendLamports) s s1 hv hSetSp
  have ⟨hr2, hw2⟩ := PolicyState.read_after_set_auditedCount pd (cnt + 1) s1 s' hv hSetCnt
  have hReadEq : PolicyState.read s' pd =
      { PolicyState.read s pd with
        spentToday := (PolicyState.read s pd).spentToday + spendLamports
        auditedCount := (PolicyState.read s pd).auditedCount + 1 } := by
    rw [hr2, hr1, ← hSpEq, ← hCntEq]
  have hFrame : MemStackOr s s' (fun x =>
      inFieldSpans pd [⟨PolicyState.spentTodayOff, 8⟩] x ∨
      inFieldSpans pd [⟨PolicyState.auditedCountOff, 8⟩] x) := by
    unfold StructMemWrites at hw1 hw2
    exact MemStackOr.trans hw1 hw2
  refine ⟨hLockZero, hHookGuard, hRiskNat, ?_, hCapNat, ?_, hReadEq, hFrame⟩
  · rwa [← hSpEq]
  · rwa [← hCntEq]

/-- Theorem 8: On-chain Token-2022 TLV custody gate (`op = 3`): any mint carrying a rejected
    extension (e.g. `PermanentDelegate`, `TransferHook`, `NonTransferable`, `TransferFeeConfig`,
    `MintCloseAuthority`, `ConfidentialTransferMint`, `Pausable`, `PermissionedBurn`) at a
    reachable TLV entry prevents `verifyExecutionWithMintTlv` from succeeding when `blockHooks ≠ 0`. -/
theorem policy_svm_token2022_rejected_extension_blocked
    {mintAcc : AccountView} {pd spendLamports : UInt64} {veniceRiskScore : UInt8}
    {s s' : SvmState} {target : UInt16} {payload : UInt64}
    (hGuardOn : (PolicyState.read s pd).blockHooks ≠ 0)
    (hRejected : isRejectedMintExtension target = true)
    (hEntry : Token2022Specs.ExtensionAt s (AccountView.dataPtr mintAcc) target
      (s.readU64 (mintAcc + ABI.accDataLenOffset) - TLV_START_OFF) TLV_START_OFF payload) :
    verifyExecutionWithMintTlv mintAcc pd spendLamports veniceRiskScore s ≠ .ok () s' := by
  intro h
  unfold verifyExecutionWithMintTlv at h
  obtain ⟨bh, hGetBh, h⟩ := SvmPeel.bind_pureM_ok h
  have hBhEq : bh = (PolicyState.read s pd).blockHooks :=
    ((PolicyState.get_blockHooks_ok_iff pd bh s s).mp hGetBh).1
  have hBne : (bh != 0) = true := bne_iff_ne.mpr (hBhEq ▸ hGuardOn)
  simp only [hBne, ↓reduceIte] at h
  obtain ⟨_, hSafe, _⟩ := SvmPeel.bind_pureM_ok h
  exact Token2022Specs.requireSafeMintTlv_rejects hRejected hEntry hSafe

/-- Theorem 9 (Full Agave Chain Soundness for `op = 2`):
    Any transaction that halts cleanly at `entrypoint` with `op = 2` (`VerifyAndRecordExecution`)
    requires an unforgeable `owner ∈ signers`, an initialized program-owned 64-byte policy account
    whose stored owner matches `owner`, enforces every security guard without overflow, mutates
    only `policy`'s `spentToday` (+spend) and `auditedCount` (+1) via `commitTx`, and leaves every
    non-dirty chain account untouched. -/
theorem policy_svm_op2_chain_sound
    {c : Chain} {metas : List TxAccMeta} {signers : List Pubkey} {ix : ByteArray} {progId : Pubkey}
    (hB : AgaveTxBounds c metas signers ix) (hFit : 1 ≤ ix.size) (hOp : byteArrayRead ix 0 = 2)
    {sPost : SvmState}
    (h : entrypoint ACC_MEM_LO (serializeTx c metas signers ix progId) = .ok () sPost) :
    ∃ u : PolicyAccs.Bundle c metas signers ix progId, ∃ p' : ChainAcct,
      let st0 := PolicyState.readBytes u.policyAcct.data
      let spend := u.tx.sPre.readU64 (afterAccsPtr ACC_MEM_LO u.tx.specs + 8 + 1)
      let risk := u.tx.sPre.readU8 (afterAccsPtr ACC_MEM_LO u.tx.specs + 8 + 9)
      let hook := u.tx.sPre.readU8 (afterAccsPtr ACC_MEM_LO u.tx.specs + 8 + 10)
      u.ownerKey ∈ signers ∧
      st0.initialized = 1 ∧
      st0.owner = u.ownerKey ∧
      st0.emergencyLocked = 0 ∧
      (st0.blockHooks ≠ 0 → hook = 0) ∧
      risk.toNat ≤ st0.maxRisk.toNat ∧
      st0.spentToday.toNat + spend.toNat < 2 ^ 64 ∧
      st0.spentToday.toNat + spend.toNat ≤ st0.maxDaily.toNat ∧
      st0.auditedCount.toNat + 1 < 2 ^ 64 ∧
      (commitTx c metas signers sPost).accts u.policyKey = some p' ∧
      PolicyState.readBytes p'.data =
        { st0 with
          spentToday := st0.spentToday + spend
          auditedCount := st0.auditedCount + 1 } ∧
      (∀ k, k ≠ u.policyKey → (c.accts k = none → metaIsWritable metas k = false) →
        (commitTx c metas signers sPost).accts k = c.accts k) := by
  unfold entrypoint at h
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨⟨o0, p0, ixS, pid⟩, s1, hUnp, h⟩
  obtain ⟨rfl, u, rfl, rfl, rfl, rfl⟩ := PolicyAccs.unpack_sound hB hUnp
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, s2, hLen1, h⟩
  obtain ⟨_, rfl⟩ := (require_ok_iff _ _ _ _ _).mp hLen1
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨op, s3, hLdOp, h⟩
  obtain ⟨hOpEq, hs3⟩ := (rawLoadU8_ok_iff _ _ u.tx.sPre s3).mp hLdOp
  subst hs3; dsimp only at hOpEq
  have hOpB : op = 2 := by
    have hIx0 := ChainLiveness.serializeTx_ix_readU8 c metas signers ix progId hB 0 hFit
    rw [show (UInt64.ofNat 0) = 0 from rfl, u64_add_0] at hIx0
    rw [hOpEq, u64_add_0, ← hOp]
    exact hIx0
  subst hOpB
  simp only [show ((2 : UInt8) == 0) = false from rfl, Bool.false_eq_true, ↓reduceIte] at h
  obtain ⟨initFlag, hGetInit, h⟩ := SvmPeel.bind_pureM_ok h
  obtain ⟨hInitReq, h⟩ := SvmPeel.bind_require_ok h
  have hInit1 : (PolicyState.read u.tx.sPre u.policyData).initialized = 1 := by
    have hEq := ((PolicyState.get_initialized_ok_iff u.policyData initFlag u.tx.sPre u.tx.sPre).mp hGetInit).1
    exact hEq ▸ beq_iff_eq.mp hInitReq
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, sOwn, hReqOwn, h⟩
  obtain ⟨hOwnEq, rfl⟩ := (PolicyState.require_owner_ok_iff u.policyData
    (AccountView.keyPtr (u.tx.slotPtr 0)) Err.illegalOwner u.tx.sPre sOwn).mp hReqOwn
  have hKey0 := u.tx.lift_read_keyPtr (u.allNonDup ⟨0, by decide⟩)
  dsimp only at hOwnEq hKey0
  have hOwnStored : (PolicyState.read u.tx.sPre u.policyData).owner = u.ownerKey :=
    hOwnEq.trans hKey0
  simp only [show ((2 : UInt8) == 1) = false from rfl,
    show ((2 : UInt8) == 2) = true from rfl, Bool.false_eq_true, ↓reduceIte] at h
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, sLen, hLen11, h⟩
  obtain ⟨_, rfl⟩ := (require_ok_iff _ _ _ _ _).mp hLen11
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨spend, sSp, hLdSpend, h⟩
  obtain ⟨rfl, rfl⟩ := (rawLoadU64_ok_iff _ _ u.tx.sPre sSp).mp hLdSpend
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨risk, sRk, hLdRisk, h⟩
  obtain ⟨rfl, rfl⟩ := (rawLoadU8_ok_iff _ _ u.tx.sPre sRk).mp hLdRisk
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨hook, sHk, hLdHook, hCore⟩
  obtain ⟨rfl, rfl⟩ := (rawLoadU8_ok_iff _ _ u.tx.sPre sHk).mp hLdHook
  have ⟨hLock, hHook, hRisk, hOvf, hCap, hCntOvf, hReadPost, hFrame⟩ :=
    policy_svm_verify_exec_spec u.policy_spanValid hCore
  have hOrP : u.tx.acct ⟨1, by decide⟩ = u.policyAcct := by
    unfold TxSlotBundle.acct Chain.acctOrEmpty
    rw [u.policy_some]
  have hPreEq := (PolicyState.readBytes_eq_read_pre u.tx (u.allNonDup ⟨1, by decide⟩)
    (by rw [hOrP, u.policy_size]; exact Nat.le_refl _)).symm
  rw [hOrP] at hPreEq
  dsimp only at hPreEq
  have hDirtyFrame : MemStackOr u.tx.sPre sPost (u.tx.inDirtyDataSlots [1]) :=
    MemStackOr.weaken (fun _ hx => hx.elim
      (u.tx.inFieldSpan_sub_dirty (u.allNonDup ⟨1, by decide⟩) (by decide) u.policy_spanValid
        (by rw [hOrP, u.policy_size]; exact Nat.le_refl _) (by decide))
      (u.tx.inFieldSpan_sub_dirty (u.allNonDup ⟨1, by decide⟩) (by decide) u.policy_spanValid
        (by rw [hOrP, u.policy_size]; exact Nat.le_refl _) (by decide))) hFrame
  obtain ⟨p', hCp, _, _, _, hRbP⟩ := PolicyState.readBytes_commitTx u.tx rfl hDirtyFrame
    (u.allNonDup ⟨1, by decide⟩) u.policy_some (by rw [u.policy_size]; exact Nat.le_refl _)
    u.policy_writable
  have hUntouched : ∀ k, k ≠ u.policyKey → (c.accts k = none → metaIsWritable metas k = false) →
      (commitTx c metas signers sPost).accts k = c.accts k :=
    fun k hk hNN => u.commit_untouched rfl hDirtyFrame (fun i hi hm => by
      have hi1 : i = ⟨1, by decide⟩ := Fin.ext (List.mem_singleton.mp hm)
      subst hi1
      exact hk hi.symm) hNN
  dsimp only [PolicyAccs.Bundle.policyData] at hInit1 hOwnStored hLock hHook hRisk hOvf hCap hCntOvf hReadPost hRbP
  refine ⟨u, p', u.owner_signer, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, hCp, ?_, hUntouched⟩
  · rw [← hPreEq]; exact hInit1
  · rw [← hPreEq]; exact hOwnStored
  · rw [← hPreEq]; exact hLock
  · intro hBh; rw [← hPreEq] at hBh; exact hHook hBh
  · rw [← hPreEq]; exact hRisk
  · rw [← hPreEq]; exact hOvf
  · rw [← hPreEq]; exact hCap
  · rw [← hPreEq]; exact hCntOvf
  · rw [hRbP, hReadPost, ← hPreEq]

/-- Theorem 10 (Full Agave Chain Token-2022 TLV Rejection at `entrypoint` for `op = 3`):
    No serialized transaction executing `op = 3` (`VerifyWithMintTlv`) can succeed if
    `blockHooks ≠ 0` and the supplied Token-2022 Mint account (`slot 2`) carries any
    rejected custody extension (`PermanentDelegate`, `TransferHook`, `NonTransferable`,
    `TransferFeeConfig`, `Pausable`, `PermissionedBurn`, etc.) at a reachable TLV entry. -/
theorem policy_svm_op3_chain_token2022_rejected
    {c : Chain} {metas : List TxAccMeta} {signers : List Pubkey} {ix : ByteArray} {progId : Pubkey}
    (hB : AgaveTxBounds c metas signers ix) (hFit : 1 ≤ ix.size) (hOp : byteArrayRead ix 0 = 3)
    {target : UInt16} {payload : UInt64} {sPost : SvmState}
    (hGuardOn :
      (PolicyState.read (serializeTx c metas signers ix progId)
        (AccountView.dataPtr (accPtr ACC_MEM_LO (txAccSpecs c metas signers) 1))).blockHooks ≠ 0)
    (hRejected : isRejectedMintExtension target = true)
    (hEntry :
      let sPre := serializeTx c metas signers ix progId
      let mintAcc := accPtr ACC_MEM_LO (txAccSpecs c metas signers) 2
      Token2022Specs.ExtensionAt sPre (AccountView.dataPtr mintAcc) target
        (sPre.readU64 (mintAcc + ABI.accDataLenOffset) - TLV_START_OFF) TLV_START_OFF payload) :
    entrypoint ACC_MEM_LO (serializeTx c metas signers ix progId) ≠ .ok () sPost := by
  intro h
  unfold entrypoint at h
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨⟨o0, p0, ixS, pid⟩, s1, hUnp, h⟩
  obtain ⟨rfl, u, rfl, rfl, rfl, rfl⟩ := PolicyAccs.unpack_sound hB hUnp
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, s2, hLen1, h⟩
  obtain ⟨_, rfl⟩ := (require_ok_iff _ _ _ _ _).mp hLen1
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨op, s3, hLdOp, h⟩
  obtain ⟨hOpEq, hs3⟩ := (rawLoadU8_ok_iff _ _ u.tx.sPre s3).mp hLdOp
  subst hs3; dsimp only at hOpEq
  have hOpB : op = 3 := by
    have hIx0 := ChainLiveness.serializeTx_ix_readU8 c metas signers ix progId hB 0 hFit
    rw [show (UInt64.ofNat 0) = 0 from rfl, u64_add_0] at hIx0
    rw [hOpEq, u64_add_0, ← hOp]
    exact hIx0
  subst hOpB
  simp only [show ((3 : UInt8) == 0) = false from rfl, Bool.false_eq_true, ↓reduceIte] at h
  obtain ⟨_, _, h⟩ := SvmPeel.bind_pureM_ok h
  obtain ⟨_, h⟩ := SvmPeel.bind_require_ok h
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, sOwn, hReqOwn, h⟩
  obtain ⟨_, rfl⟩ := (PolicyState.require_owner_ok_iff _ _ _ u.tx.sPre sOwn).mp hReqOwn
  simp only [show ((3 : UInt8) == 1) = false from rfl,
    show ((3 : UInt8) == 2) = false from rfl,
    show ((3 : UInt8) == 3) = true from rfl, Bool.false_eq_true, ↓reduceIte] at h
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨_, sLen, hLen10, h⟩
  obtain ⟨_, rfl⟩ := (require_ok_iff _ _ _ _ _).mp hLen10
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨spend, sSp, hLdSpend, h⟩
  obtain ⟨rfl, rfl⟩ := (rawLoadU64_ok_iff _ _ u.tx.sPre sSp).mp hLdSpend
  rcases (bind_ok_iff _ _ _ _ _).mp h with ⟨risk, sRk, hLdRisk, hMintOp⟩
  obtain ⟨rfl, rfl⟩ := (rawLoadU8_ok_iff _ _ u.tx.sPre sRk).mp hLdRisk
  unfold processMintOp at hMintOp
  rcases (bind_ok_iff _ _ _ _ _).mp hMintOp with ⟨⟨_, _, mintAcc, _, _⟩, sM, hUnp3, hVerify⟩
  obtain ⟨rfl, um, _, _, rfl, _, _⟩ := PolicyMintAccs.unpack_sound hB hUnp3
  exact policy_svm_token2022_rejected_extension_blocked hGuardOn hRejected hEntry hVerify

/-! ### Compile-Time Hygiene v3 & Strict Kernel Axiom Gate (`lean-svm` W9) -/
open Lean Elab Command in
#eval show CommandElabM Unit from
  liftTermElabM (LeanSVM.Verify.Hygiene.auditNamespace "SolShieldSVM.")

end SolShieldSVM.PolicyGuard
