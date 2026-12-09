#![no_std]

#[path = "model/src/lib.rs"]
mod reward_model;

// WebAssembly passes i64 values as BigInt. Split u128 totals across two i64s.
fn total(low: u64, high: u64) -> u128 {
    u128::from(low) | (u128::from(high) << 64)
}

#[no_mangle]
pub extern "C" fn verified_reward(
    flags: u32,
    wallet_before: u64,
    wallet_after: u64,
    vault_before: u64,
    vault_after: u64,
    reward_low: u64,
    reward_high: u64,
    fee_low: u64,
    fee_high: u64,
) -> u64 {
    let evidence = reward_model::Evidence {
        matching_finalized_harvest: flags & 1 != 0,
        matching_accounts: flags & 2 != 0,
        matching_asset: flags & 4 != 0,
        wallet_before,
        wallet_after,
        vault_before,
        vault_after,
        reward_to_wallet: total(reward_low, reward_high),
        fees_to_treasury: total(fee_low, fee_high),
    };
    // A verified payment is strictly positive, so zero can represent None.
    reward_model::verified_reward(&evidence).unwrap_or(0)
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
