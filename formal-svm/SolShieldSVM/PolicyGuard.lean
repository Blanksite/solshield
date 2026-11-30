/-
  SolShieldSVM.PolicyGuard
  Executable Solana sBPF v3 Policy Guardrail program written in Lean 4 on top of
  `aeyakovenko/lean-svm`, with kernel-checked safety theorems (0 sorry, 0 custom axioms).

  Compiles directly from Lean 4 LCNF IR into a standalone Solana sBPF ELF64 `.so`
  binary with zero heap allocations, zero Rust, and zero LLVM.

  Accounts (2):
    0. `[signer]`   Owner authority account
    1. `[writable]` Policy state account (owned by this program, exact 64 bytes)

  64-byte Policy Account Layout:
    [0..32)  owner Pubkey (4 x UInt64 little-endian)
    [32..40) maxDailySpendLamports : UInt64
    [40..48) spentTodayLamports    : UInt64
    [48..56) auditedTxCount        : UInt64
    [56]     maxAllowedRiskScore   : UInt8 (<= 100)
    [57]     blockUnknownHooks     : UInt8 (0 or 1)
    [58]     emergencyLocked       : UInt8 (0 or 1)
    [59]     initialized           : UInt8 (1)
    [60..64) reserved              : 4 bytes

  Instructions:
    op = 0 (11 bytes): InitializePolicy (maxDaily: u64, maxRisk: u8, blockHooks: u8)
    op = 1 ( 2 bytes): SetEmergencyLock (locked: u8)
    op = 2 (11 bytes): VerifyAndRecordExecution (spend: u64, veniceRisk: u8, hasHook: u8)
-/
import LeanSVM
import Std.Tactic.BVDecide

open LeanSVM

namespace SolShieldSVM.PolicyGuard

abbrev POLICY_ACCOUNT_SIZE : UInt64 := 64
abbrev OFF_OWNER_0 : UInt64 := 0
abbrev OFF_OWNER_1 : UInt64 := 8
abbrev OFF_OWNER_2 : UInt64 := 16
abbrev OFF_OWNER_3 : UInt64 := 24
abbrev OFF_MAX_DAILY : UInt64 := 32
abbrev OFF_SPENT_TODAY : UInt64 := 40
abbrev OFF_AUDITED_COUNT : UInt64 := 48
abbrev OFF_MAX_RISK : UInt64 := 56
abbrev OFF_BLOCK_HOOKS : UInt64 := 57
abbrev OFF_EMERGENCY_LOCKED : UInt64 := 58
abbrev OFF_INITIALIZED : UInt64 := 59

abbrev ERR_INVALID_RISK_THRESHOLD : UInt64 := Err.custom 1
abbrev ERR_INVALID_DAILY_LIMIT : UInt64 := Err.custom 2
abbrev ERR_EMERGENCY_LOCKED : UInt64 := Err.custom 3
abbrev ERR_UNVERIFIED_HOOK_BLOCKED : UInt64 := Err.custom 4
abbrev ERR_RISK_EXCEEDS_POLICY : UInt64 := Err.custom 5
abbrev ERR_DAILY_SPEND_EXCEEDED : UInt64 := Err.custom 6

/-- Core `verify_and_record_execution` guardrail logic, factored cleanly so the
    EXACT executable function compiled to sBPF is directly proved below. -/
