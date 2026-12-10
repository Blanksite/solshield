# Aristotle verification of Wallet Incident ("Permission vs. Payment")

[Aristotle project](https://aristotle.harmonic.fun/projects/1c2023e9-187d-522f-b7e0-14e6ce05228c)

Submitted on December 9, 2026 via `wallet-incident-aristotle.zip` containing `model/src/lib.rs`, `model/REQUIREMENTS.md`, `Cargo.toml`, and `aristotle-prompt.md`. Clarifications resolved during verification: universal `req4` quantification assumes both `first` and `second` carry valid execution flags (`tx_succeeded && matching_wallet && matching_asset`), `req3`/`req4` focus on transfer kinds (`OwnerTransfer` / `SpenderTransfer`), `moved_total == T` states transfer conservation cleanly, and standard Rust stack/no-OOM bounds apply.

Observed status (2026-12-10T12:47:50Z): **11 Proved, 0 Refuted** (`36 credits` spent; all 11 requested properties proved while Aristotle finalizes artifact packaging).

| Property | Status | Scope Verified |
| --- | --- | --- |
| `apply_incident_step.req1_invalid_events_no_effect` | Proved | P1: Failed (`!tx_succeeded`), wrong-wallet, wrong-asset, or already-overflowed states leave `IncidentLedger` unchanged. |
| `apply_incident_step.req2_permissions_never_move_tokens` | Proved | P2: `Approval`, `UnlimitedApproval`, and `Revoke` keep `moved_total` and `overflowed` unchanged across all `u128` amounts (including `u128::MAX`). |
| `apply_incident_step.req3_transfers_count_only_amount` | Proved | P3: Valid `OwnerTransfer` and `SpenderTransfer` within `u128::MAX` add exactly `step.amount` to `moved_total`, independent of prior `active_allowance`. |
| `evaluate_incident_pair.req4_moved_total_is_transfer` | Proved | P4a: Approval of `A` followed by valid transfer of `T` records `moved_total == T` (never `A` and never `A + T`). |
| `evaluate_incident_pair.req4_allowance` | Proved | P4b: Approval of `A < u128::MAX` followed by valid `SpenderTransfer` of `T` updates `active_allowance == Some(A.saturating_sub(T))`. |
| `apply_incident_step.req5_no_panic_no_ub_overflow_flag` | Proved | P5 (`apply_incident_step` safety): Full `u128` domain executes with zero panic, UB, or silent wraparound; `u128` sum overflow sets `overflowed == true` and preserves `moved_total`. |
| `apply_incident_step.req5_terminates` | Proved | P5 (`apply_incident_step` termination): Single-step update always halts. |
| `evaluate_incident_pair.req5_no_panic_no_ub` | Proved | P5 (`evaluate_incident_pair` safety): Pairwise evaluation executes over all `u128` inputs without panic or UB. |
| `evaluate_incident_pair.req5_terminates` | Proved | P5 (`evaluate_incident_pair` termination): Pairwise evaluation always halts. |
| `apply_incident_step.reference_sanity_case` | Proved | Sanity (stepwise): `10,000 USDC` approval leaves `moved_total = 0` (`active_allowance = Some(10_000_000_000)`); subsequent `200 USDC` transfer sets `moved_total = 200_000_000` (`active_allowance = Some(9_800_000_000)`). |
| `evaluate_incident_pair.reference_sanity_case` | Proved | Sanity (pair): `evaluate_incident_pair` confirms `moved_total = 200_000_000` and `active_allowance = Some(9_800_000_000)`. |

Notes and assumptions: Aristotle verified the Rust ledger state-transition functions assuming the EVM and Solana decoders classify transaction logs/instructions, wallet ownership, and token mint/decimals faithfully. Both production decoders (`src/lib/evm-incident.ts` and `src/lib/solana-incident.ts`) match the [10 local parity cases](local-results.md).
