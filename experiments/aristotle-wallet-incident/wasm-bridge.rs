#![no_std]

#[path = "model/src/lib.rs"]
mod incident_model;

use incident_model::{apply_incident_step, EventKind, IncidentLedger, IncidentStep};

fn u128_from_halves(low: u64, high: u64) -> u128 {
    u128::from(low) | (u128::from(high) << 64)
}

fn kind_from_code(code: u32) -> Option<EventKind> {
    match code {
        0 => Some(EventKind::Approval),
        1 => Some(EventKind::UnlimitedApproval),
        2 => Some(EventKind::Revoke),
        3 => Some(EventKind::OwnerTransfer),
        4 => Some(EventKind::SpenderTransfer),
        _ => None,
    }
}

/// Evaluates an approval-then-transfer pair and returns the low 64 bits of `moved_total`
/// when `moved_total <= u64::MAX` and no overflow occurred; returns `u64::MAX` on overflow
/// or invalid event kind (use `evaluate_pair_moved_high` for amounts above `u64::MAX`).
#[no_mangle]
pub extern "C" fn evaluate_pair_moved_low(
    flags1: u32,
    kind1: u32,
    amount1_low: u64,
    amount1_high: u64,
    flags2: u32,
    kind2: u32,
    amount2_low: u64,
    amount2_high: u64,
) -> u64 {
    let Some(k1) = kind_from_code(kind1) else {
        return u64::MAX;
    };
    let Some(k2) = kind_from_code(kind2) else {
        return u64::MAX;
    };
    let s1 = IncidentStep {
        tx_succeeded: flags1 & 1 != 0,
        matching_wallet: flags1 & 2 != 0,
        matching_asset: flags1 & 4 != 0,
        kind: k1,
        amount: u128_from_halves(amount1_low, amount1_high),
    };
    let s2 = IncidentStep {
        tx_succeeded: flags2 & 1 != 0,
        matching_wallet: flags2 & 2 != 0,
        matching_asset: flags2 & 4 != 0,
        kind: k2,
        amount: u128_from_halves(amount2_low, amount2_high),
    };
    let after1 = apply_incident_step(IncidentLedger::empty(), s1);
    let after2 = apply_incident_step(after1, s2);
    if after2.overflowed {
        return u64::MAX;
    }
    after2.moved_total as u64
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