@[inline] def verifyExecutionCore
    (policyAcc : AccountView)
    (spendLamports : UInt64)
    (veniceRiskScore : UInt8)
    (hasUnverifiedHook : UInt8) : SolanaM Unit := do
  -- 1. Circuit breaker (emergency kill switch)
  let locked ← AccountView.readDataU8 policyAcc OFF_EMERGENCY_LOCKED
  SolanaM.require (locked == 0) ERR_EMERGENCY_LOCKED
  -- 2. Token-2022 unverified transfer hook guard
  let blockHooks ← AccountView.readDataU8 policyAcc OFF_BLOCK_HOOKS
  if blockHooks != 0 then
    SolanaM.require (hasUnverifiedHook == 0) ERR_UNVERIFIED_HOOK_BLOCKED
  -- 3. Venice AI risk score ceiling
  let maxRisk ← AccountView.readDataU8 policyAcc OFF_MAX_RISK
  SolanaM.require (veniceRiskScore <= maxRisk) ERR_RISK_EXCEEDS_POLICY
  -- 4. Checked u64 spend accumulation and daily cap enforcement
  let spent ← AccountView.readDataU64 policyAcc OFF_SPENT_TODAY
  let maxDaily ← AccountView.readDataU64 policyAcc OFF_MAX_DAILY
  let newSpent ← checkedAdd64 spent spendLamports
  SolanaM.require (newSpent <= maxDaily) ERR_DAILY_SPEND_EXCEEDED
  -- 5. Checked audit counter increment
  let count ← AccountView.readDataU64 policyAcc OFF_AUDITED_COUNT
  let nextCount ← checkedAdd64 count 1
  -- 6. Commit updated policy state
  AccountView.writeDataU64 policyAcc OFF_SPENT_TODAY newSpent
  AccountView.writeDataU64 policyAcc OFF_AUDITED_COUNT nextCount

/-- Full instruction processor for the 2-account SolShield Policy Guard program. -/
@[inline] def processPolicy
    (ownerAcc policyAcc : AccountView)
    (progId ixPtr : Ptr)
    (ixLen : UInt64) : SolanaM Unit := do
  -- Common security checks: owner must sign, policy must be writable, owned by program, 64B
  let signed ← AccountView.isSigner ownerAcc
  SolanaM.require signed Err.missingRequiredSignature
  let writable ← AccountView.isWritable policyAcc
  SolanaM.require writable Err.invalidAccountData
  let owned ← pubkeyEq (AccountView.ownerPtr policyAcc) progId
  SolanaM.require owned Err.illegalOwner
  let dlen ← AccountView.dataLen policyAcc
  SolanaM.require (dlen == POLICY_ACCOUNT_SIZE) Err.invalidAccountData
  SolanaM.require (ixLen >= 1) Err.invalidInstructionData
  let op ← loadU8 ixPtr 0
  if op == 0 then
    -- InitializePolicy: [op=0, maxDaily: u64 (8B), maxRisk: u8, blockHooks: u8]
    SolanaM.require (ixLen >= 11) Err.invalidInstructionData
    let alreadyInit ← AccountView.readDataU8 policyAcc OFF_INITIALIZED
    SolanaM.require (alreadyInit == 0) Err.accountAlreadyInitialized
    let maxDaily ← loadU64 ixPtr 1
    let maxRisk ← loadU8 ixPtr 9
    let blockHooks ← loadU8 ixPtr 10
    SolanaM.require (maxRisk <= 100) ERR_INVALID_RISK_THRESHOLD
    SolanaM.require (maxDaily > 0) ERR_INVALID_DAILY_LIMIT
    -- Copy 32-byte owner pubkey into policy.data[0..32)
    let ownerKey := AccountView.keyPtr ownerAcc
    let k0 ← loadU64 ownerKey 0
    let k1 ← loadU64 ownerKey 8
    let k2 ← loadU64 ownerKey 16
    let k3 ← loadU64 ownerKey 24
    AccountView.writeDataU64 policyAcc OFF_OWNER_0 k0
    AccountView.writeDataU64 policyAcc OFF_OWNER_1 k1
    AccountView.writeDataU64 policyAcc OFF_OWNER_2 k2
    AccountView.writeDataU64 policyAcc OFF_OWNER_3 k3
    AccountView.writeDataU64 policyAcc OFF_MAX_DAILY maxDaily
    AccountView.writeDataU64 policyAcc OFF_SPENT_TODAY 0
    AccountView.writeDataU64 policyAcc OFF_AUDITED_COUNT 0
    AccountView.writeDataU8 policyAcc OFF_MAX_RISK maxRisk
    AccountView.writeDataU8 policyAcc OFF_BLOCK_HOOKS blockHooks
    AccountView.writeDataU8 policyAcc OFF_EMERGENCY_LOCKED 0
    AccountView.writeDataU8 policyAcc OFF_INITIALIZED 1
  else
    -- Post-init instructions require initialized account + stored owner pubkey match
    let initFlag ← AccountView.readDataU8 policyAcc OFF_INITIALIZED
    SolanaM.require (initFlag == 1) Err.uninitializedAccount
    let authOk ← pubkeyEq (AccountView.dataPtr policyAcc) (AccountView.keyPtr ownerAcc)
    SolanaM.require authOk Err.illegalOwner
    if op == 1 then
      -- SetEmergencyLock: [op=1, locked: u8]
      SolanaM.require (ixLen >= 2) Err.invalidInstructionData
      let locked ← loadU8 ixPtr 1
      AccountView.writeDataU8 policyAcc OFF_EMERGENCY_LOCKED locked
    else if op == 2 then
      -- VerifyAndRecordExecution: [op=2, spend: u64 (8B), veniceRisk: u8, hasHook: u8]
      SolanaM.require (ixLen >= 11) Err.invalidInstructionData
      let spendLamports ← loadU64 ixPtr 1
      let veniceRisk ← loadU8 ixPtr 9
      let hasHook ← loadU8 ixPtr 10
      verifyExecutionCore policyAcc spendLamports veniceRisk hasHook
    else
      SolanaM.fail Err.invalidInstructionData

