# Policy Vault Aristotle candidate — local checks

Local checks on 2026-12-09 against SolShield Policy Vault (`programs/solshield-policy/src/lib.rs`). The JS/BigInt reference model verified all 12 shared cases, matching Anchor's `SECONDS_PER_DAY = 86_400`, security gate ordering, checked arithmetic overflow rejection, and the X campaign scenario (`1 SOL` daily cap with `0.8 SOL` already spent rejecting a `0.3 SOL` request).

| Local check | Result |
| --- | --- |
| JS/Anchor spec on 12 shared cases | 12 / 12 agreed |
| Rust model compilation (`rustc`) | Pending (run on host with `rustc` / `cargo`) |
| Aristotle remote verification | Pending submission (`policy-vault-aristotle.zip`) |

From the repository root:

```sh
node experiments/aristotle-policy-vault/parity.cjs
cargo test --offline --manifest-path experiments/aristotle-policy-vault/model/Cargo.toml
```

Upload `experiments/aristotle-policy-vault/policy-vault-aristotle.zip` (or paste `aristotle-prompt.md`) into `https://aristotle.harmonic.fun/`.
