//! Decision model for SolShield Wallet Incident ("Permission vs. Payment").
//!
//! Mirrors the separation between `approvals` and `transfers` in
//! `src/lib/solana-incident.ts` and `src/lib/evm-incident.ts`.
//! An approval grants spending permission without moving tokens (`moved = 0`).
//! Only an executed transfer increases `moved_total`.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EventKind {
    /// Bounded ERC-20 `Approval` or SPL `Approve` / `ApproveChecked`.
    Approval,
    /// Unlimited ERC-20 `Approval` (`UINT256_MAX`) or `ApprovalForAll(true)`.
    UnlimitedApproval,
    /// `Revoke` / zeroed allowance / `ApprovalForAll(false)`.
    Revoke,
    /// Direct transfer signed/initiated by the wallet owner.
    OwnerTransfer,
    /// Transfer executed by an approved spender (`transferFrom` / SPL `delegate`).
    SpenderTransfer,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IncidentStep {
    /// Transaction committed on-chain (`meta.err == null` / `receipt.status == 1`).
    pub tx_succeeded: bool,
    /// Event belongs to the inspected wallet as owner/source.
    pub matching_wallet: bool,
    /// Asset contract/mint and decimals match the inspected ledger row.
    pub matching_asset: bool,
    /// Classified event kind from receipt logs or parsed instructions.
    pub kind: EventKind,
    /// Token amount in raw base units (ignored for UnlimitedApproval and Revoke).
    pub amount: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IncidentLedger {
    /// Cumulative tokens confirmed moved out of the wallet in raw base units.
    pub moved_total: u128,
    /// Active spender allowance granted (`Some(u128::MAX)` represents unlimited).
    pub active_allowance: Option<u128>,
    /// True iff summing transfers would overflow `u128::MAX`.
    pub overflowed: bool,
}

impl IncidentLedger {
    pub const fn empty() -> Self {
        Self {
            moved_total: 0,
            active_allowance: None,
            overflowed: false,
        }
    }
}

/// Applies one classified Wallet Incident step to the running ledger.
pub fn apply_incident_step(ledger: IncidentLedger, step: IncidentStep) -> IncidentLedger {
    if ledger.overflowed || !step.tx_succeeded || !step.matching_wallet || !step.matching_asset {
        return ledger;
    }

    match step.kind {
        EventKind::Approval => IncidentLedger {
            active_allowance: Some(step.amount),
            ..ledger
        },
        EventKind::UnlimitedApproval => IncidentLedger {
            active_allowance: Some(u128::MAX),
            ..ledger
        },
        EventKind::Revoke => IncidentLedger {
            active_allowance: None,
            ..ledger
        },
        EventKind::OwnerTransfer => match ledger.moved_total.checked_add(step.amount) {
            Some(total) => IncidentLedger {
                moved_total: total,
                ..ledger
            },
            None => IncidentLedger {
                overflowed: true,
                ..ledger
            },
        },
        EventKind::SpenderTransfer => {
            let Some(total) = ledger.moved_total.checked_add(step.amount) else {
                return IncidentLedger {
                    overflowed: true,
                    ..ledger
                };
            };
            let next_allowance = match ledger.active_allowance {
                Some(u128::MAX) => Some(u128::MAX),
                Some(cap) => Some(cap.saturating_sub(step.amount)),
                None => None,
            };
            IncidentLedger {
                moved_total: total,
                active_allowance: next_allowance,
                overflowed: false,
            }
        }
    }
}

/// Evaluates an approval-then-transfer sequence starting from an empty ledger.
pub fn evaluate_incident_pair(first: IncidentStep, second: IncidentStep) -> IncidentLedger {
    let after_first = apply_incident_step(IncidentLedger::empty(), first);
    apply_incident_step(after_first, second)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEN_THOUSAND_USDC: u128 = 10_000_000_000; // 10,000 * 10^6
    const TWO_HUNDRED_USDC: u128 = 200_000_000; // 200 * 10^6

    fn step(kind: EventKind, amount: u128) -> IncidentStep {
        IncidentStep {
            tx_succeeded: true,
            matching_wallet: true,
            matching_asset: true,
            kind,
            amount,
        }
    }

    #[test]
    fn permission_alone_moves_zero_and_later_transfer_counts_only_200_usdc() {
        let approval_only = apply_incident_step(
            IncidentLedger::empty(),
            step(EventKind::Approval, TEN_THOUSAND_USDC),
        );
        assert_eq!(approval_only.moved_total, 0);
        assert_eq!(approval_only.active_allowance, Some(TEN_THOUSAND_USDC));
        assert!(!approval_only.overflowed);

        let after_transfer = apply_incident_step(
            approval_only,
            step(EventKind::SpenderTransfer, TWO_HUNDRED_USDC),
        );
        assert_eq!(after_transfer.moved_total, TWO_HUNDRED_USDC);
        assert_eq!(
            after_transfer.active_allowance,
            Some(TEN_THOUSAND_USDC - TWO_HUNDRED_USDC)
        );
        assert!(!after_transfer.overflowed);
    }

    #[test]
    fn unlimited_approval_moves_zero_tokens() {
        let ledger = apply_incident_step(
            IncidentLedger::empty(),
            step(EventKind::UnlimitedApproval, u128::MAX),
        );
        assert_eq!(ledger.moved_total, 0);
        assert_eq!(ledger.active_allowance, Some(u128::MAX));

        let after_spend = apply_incident_step(
            ledger,
            step(EventKind::SpenderTransfer, TWO_HUNDRED_USDC),
        );
        assert_eq!(after_spend.moved_total, TWO_HUNDRED_USDC);
        assert_eq!(after_spend.active_allowance, Some(u128::MAX));
    }

    #[test]
    fn revoke_clears_allowance_without_moving_tokens() {
        let ledger = evaluate_incident_pair(
            step(EventKind::Approval, TEN_THOUSAND_USDC),
            step(EventKind::Revoke, TEN_THOUSAND_USDC),
        );
        assert_eq!(ledger.moved_total, 0);
        assert_eq!(ledger.active_allowance, None);
    }

    #[test]
    fn failed_or_unmatched_events_do_not_change_ledger() {
        let failed = IncidentStep {
            tx_succeeded: false,
            ..step(EventKind::SpenderTransfer, TWO_HUNDRED_USDC)
        };
        let wrong_wallet = IncidentStep {
            matching_wallet: false,
            ..step(EventKind::OwnerTransfer, TWO_HUNDRED_USDC)
        };
        let wrong_asset = IncidentStep {
            matching_asset: false,
            ..step(EventKind::Approval, TEN_THOUSAND_USDC)
        };
        for bad in [failed, wrong_wallet, wrong_asset] {
            assert_eq!(
                apply_incident_step(IncidentLedger::empty(), bad),
                IncidentLedger::empty()
            );
        }
    }

    #[test]
    fn overflow_sets_flag_without_wraparound() {
        let ledger = evaluate_incident_pair(
            step(EventKind::OwnerTransfer, u128::MAX),
            step(EventKind::SpenderTransfer, 1),
        );
        assert!(ledger.overflowed);
        assert_eq!(ledger.moved_total, u128::MAX);
    }
}