/-- Solana sBPF program entrypoint compiled by `lean-svm`. -/
def entrypoint (input : Ptr) : SolanaM Unit := do
  let (ownerAcc, policyAcc, ix, progId) ← Input.parse2 input
  processPolicy ownerAcc policyAcc progId ix.ptr ix.len

/-! ### Machine-Checked Formal Theorems Directly on the Compiled SVM Code
    Zero `sorry`, zero custom axioms. -/

/-- Theorem 1: Emergency circuit breaker unconditionally halts execution with
    `ERR_EMERGENCY_LOCKED` and leaves SVM memory completely untouched. -/
theorem policy_svm_emergency_lock_blocks_execution
    (policyAcc spendLamports : UInt64) (veniceRisk hasHook : UInt8) (s : SvmState)
    (hLocked : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_EMERGENCY_LOCKED)) ≠ 0) :
    SolanaM.runEntry (verifyExecutionCore policyAcc spendLamports veniceRisk hasHook) s =
      (ERR_EMERGENCY_LOCKED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore AccountView.readDataU8 rawLoadU8
    SolanaM.require SolanaM.fail
  simp only [Bind.bind, SolanaM.bind, beq_iff_eq, hLocked, ↓reduceIte]

/-- Theorem 2: Unverified Token-2022 transfer hooks are unconditionally rejected
    whenever the hook guard is active, leaving SVM memory unchanged. -/
theorem policy_svm_unverified_hook_blocked
    (policyAcc spendLamports : UInt64) (veniceRisk hasHook : UInt8) (s : SvmState)
    (hUnlocked : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_EMERGENCY_LOCKED)) = 0)
    (hGuardOn : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_BLOCK_HOOKS)) ≠ 0)
    (hHasHook : hasHook ≠ 0) :
    SolanaM.runEntry (verifyExecutionCore policyAcc spendLamports veniceRisk hasHook) s =
      (ERR_UNVERIFIED_HOOK_BLOCKED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore AccountView.readDataU8 rawLoadU8
    SolanaM.require SolanaM.fail
  simp only [Bind.bind, SolanaM.bind, SolanaM.pure,
    hUnlocked, hGuardOn, hHasHook, beq_self_eq_true, beq_iff_eq, bne_iff_ne, ne_eq,
    not_false_eq_true, ↓reduceIte]

/-- Theorem 3: Any Venice AI risk score strictly above `maxAllowedRiskScore` is
    unconditionally rejected with `ERR_RISK_EXCEEDS_POLICY` and zero memory mutation. -/
theorem policy_svm_risk_exceeds_policy_rejected
    (policyAcc spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_EMERGENCY_LOCKED)) = 0)
    (hNoHook : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_BLOCK_HOOKS)) = 0)
    (hRiskHigh : ¬ (veniceRisk ≤ s.readU8 (policyAcc + (ABI.accDataOffset + OFF_MAX_RISK)))) :
    SolanaM.runEntry (verifyExecutionCore policyAcc spendLamports veniceRisk 0) s =
      (ERR_RISK_EXCEEDS_POLICY, s) := by
  unfold SolanaM.runEntry verifyExecutionCore AccountView.readDataU8 rawLoadU8
    SolanaM.require SolanaM.fail
  simp only [Bind.bind, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskHigh, beq_self_eq_true, bne_self_eq_false,
    decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 4: u64 wraparound overflow on `spentToday + spendLamports` is always
    rejected with `Err.arithmeticOverflow` and leaves SVM memory unchanged. -/
theorem policy_svm_spend_overflow_rejected
    (policyAcc spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_EMERGENCY_LOCKED)) = 0)
    (hNoHook : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_BLOCK_HOOKS)) = 0)
    (hRiskOk : veniceRisk ≤ s.readU8 (policyAcc + (ABI.accDataOffset + OFF_MAX_RISK)))
    (hOvf : ¬ (s.readU64 (policyAcc + (ABI.accDataOffset + OFF_SPENT_TODAY)) + spendLamports ≥
               s.readU64 (policyAcc + (ABI.accDataOffset + OFF_SPENT_TODAY)))) :
    SolanaM.runEntry (verifyExecutionCore policyAcc spendLamports veniceRisk 0) s =
      (Err.arithmeticOverflow, s) := by
  unfold SolanaM.runEntry verifyExecutionCore AccountView.readDataU8 AccountView.readDataU64
    checkedAdd64 rawLoadU8 rawLoadU64 SolanaM.require SolanaM.fail
  simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskOk, hOvf, beq_self_eq_true, bne_self_eq_false,
    decide_true, decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 5: Exceeding `maxDailySpendLamports` is unconditionally rejected with
    `ERR_DAILY_SPEND_EXCEEDED` and leaves SVM memory completely unchanged. -/
