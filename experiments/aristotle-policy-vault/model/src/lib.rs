//! Decision model for SolShield Policy Vault (`verify_and_record_execution`).
//!
//! Mirrors the on-chain guardrails in `programs/solshield-policy/src/lib.rs`
//! and `formal/SolShield/PolicyVault.lean`. Signer verification (`has_one = owner`)
//! and target program whitelist membership are supplied by the caller projection.
//! Amounts are raw lamports (`u64`), and timestamps are Unix seconds (`i64`).

/// Seconds in a 24-hour rolling window for daily spend limits.
pub const SECONDS_PER_DAY: i64 = 86_400;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PolicyError {
    UnauthorizedOwner,
    PolicyEmergencyLocked,
    UnverifiedTransferHookBlocked,
    RiskScoreExceedsPolicy,
    TargetProgramNotWhitelisted,
    DailySpendLimitExceeded,
    ArithmeticOverflow,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PolicyState {
    /// True iff `owner == signer` and the `Signer` constraint passed.
    pub owner_matches: bool,
    /// Maximum lamports allowed in a rolling 24-hour window.
    pub max_daily_spend_lamports: u64,
    /// Cumulative lamports spent in the current 24-hour window.
    pub spent_today_lamports: u64,
    /// Unix timestamp marking the start of the current 24-hour window.
    pub window_start_timestamp: i64,
    /// Maximum Venice AI risk score (0-100) permitted.
    pub max_allowed_risk_score: u8,
    /// Automatically block Token-2022 mints with unverified TransferHook extensions.
    pub block_unknown_transfer_hooks: bool,
    /// Emergency circuit-breaker flag.
    pub emergency_locked: bool,
    /// Total number of executions verified by this policy PDA.
    pub audited_tx_count: u64,
    /// True iff the policy whitelist is non-empty.
    pub whitelist_non_empty: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ExecutionInput {
    /// True iff `target_program` is in `whitelisted_programs`.
    pub target_program_whitelisted: bool,
    /// Requested lamport spend for this execution.
    pub spend_lamports: u64,
    /// Computed Venice AI risk score for the transaction.
    pub venice_risk_score: u8,
    /// Whether an unverified Token-2022 TransferHook was detected.
    pub has_unverified_transfer_hook: bool,
    /// Current Solana `Clock::unix_timestamp`.
    pub now_timestamp: i64,
}

/// Evaluates `verify_and_record_execution` over the projected state and input.
/// Returns the updated `PolicyState` on success, or the deterministic `PolicyError`.
pub fn verify_and_record_execution(
    state: &PolicyState,
    input: &ExecutionInput,
) -> Result<PolicyState, PolicyError> {
    if !state.owner_matches {
        return Err(PolicyError::UnauthorizedOwner);
    }
    if state.emergency_locked {
        return Err(PolicyError::PolicyEmergencyLocked);
    }
    if state.block_unknown_transfer_hooks && input.has_unverified_transfer_hook {
        return Err(PolicyError::UnverifiedTransferHookBlocked);
    }
    if input.venice_risk_score > state.max_allowed_risk_score {
        return Err(PolicyError::RiskScoreExceedsPolicy);
    }
    if state.whitelist_non_empty && !input.target_program_whitelisted {
        return Err(PolicyError::TargetProgramNotWhitelisted);
    }

    let elapsed = input
        .now_timestamp
        .checked_sub(state.window_start_timestamp)
        .ok_or(PolicyError::ArithmeticOverflow)?;

    let (base_spent, new_window_start) = if elapsed >= SECONDS_PER_DAY {
        (0_u64, input.now_timestamp)
    } else {
        (state.spent_today_lamports, state.window_start_timestamp)
    };

    let new_spent = base_spent
        .checked_add(input.spend_lamports)
        .ok_or(PolicyError::ArithmeticOverflow)?;

    if new_spent > state.max_daily_spend_lamports {
        return Err(PolicyError::DailySpendLimitExceeded);
    }

    let new_audited_tx_count = state
        .audited_tx_count
        .checked_add(1)
        .ok_or(PolicyError::ArithmeticOverflow)?;

    Ok(PolicyState {
        spent_today_lamports: new_spent,
        window_start_timestamp: new_window_start,
        audited_tx_count: new_audited_tx_count,
        ..*state
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ONE_SOL: u64 = 1_000_000_000;

    fn base_policy() -> PolicyState {
        PolicyState {
            owner_matches: true,
            max_daily_spend_lamports: ONE_SOL,
            spent_today_lamports: 800_000_000, // 0.8 SOL
            window_start_timestamp: 1_765_000_000,
            max_allowed_risk_score: 40,
            block_unknown_transfer_hooks: true,
            emergency_locked: false,
            audited_tx_count: 4,
            whitelist_non_empty: true,
        }
    }

    fn base_input() -> ExecutionInput {
        ExecutionInput {
            target_program_whitelisted: true,
            spend_lamports: 300_000_000, // 0.3 SOL
            venice_risk_score: 20,
            has_unverified_transfer_hook: false,
            now_timestamp: 1_765_003_600, // 1 hour later
        }
    }

    #[test]
    fn quote_post_case_rejects_0_3_sol_after_0_8_sol_spent_under_1_sol_cap() {
        let state = base_policy();
        let input = base_input();
        assert_eq!(
            verify_and_record_execution(&state, &input),
            Err(PolicyError::DailySpendLimitExceeded)
        );
    }

    #[test]
    fn accepts_exact_remaining_daily_budget() {
        let state = base_policy();
        let input = ExecutionInput {
            spend_lamports: 200_000_000, // 0.2 SOL -> total 1.0 SOL
            ..base_input()
        };
        let next = verify_and_record_execution(&state, &input).expect("exact cap should pass");
        assert_eq!(next.spent_today_lamports, ONE_SOL);
        assert_eq!(next.audited_tx_count, 5);
        assert_eq!(next.window_start_timestamp, state.window_start_timestamp);
    }

    #[test]
    fn resets_window_at_24h_boundary_and_accepts_0_3_sol() {
        let state = base_policy();
        let input = ExecutionInput {
            now_timestamp: state.window_start_timestamp + SECONDS_PER_DAY,
            ..base_input()
        };
        let next = verify_and_record_execution(&state, &input).expect("24h reset should pass");
        assert_eq!(next.spent_today_lamports, 300_000_000);
        assert_eq!(next.window_start_timestamp, input.now_timestamp);
        assert_eq!(next.audited_tx_count, 5);
    }

    #[test]
    fn one_second_before_24h_boundary_still_enforces_existing_window() {
        let state = base_policy();
        let input = ExecutionInput {
            now_timestamp: state.window_start_timestamp + SECONDS_PER_DAY - 1,
            ..base_input()
        };
        assert_eq!(
            verify_and_record_execution(&state, &input),
            Err(PolicyError::DailySpendLimitExceeded)
        );
    }

    #[test]
    fn security_gates_reject_even_with_zero_spend() {
        let zero_spend = ExecutionInput {
            spend_lamports: 0,
            ..base_input()
        };
        assert_eq!(
            verify_and_record_execution(&PolicyState { owner_matches: false, ..base_policy() }, &zero_spend),
            Err(PolicyError::UnauthorizedOwner)
        );
        assert_eq!(
            verify_and_record_execution(&PolicyState { emergency_locked: true, ..base_policy() }, &zero_spend),
            Err(PolicyError::PolicyEmergencyLocked)
        );
        assert_eq!(
            verify_and_record_execution(&base_policy(), &ExecutionInput { has_unverified_transfer_hook: true, ..zero_spend }),
            Err(PolicyError::UnverifiedTransferHookBlocked)
        );
        assert_eq!(
            verify_and_record_execution(&base_policy(), &ExecutionInput { venice_risk_score: 41, ..zero_spend }),
            Err(PolicyError::RiskScoreExceedsPolicy)
        );
        assert_eq!(
            verify_and_record_execution(&base_policy(), &ExecutionInput { target_program_whitelisted: false, ..zero_spend }),
            Err(PolicyError::TargetProgramNotWhitelisted)
        );
    }

    #[test]
    fn overflow_boundaries_never_wrap_into_acceptance() {
        let max_state = PolicyState {
            max_daily_spend_lamports: u64::MAX,
            spent_today_lamports: u64::MAX,
            ..base_policy()
        };
        assert_eq!(
            verify_and_record_execution(&max_state, &ExecutionInput { spend_lamports: 1, ..base_input() }),
            Err(PolicyError::ArithmeticOverflow)
        );
        assert_eq!(
            verify_and_record_execution(
                &PolicyState { audited_tx_count: u64::MAX, ..base_policy() },
                &ExecutionInput { spend_lamports: 0, ..base_input() }
            ),
            Err(PolicyError::ArithmeticOverflow)
        );
        assert_eq!(
            verify_and_record_execution(
                &PolicyState { window_start_timestamp: 1, ..base_policy() },
                &ExecutionInput { now_timestamp: i64::MIN, ..base_input() }
            ),
            Err(PolicyError::ArithmeticOverflow)
        );
    }
}
