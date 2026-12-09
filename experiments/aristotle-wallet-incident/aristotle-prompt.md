# Aristotle Verification Prompt — SolShield Wallet Incident ("Permission vs. Payment")

Paste this prompt (or upload `wallet-incident-aristotle.zip`) in `https://aristotle.harmonic.fun/`.

---

Verify `apply_incident_step` and `evaluate_incident_pair` in `src/lib.rs` against the five requirements in `REQUIREMENTS.md`.

Reference sanity case:
- Step 1: `EventKind::Approval` for `10_000_000_000` (10,000 USDC at 6 decimals) -> `moved_total == 0` and `active_allowance == Some(10_000_000_000)`.
- Step 2: `EventKind::SpenderTransfer` for `200_000_000` (200 USDC at 6 decimals) -> `moved_total == 200_000_000` (never `10_000_000_000` and never `10_200_000_000`) and `active_allowance == Some(9_800_000_000)`.

Prove all five properties universally over every `IncidentLedger` and `IncidentStep`, report each property as Proved / Refuted / Unresolved, list assumptions, and keep `src/lib.rs` fixed.
