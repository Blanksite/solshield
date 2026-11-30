/-
  SolShield Pre-Sign Transaction Firewall — Lean 4 Formal Verification Model
  Source of truth: src/lib/extension-verdict.ts (`buildExtensionVerdict`) &
                   src/lib/solana-parser.ts

  Zero `sorry`, zero custom `axiom`s. Machine-checked by Lean 4 (`lake build`).
-/

namespace SolShield.Firewall

/-- Deterministic threat severity emitted by Solana / EVM instruction decoders. -/
inductive Severity where
  | info
  | medium
  | high
  | critical
  deriving DecidableEq, Repr

/-- Deterministic threat codes inspected prior to wallet signing. -/
inductive ThreatCode where
  | ownerAuthorityHijack
  | closeAccountDrain
  | unverifiedTransferHook
  | solDrainTransfer
  | unlimitedErc20Approval
  | typosquatCritical
  | benignInstruction
  deriving DecidableEq, Repr

/-- Domain Guard verification classification. -/
inductive DomainStatus where
  | verified
  | devLocal
  | unverified
  | suspicious
  | typosquatCritical
  deriving DecidableEq, Repr

/-- Pre-Sign Firewall decision tier (ordered: safe < warning < block). -/
inductive Decision where
  | safe
  | warning
  | block
  deriving DecidableEq, Repr

/-- Severity rank for formal monotonicity proofs. -/
def Decision.rank : Decision → Nat
  | .safe => 0
  | .warning => 1
  | .block => 2

/-- Ordering relation: `d1` is no stricter than `d2`. -/
def Decision.le (d1 d2 : Decision) : Prop :=
  d1.rank ≤ d2.rank

/-- Individual decoded threat flag attached to a transaction payload. -/
structure ThreatFlag where
  code : ThreatCode
  severity : Severity
  deriving DecidableEq, Repr

/-- Canonical SPL Token `SetAuthority::AccountOwner` wallet-drainer flag. -/
def setAuthorityHijackFlag : ThreatFlag :=
  { code := .ownerAuthorityHijack, severity := .critical }

/-- Canonical `CloseAccount` drainer flag. -/
def closeAccountDrainFlag : ThreatFlag :=
  { code := .closeAccountDrain, severity := .critical }

/-- Exact deterministic inputs to `buildExtensionVerdict` (`src/lib/extension-verdict.ts`). -/
structure FirewallInput where
  flags : List ThreatFlag
  domainStatus : DomainStatus
  riskScore : Nat
  authorityChangeCount : Nat
  hasCriticalTokenAudit : Bool
  parseFailed : Bool
  incompleteSimulation : Bool
  strictMode : Bool
  timeoutUnverified : Bool
  deriving DecidableEq, Repr

/-- Critical deterministic trigger mirroring `hasCriticalDeterministic` in `extension-verdict.ts`. -/
def hasCriticalDeterministic (inp : FirewallInput) : Bool :=
  inp.flags.any (fun f => f.severity == .critical) ||
  (inp.domainStatus == .typosquatCritical) ||
  decide (inp.authorityChangeCount > 0) ||
  inp.hasCriticalTokenAudit

/-- Exact decision function mirroring `buildExtensionVerdict` lines 401–414. -/
def evaluateFirewall (inp : FirewallInput) : Decision :=
  if hasCriticalDeterministic inp || decide (inp.riskScore ≥ 70) ||
     (inp.strictMode && inp.timeoutUnverified) then
    .block
  else if decide (inp.riskScore ≥ 35) ||
          inp.parseFailed ||
          (inp.domainStatus == .suspicious) ||
          (inp.domainStatus == .unverified) ||
          inp.timeoutUnverified ||
          inp.incompleteSimulation then
    .warning
  else
    .safe

/-- Typed `ALLOW` gate requirement: every `BLOCK` verdict enforces typed confirmation. -/
def requiresTypedConfirmation (d : Decision) : Bool :=
  d == .block

-- ============================================================================
-- FORMAL THEOREMS (8 MACHINE-CHECKED PROOFS, 0 SORRY, 0 CUSTOM AXIOMS)
-- ============================================================================

/-- Theorem 1: Any `CRITICAL` deterministic flag unconditionally triggers `Decision.block`. -/
theorem critical_flag_always_blocks
    (inp : FirewallInput) (f : ThreatFlag)
    (hMem : f ∈ inp.flags)
    (hCrit : f.severity = .critical) :
    evaluateFirewall inp = .block ∧ requiresTypedConfirmation (evaluateFirewall inp) = true := by
  have hAny : inp.flags.any (fun x => x.severity == .critical) = true := by
    rw [List.any_eq_true]
    exact ⟨f, hMem, by simp [hCrit]⟩
  have hCritDet : hasCriticalDeterministic inp = true := by
    unfold hasCriticalDeterministic
    simp [hAny]
  have hDec : evaluateFirewall inp = .block := by
    unfold evaluateFirewall
    simp [hCritDet]
  exact ⟨hDec, by simp [hDec, requiresTypedConfirmation]⟩

