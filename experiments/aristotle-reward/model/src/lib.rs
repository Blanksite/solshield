//! Decision model for one candidate Kamino Farms harvest receipt.
//!
//! The caller supplies a projection of transaction evidence. Parsing Solana RPC
//! data, validating the Kamino program, associating a farm with a project, and
//! verifying the chain itself are outside this model. Amounts are raw token units.

#[derive(Clone, Copy, Debug)]
pub struct Evidence {
    /// The finality context, successful transaction and harvest instruction match.
    pub matching_finalized_harvest: bool,
    /// The farm, signed payer, authority, recipient and distinct vault and treasury
    /// accounts pass the production checks. The payer need not be the recipient.
    pub matching_accounts: bool,
    /// Token program, reward mint and decimals are consistent across the evidence.
    pub matching_asset: bool,
    /// A missing previous balance may project to zero only for a newly created account.
    pub wallet_before: u64,
    pub wallet_after: u64,
    pub vault_before: u64,
    pub vault_after: u64,
    /// Sum of direct checked transfers from this vault to this user's token account
    /// within the matching harvest instruction, in the matching mint and units.
    pub reward_to_wallet: u128,
    /// Corresponding sum to this farm's distinct treasury account.
    pub fees_to_treasury: u128,
}

/// Returns the reconciled credit to this wallet, or no verified receipt.
pub fn verified_reward(e: &Evidence) -> Option<u64> {
    if !e.matching_finalized_harvest || !e.matching_accounts || !e.matching_asset {
        return None;
    }
    let credit = e.wallet_after.checked_sub(e.wallet_before)?;
    if credit == 0 || u128::from(credit) != e.reward_to_wallet {
        return None;
    }
    let debit = e.vault_before.checked_sub(e.vault_after)?;
    // Reconcile by subtraction so arbitrary transfer totals cannot overflow.
    let fees = debit.checked_sub(credit)?;
    if u128::from(fees) != e.fees_to_treasury {
        return None;
    }
    Some(credit)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Slot 445306754 in tests/fixtures/kamino-harvest-mainnet.json.
    const KAMINO: Evidence = Evidence {
        matching_finalized_harvest: true,
        matching_accounts: true,
        matching_asset: true,
        wallet_before: 0,
        wallet_after: 23_045_016,
        vault_before: 33_667_491_190,
        vault_after: 33_644_446_174,
        reward_to_wallet: 23_045_016,
        fees_to_treasury: 0,
    };

    #[test]
    fn finalized_kamino_harvest_credits_23_045016_usdc() {
        assert_eq!(verified_reward(&KAMINO), Some(23_045_016));
    }

    #[test]
    fn a_treasury_fee_is_not_part_of_the_wallet_reward() {
        let e = Evidence {
            vault_after: KAMINO.vault_after - 7,
            fees_to_treasury: 7,
            ..KAMINO
        };
        assert_eq!(verified_reward(&e), Some(23_045_016));
    }

    #[test]
    fn unrelated_instructions_and_inconsistent_identities_do_not_qualify() {
        let deposit = Evidence { matching_finalized_harvest: false, ..KAMINO };
        let wrong_account = Evidence { matching_accounts: false, ..KAMINO };
        let wrong_mint = Evidence { matching_asset: false, ..KAMINO };
        let other_recipient = Evidence { reward_to_wallet: 0, ..KAMINO };
        for e in [deposit, wrong_account, wrong_mint, other_recipient] {
            assert_eq!(verified_reward(&e), None);
        }
    }

    #[test]
    fn fee_only_and_unreconciled_balances_do_not_qualify() {
        let fee_only = Evidence {
            wallet_after: KAMINO.wallet_before,
            reward_to_wallet: 0,
            fees_to_treasury: KAMINO.reward_to_wallet,
            ..KAMINO
        };
        let zero_credit = Evidence { wallet_after: KAMINO.wallet_before, ..KAMINO };
        let wrong_debit = Evidence { vault_after: KAMINO.vault_after + 1, ..KAMINO };
        let lost_credit = Evidence { wallet_before: u64::MAX, ..KAMINO };
        let vault_increased = Evidence { vault_after: u64::MAX, ..KAMINO };
        for e in [fee_only, zero_credit, wrong_debit, lost_credit, vault_increased] {
            assert_eq!(verified_reward(&e), None);
        }
    }

    #[test]
    fn boundary_values_cannot_wrap_into_a_receipt() {
        let max = Evidence {
            wallet_before: 0, wallet_after: u64::MAX,
            vault_before: u64::MAX, vault_after: 0,
            reward_to_wallet: u128::from(u64::MAX), fees_to_treasury: 0,
            ..KAMINO
        };
        assert_eq!(verified_reward(&max), Some(u64::MAX));
        assert_eq!(verified_reward(&Evidence { fees_to_treasury: u128::MAX, ..max }), None);
        assert_eq!(verified_reward(&Evidence { reward_to_wallet: u128::MAX, ..max }), None);
    }
}
