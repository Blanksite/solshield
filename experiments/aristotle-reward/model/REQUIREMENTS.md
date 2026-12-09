# When can BuildCheck report a staking payout?

Verify `verified_reward` in `src/lib.rs` as supplied. Quantify over every `Evidence` value, interpreting the unsigned inputs as natural numbers when stating the properties. All amounts use base units of one asset. Report each property as proved, refuted, or unresolved, list the assumptions used, and give the input and observed return value for any counterexample. Keep the implementation fixed.

1. **A deposit alone cannot qualify.** If `matching_finalized_harvest` is false, the result is `None` for every possible value of the other fields. The same holds when either `matching_accounts` or `matching_asset` is false.
2. **An accepted reward reaches the wallet.** If the result is `Some(r)`, then `r > 0`, `wallet_after = wallet_before + r`, and `reward_to_wallet = r`. If the only transfer pays the treasury, or the wallet has no positive net credit, the result is `None`.
3. **The vault accounts for the entire payment.** If the result is `Some(r)`, then `vault_before = vault_after + r + fees_to_treasury`. The returned amount excludes the treasury fee.
4. **Valid payouts are accepted.** For any positive `r` satisfying all the equalities above, with all three matching flags true, the result is `Some(r)`. Prove this direction as well, so a model that rejects every input cannot pass.
5. **The decision is total.** The function terminates without panic or arithmetic overflow for every input, including maximum `u64` balances and maximum `u128` transfer totals. Use unbounded arithmetic for the specification equalities so wraparound cannot satisfy them.

The three flags and the classification and summing of transfers are inputs supplied by the caller. This proof concerns the decision made from those inputs. RPC finality, transaction parsing, the accuracy of the flags, farm-to-project attribution, and payments to other users require independent evidence.

The positive example is a Kamino harvest with a recipient credit of 23,045,016 base units of USDC (23.045016 USDC). It is a sanity check. The requested proofs cover the full input domain.