/-- Theorem 2 (Non-Bypassability under Instruction Padding):
    Wrapping an SPL `SetAuthority::AccountOwner` drainer instruction with ANY arbitrary
    prefix and suffix of benign/decoy instructions can NEVER downgrade `Decision.block`. -/
theorem set_authority_hijack_non_bypassable_by_padding
    (inp : FirewallInput) (prefixFlags suffixFlags : List ThreatFlag) :
    evaluateFirewall { inp with flags := prefixFlags ++ [setAuthorityHijackFlag] ++ suffixFlags } = .block := by
  have hMem : setAuthorityHijackFlag ∈ prefixFlags ++ [setAuthorityHijackFlag] ++ suffixFlags := by
    simp
  exact (critical_flag_always_blocks
    { inp with flags := prefixFlags ++ [setAuthorityHijackFlag] ++ suffixFlags }
    setAuthorityHijackFlag hMem rfl).1

/-- Theorem 3: Any RPC-simulated account authority hijack unconditionally blocks the transaction. -/
theorem authority_change_simulation_always_blocks
    (inp : FirewallInput)
    (hAuth : inp.authorityChangeCount > 0) :
    evaluateFirewall inp = .block := by
  have hCritDet : hasCriticalDeterministic inp = true := by
    unfold hasCriticalDeterministic
    simp [hAuth]
  unfold evaluateFirewall
  simp [hCritDet]

/-- Theorem 4: Any critical typosquat phishing domain is unconditionally blocked,
    even when the transaction payload itself appears benign. -/
theorem typosquat_domain_always_blocks
    (inp : FirewallInput)
    (hTypo : inp.domainStatus = .typosquatCritical) :
    evaluateFirewall inp = .block := by
  have hCritDet : hasCriticalDeterministic inp = true := by
    unfold hasCriticalDeterministic
    simp [hTypo]
  unfold evaluateFirewall
  simp [hCritDet]

/-- Theorem 5: Any composite risk score `≥ 70` unconditionally yields `Decision.block`. -/
theorem high_risk_score_always_blocks
    (inp : FirewallInput)
    (hScore : inp.riskScore ≥ 70) :
    evaluateFirewall inp = .block := by
  unfold evaluateFirewall
  simp [hScore]

/-- Theorem 6 (Strict Mode Fail-Closed):
    When `strictMode = true`, a server timeout (`timeoutUnverified = true`) NEVER degrades
    to `SAFE` or `WARNING` — it fails closed with `Decision.block`. -/
theorem strict_mode_timeout_fail_closed
    (inp : FirewallInput)
    (hStrict : inp.strictMode = true)
    (hTimeout : inp.timeoutUnverified = true) :
    evaluateFirewall inp = .block := by
  unfold evaluateFirewall
  simp [hStrict, hTimeout]

/-- Theorem 7 (Non-Strict Fail-Safe Floor):
    Even with `strictMode = false`, an unverified server timeout NEVER produces `Decision.safe`. -/
theorem non_strict_timeout_never_safe
    (inp : FirewallInput)
    (hTimeout : inp.timeoutUnverified = true) :
    evaluateFirewall inp ≠ .safe := by
  unfold evaluateFirewall
  split
  · decide
  · simp [hTimeout]

/-- Theorem 8 (Monotonicity under Additional Flags):
    Appending extra threat flags to a transaction can NEVER weaken the firewall verdict. -/
theorem firewall_monotonic_under_extra_flags
    (inp : FirewallInput) (extraFlags : List ThreatFlag) :
    Decision.le (evaluateFirewall inp)
                (evaluateFirewall { inp with flags := inp.flags ++ extraFlags }) := by
  unfold Decision.le evaluateFirewall hasCriticalDeterministic
  simp only [List.any_append]
  cases inp.flags.any (fun f => f.severity == .critical) <;>
  cases extraFlags.any (fun f => f.severity == .critical) <;>
  cases (inp.domainStatus == .typosquatCritical) <;>
  cases (decide (inp.authorityChangeCount > 0)) <;>
  cases inp.hasCriticalTokenAudit <;>
  cases (decide (inp.riskScore ≥ 70)) <;>
  cases inp.strictMode <;>
  cases inp.timeoutUnverified <;>
  cases (decide (inp.riskScore ≥ 35)) <;>
  cases inp.parseFailed <;>
  cases (inp.domainStatus == .suspicious) <;>
  cases (inp.domainStatus == .unverified) <;>
  cases inp.incompleteSimulation <;>
  decide

end SolShield.Firewall
