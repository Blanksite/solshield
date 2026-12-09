# Aristotle Verification Prompt — SolShield Policy Vault

Paste this prompt (or upload `policy-vault-aristotle.zip`) in `https://aristotle.harmonic.fun/`.

---

Verify the Rust decision function `verify_and_record_execution` in `src/lib.rs` against the five requirements in `REQUIREMENTS.md`.

Reference sanity case:
- `max_daily_spend_lamports = 1_000_000_000` (1 SOL)
- `spent_today_lamports = 800_000_000` (0.8 SOL)
- `spend_lamports = 300_000_000` (0.3 SOL)
- Within the same 24-hour window (`0 <= now_timestamp - window_start_timestamp < 86_400`), `verify_and_record_execution` must return `Err(PolicyError::DailySpendLimitExceeded)`.
- At the 24-hour reset boundary (`now_timestamp - window_start_timestamp = 86_400`), it must reset prior spend and return `Ok(...)` with `spent_today_lamports = 300_000_000`.

Prove all five properties universally over every `PolicyState` and `ExecutionInput`, report each property as Proved / Refuted / Unresolved, list assumptions, and keep `src/lib.rs` fixed.
