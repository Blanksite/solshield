# BuildCheck reward receipt parity

Local results on 2026-12-07 against SolShield commit `dd1f9eb`, using Rust 1.100.1. The TypeScript decoder and compiled Rust decision function returned the same amount or both declined a receipt on all 12 shared cases. The model trusts the input facts supplied by the caller. This comparison covers the mutations of the named transaction in the harness.

The finalized Kamino fixture at slot **445306754** returned **23045016 base units of USDC (23.045016 USDC)** for the credited wallet. A synthetic variant that additionally paid a reconciled treasury fee returned the same wallet reward. Ten mutations returned no receipt, including a vault deposit alone, a treasury-only payment, a transfer to an unrelated account, a different mint, zero net wallet credit, and mismatched vault fees. The real positive receipt identifies a payment from this farm to this wallet.

| Local check | Result |
| --- | --- |
| TypeScript vs. Rust on shared input | 12 / 12 agreed |
| Existing TypeScript farm-reward tests | 18 / 18 passed |
| Rust model unit tests | 5 / 5 passed |

From the repository root, with project dependencies installed and a Rust toolchain available:

```sh
node experiments/aristotle-reward/parity.cjs
node node_modules/vitest/vitest.mjs run tests/farm-reward-receipt.test.ts
cargo test --offline --manifest-path experiments/aristotle-reward/model/Cargo.toml
```

The three checks run offline against the repository fixture. An Aristotle property status, assumptions and project ID belong in the remote verification result.
