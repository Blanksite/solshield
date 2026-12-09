#![no_std]

#[path = "model/src/lib.rs"]
mod policy_model;

use policy_model::{verify_and_record_execution, ExecutionInput, PolicyError, PolicyState};

/// Packs status/error in the top byte or returns packed `0` on ok + writes updated values,
/// or returns a non-zero error code:
/// 0 = Accepted
/// 1 = UnauthorizedOwner
/// 2 = PolicyEmergencyLocked
/// 3 = UnverifiedTransferHookBlocked
/// 4 = RiskScoreExceedsPolicy
/// 5 = TargetProgramNotWhitelisted
/// 6 = DailySpendLimitExceeded
/// 7 = ArithmeticOverflow
#[no_mangle]
pub extern "C" fn evaluate_policy(
    flags: u32,
    max_daily_spend_lamports: u64,
    spent_today_lamports: u64,
    window_start_timestamp: i64,
    max_allowed_risk_score: u32,
    audited_tx_count: u64,
    spend_lamports: u64,
    venice_risk_score: u32,
    now_timestamp: i64,
) -> u32 {
    if max_allowed_risk_score > u8::MAX as u32 || venice_risk_score > u8::MAX as u32 {
        return 4;
    }
    let state = PolicyState {
        owner_matches: flags & 1 != 0,
        block_unknown_transfer_hooks: flags & 2 != 0,
        emergency_locked: flags & 4 != 0,
        whitelist_non_empty: flags & 8 != 0,
        max_daily_spend_lamports,
        spent_today_lamports,
        window_start_timestamp,
        max_allowed_risk_score: max_allowed_risk_score as u8,
        audited_tx_count,
    };
    let input = ExecutionInput {
        target_program_whitelisted: flags & 16 != 0,
        has_unverified_transfer_hook: flags & 32 != 0,
        spend_lamports,
        venice_risk_score: venice_risk_score as u8,
        now_timestamp,
    };
    match verify_and_record_execution(&state, &input) {
        Ok(_) => 0,
        Err(PolicyError::UnauthorizedOwner) => 1,
        Err(PolicyError::PolicyEmergencyLocked) => 2,
        Err(PolicyError::UnverifiedTransferHookBlocked) => 3,
        Err(PolicyError::RiskScoreExceedsPolicy) => 4,
        Err(PolicyError::TargetProgramNotWhitelisted) => 5,
        Err(PolicyError::DailySpendLimitExceeded) => 6,
        Err(PolicyError::ArithmeticOverflow) => 7,
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
