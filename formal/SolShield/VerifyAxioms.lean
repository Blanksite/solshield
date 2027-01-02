import SolShield.PolicyVault
import SolShield.Firewall
import SolShield.AgentFirewall

/-
  Axiom Verification Audit Script
  Run `lake env lean SolShield/VerifyAxioms.lean` to confirm every theorem
  depends ONLY on standard Lean core axioms (zero `sorryAx`, zero custom axioms).
-/

#print axioms SolShield.PolicyVault.initialize_establishes_valid_and_cap_safe
#print axioms SolShield.PolicyVault.unauthorized_signer_cannot_execute
#print axioms SolShield.PolicyVault.unauthorized_signer_cannot_mutate_lock
#print axioms SolShield.PolicyVault.emergency_lock_blocks_execution
#print axioms SolShield.PolicyVault.emergency_lock_blocks_update
#print axioms SolShield.PolicyVault.unverified_transfer_hook_blocked
#print axioms SolShield.PolicyVault.risk_score_threshold_enforced
#print axioms SolShield.PolicyVault.program_whitelist_enforced
#print axioms SolShield.PolicyVault.u64_spend_overflow_rejected
#print axioms SolShield.PolicyVault.daily_spend_cap_and_valid_preserved
#print axioms SolShield.PolicyVault.whitelist_capacity_never_exceeded
#print axioms SolShield.PolicyVault.same_window_trace_spend_bounded

#print axioms SolShield.Firewall.critical_flag_always_blocks
#print axioms SolShield.Firewall.set_authority_hijack_non_bypassable_by_padding
#print axioms SolShield.Firewall.authority_change_simulation_always_blocks
#print axioms SolShield.Firewall.typosquat_domain_always_blocks
#print axioms SolShield.Firewall.high_risk_score_always_blocks
#print axioms SolShield.Firewall.strict_mode_timeout_fail_closed
#print axioms SolShield.Firewall.non_strict_timeout_never_safe
#print axioms SolShield.Firewall.firewall_monotonic_under_extra_flags
#print axioms SolShield.AgentFirewall.blocker_always_blocks
#print axioms SolShield.AgentFirewall.warning_never_allows
#print axioms SolShield.AgentFirewall.allow_iff_clean
#print axioms SolShield.AgentFirewall.more_findings_never_weaken
