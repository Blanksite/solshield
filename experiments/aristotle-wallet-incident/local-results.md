# Wallet Incident Aristotle candidate — local checks

Local checks on 2026-12-09 against SolShield's real EVM (`src/lib/evm-incident.ts`) and Solana (`src/lib/solana-incident.ts`) Wallet Incident decoders. Both production decoders confirmed that a `10,000 USDC` approval records `1` approval and `0` transfers (`0` moved), while a subsequent `200 USDC` transfer records `1` transfer (`200` moved). The JS specification matched all 10 sequential and boundary cases.

| Local check | Result |
| --- | --- |
| Production EVM & Solana decoders (`10,000 USDC` approve / `200 USDC` transfer) | Agreed (`0` moved on approve, `200` on transfer) |
| TS/JS model on 10 shared cases | 10 / 10 agreed |
| Rust model compilation (`rustc`) | Optional on Windows host (run `node build-wasm.mjs` on a host with `rustc` + `wasm32-unknown-unknown`) |
| Aristotle remote verification | **Proved (11 / 11, 0 refuted, 36 credits)** — [aristotle-result.md](aristotle-result.md) |

From the repository root:

```sh
node experiments/aristotle-wallet-incident/parity.cjs
cargo test --offline --manifest-path experiments/aristotle-wallet-incident/model/Cargo.toml
```

Upload `experiments/aristotle-wallet-incident/wallet-incident-aristotle.zip` (or paste `aristotle-prompt.md`) into `https://aristotle.harmonic.fun/`.