theorem policy_svm_daily_cap_exceeded_rejected
    (policyAcc spendLamports : UInt64) (veniceRisk : UInt8) (s : SvmState)
    (hUnlocked : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_EMERGENCY_LOCKED)) = 0)
    (hNoHook : s.readU8 (policyAcc + (ABI.accDataOffset + OFF_BLOCK_HOOKS)) = 0)
    (hRiskOk : veniceRisk ≤ s.readU8 (policyAcc + (ABI.accDataOffset + OFF_MAX_RISK)))
    (hNoOvf : s.readU64 (policyAcc + (ABI.accDataOffset + OFF_SPENT_TODAY)) + spendLamports ≥
              s.readU64 (policyAcc + (ABI.accDataOffset + OFF_SPENT_TODAY)))
    (hOverCap : ¬ (s.readU64 (policyAcc + (ABI.accDataOffset + OFF_SPENT_TODAY)) + spendLamports ≤
                   s.readU64 (policyAcc + (ABI.accDataOffset + OFF_MAX_DAILY)))) :
    SolanaM.runEntry (verifyExecutionCore policyAcc spendLamports veniceRisk 0) s =
      (ERR_DAILY_SPEND_EXCEEDED, s) := by
  unfold SolanaM.runEntry verifyExecutionCore AccountView.readDataU8 AccountView.readDataU64
    checkedAdd64 rawLoadU8 rawLoadU64 SolanaM.require SolanaM.fail
  simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
    hUnlocked, hNoHook, hRiskOk, hNoOvf, hOverCap, beq_self_eq_true, bne_self_eq_false,
    decide_true, decide_false, Bool.false_eq_true, ↓reduceIte]

/-- Theorem 6: Non-signer transactions are unconditionally rejected at entrypoint
    level with `Err.missingRequiredSignature` and zero memory mutation. -/
theorem policy_svm_unsigned_rejected
    (ownerAcc policyAcc progId ixPtr ixLen : UInt64) (s : SvmState)
    (hUnsigned : s.readU8 (ownerAcc + ABI.accIsSignerOffset) = 0) :
    SolanaM.runEntry (processPolicy ownerAcc policyAcc progId ixPtr ixLen) s =
      (Err.missingRequiredSignature, s) := by
  unfold SolanaM.runEntry processPolicy AccountView.isSigner rawLoadU8
    SolanaM.require SolanaM.fail
  simp only [Bind.bind, Pure.pure, SolanaM.bind, SolanaM.pure,
    hUnsigned, bne_self_eq_false, Bool.false_eq_true, ↓reduceIte]

end SolShieldSVM.PolicyGuard
