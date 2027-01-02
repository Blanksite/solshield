/-
  Agent Firewall final decision, modelled on `decideAgentOrder` in
  src/lib/agent-firewall.ts. It covers only how findings become ALLOW / WARN /
  BLOCK, not whether the scanners find every threat.
-/
namespace SolShield.AgentFirewall

inductive Decision where
  | allow
  | warn
  | block
  deriving DecidableEq, Repr

def Decision.rank : Decision → Nat
  | .allow => 0
  | .warn => 1
  | .block => 2

structure Findings where
  blockers : Nat
  warnings : Nat
  contractRisk : Nat
  promptScore : Nat
  domainRisk : Nat

def combinedRisk (f : Findings) : Nat :=
  max (max (max f.contractRisk f.promptScore) f.domainRisk) (if f.blockers > 0 then 85 else 0)

def decide' (f : Findings) : Decision :=
  if f.blockers > 0 ∨ combinedRisk f ≥ 75 then .block
  else if f.warnings > 0 ∨ combinedRisk f ≥ 35 then .warn
  else .allow

theorem blocker_always_blocks (f : Findings) (h : f.blockers > 0) : decide' f = .block := by
  simp [decide', h]

theorem warning_never_allows (f : Findings) (h : f.warnings > 0) : decide' f ≠ .allow := by
  unfold decide'
  split
  · decide
  · simp [h]

theorem allow_iff_clean (f : Findings) :
    decide' f = .allow ↔
      f.blockers = 0 ∧ f.warnings = 0 ∧
      f.contractRisk < 35 ∧ f.promptScore < 35 ∧ f.domainRisk < 35 := by
  constructor
  · intro h
    unfold decide' at h
    split at h
    · cases h
    · rename_i h1
      split at h
      · cases h
      · rename_i h2
        unfold combinedRisk at h1 h2
        split at h1 <;> simp [*] at h2 <;> omega
  · intro ⟨hb, hw, hc, hp, hd⟩
    have hr : combinedRisk f < 35 := by
      unfold combinedRisk
      rw [if_neg (by omega)]
      omega
    unfold decide'
    rw [if_neg (by omega), if_neg (by omega)]

theorem more_findings_never_weaken (a b : Findings)
    (hb : a.blockers ≤ b.blockers) (hw : a.warnings ≤ b.warnings)
    (hc : a.contractRisk ≤ b.contractRisk) (hp : a.promptScore ≤ b.promptScore)
    (hd : a.domainRisk ≤ b.domainRisk) :
    (decide' a).rank ≤ (decide' b).rank := by
  have hr : combinedRisk a ≤ combinedRisk b := by
    unfold combinedRisk
    split <;> split <;> omega
  unfold decide'
  split <;> split <;> (try split) <;> (try split) <;> simp [Decision.rank] <;> omega

end SolShield.AgentFirewall
