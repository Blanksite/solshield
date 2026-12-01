<p align="center">
  <img src="./public/logo.jpg" alt="SolShield Retro Tech Logo" width="180" style="border-radius: 24px;" />
</p>

<h1 align="center">SolShield Protocol</h1>

<p align="center">
  <strong>Forensic BuildCheck V2, Non-Custodial Pre-Sign Tx Firewall &amp; MCP Agent Guard</strong><br>
  <em>Powered by <a href="https://venice.ai">Venice AI</a> Zero-Data-Retention Private Inference</em>
</p>

<p align="center">
  <a href="https://sol-shield.xyz"><img src="https://img.shields.io/badge/Live_App-sol--shield.xyz-14F195?style=for-the-badge&logo=vercel&logoColor=black" alt="Live App"></a>
  <a href="https://sol-shield.xyz/buildcheck"><img src="https://img.shields.io/badge/BuildCheck_V2-Live-2934FF?style=for-the-badge" alt="BuildCheck V2"></a>
  <a href="https://sol-shield.xyz/proofs"><img src="https://img.shields.io/badge/Lean_4_+_sBPF_.so-2008B_·_96_CUs_·_38.8x_JIT-10B981?style=for-the-badge" alt="Lean 4 Formal Proofs & sBPF Binary"></a>
  <a href="https://sol-shield.xyz/agent-firewall"><img src="https://img.shields.io/badge/MCP_Agent_Firewall-Live-10B981?style=for-the-badge" alt="MCP Firewall"></a>
</p>

## Official $SHIELD Token

| | |
|---|---|
| **Contract Address (CA)** | `CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx` |
| **Chain** | Solana |
| **Links** | [Pump.fun](https://pump.fun/coin/CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx) · [DexScreener](https://dexscreener.com/solana/CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx) · [Solscan](https://solscan.io/token/CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx) · [X @usesolshield](https://x.com/usesolshield) |

> Always verify the CA against this README, [sol-shield.xyz](https://sol-shield.xyz), or [@usesolshield](https://x.com/usesolshield). Any other address is not official.

<p align="center">
  <a href="https://builtinvenice.ai"><img src="https://img.shields.io/badge/Built_in_Venice-Submission_Ready-14F195?style=flat-square&logo=shield" alt="Built in Venice"></a>
  <a href="https://solana.com"><img src="https://img.shields.io/badge/Solana-Actions_%26_Blinks-9945FF?style=flat-square&logo=solana" alt="Solana Actions"></a>
  <a href="https://www.anchor-lang.com"><img src="https://img.shields.io/badge/Anchor-v0.30.1-blue?style=flat-square" alt="Anchor v0.30.1"></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-15_(App_Router)-000000?style=flat-square&logo=nextdotjs" alt="Next.js 15"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-emerald?style=flat-square" alt="MIT License"></a>
</p>

---

## Overview

**SolShield Protocol** is an open-source, non-custodial **Forensic BuildCheck V2 auditor**, **Pre-Sign Solana Transaction Firewall**, **Solana Actions (Blinks) inspector**, **Dev Lineage investigator**, and **MCP AI Agent Firewall** powered by **[Venice AI](https://venice.ai)** private zero-retention inference.

Everything in the core security suite operates live on **Solana Mainnet RPC** (plus EVM/Robinhood L2 support), with permanent Neon Postgres + Vercel Blob report archiving, 24/7 X (`@usesolshield`, `@SolShieldScan` — including BuildCheck Baby ELI5 mode) & Telegram (`@UseSolShieldBot`) bots, and a Chrome MV3 Browser Guard extension.

> **Network scope note:** The core BuildCheck V2 auditor, Pre-Sign Bytecode Decompiler (`/api/audit`), MCP Agent Firewall (`/api/mcp`), Token Mint Auditor, Wallet Detox, Dev Lineage, and Jupiter Blinks all run live on **Mainnet**. The optional Rust/Anchor `programs/solshield-policy` PDA lab (`ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4`) is an **experimental Devnet-only module** and is not required for mainnet scanning or transaction protection.

---

## Key Features & Capabilities (Live on Mainnet)

1. **BuildCheck V2 Forensic Auditor & Lean 4 Proof Auditor (`/buildcheck`, `/buildcheck/feed`, `/buildcheck/pulse`, `/buildcheck/deployers`):** Audits tokens, GitHub repos, websites, and X claims with headless Chromium inspection, safe 1-click interactive CTA probes, 6-level verdicts, 1-Clip Dump Impact math, streaming **Ask BuildCheck** Q&A, permanent Neon Postgres + Vercel Blob archives (`/buildcheck/c/<id>/<slug>`), a 3-column Pulse Launch Radar, and an automated **Lean 4 Proof Auditor** that inspects `lakefile` / `.lean` files to catch `sorry`, `admit`, and custom `axiom` bypasses.
2. **Lean 4 Formal Verification, Native sBPF `.so` Binary, LiteSVM vs `lean-svm-jit` Benchmarks & 1-Click Repo Verifier (`/proofs`, `formal/`, `formal-svm/`):** 26 public machine-checked Lean 4 theorems (`0 sorry`, `0 custom axioms`, CI-verified via `.github/workflows/lean-proofs.yml`), an interactive **1-Click Solana Lean 4 Repo Verifier** with shareable X/PNG receipts, AND an executable **`SolShieldSVM.PolicyGuard`** program compiled directly from Lean 4 into a **2,008-byte Solana sBPF v3 `.so`** binary (`209` instructions, `0 B` stack, `0 B` heap) via `aeyakovenko/lean-svm` — verified end-to-end across **36/36 differential tests** (`12 × LiteSVM 0.18.2` + `12 × lean-svm-jit Eager` + `12 × lean-svm-jit OnTheFly`) at **`75 / 76 / 96 CUs` (`0 CU delta`)** and **`1.79 µs/tx` (`558,089 tx/s`, `38.81×` faster than LiteSVM)** on `aeyakovenko/lean-svm-jit`.
3. **Pre-Sign Bytecode Decompiler & Sandbox (`/` & `POST /api/audit`):** Decompiles raw wire-format Solana transactions (`Legacy` & `Versioned V0`) and Solana Action (`solana-action:`) payloads into human-readable ASTs before signing, flagging `SPL SetAuthority` owner hijacks, unlimited `ApproveChecked` delegates, and Token-2022 `TransferHook` / `PermanentDelegate` traps — with live Solana Mainnet RPC simulation and 1-click test drainer verification (no wallet required).
4. **MCP AI Agent Firewall (`/agent-firewall` & `POST /api/mcp`):** Streamable HTTP MCP server guarding Claude, Cursor, and autonomous trading agents across Solana, Robinhood L2, and major EVM chains.
5. **24/7 X & Telegram Forensic Bots (`@usesolshield`, `@SolShieldScan`, `@UseSolShieldBot`):** Instant forensic Evidence Cards and plain-English **BuildCheck Baby** (`@usesolshield baby` / `@SolShieldScan baby`) cards backed by the permanent archive.
6. **1-Click SPL Delegate Revoker (`/wallet-detox`) & Dev Lineage (`/dev-lineage`):** Detects and revokes unlimited token allowances (`Instruction Tag 5`) and traces multi-hop deployer funding trees.
7. **Official Solana Actions & Blinks Studio:** Compliant with Solana Actions specification (`/api/actions/audit-swap` + `/actions.json`) with interactive live Jupiter swap Blink auditing.
8. **Optional Devnet Beta Lab — Anchor Policy PDA (`programs/solshield-policy`):** Experimental Rust/Anchor smart contract deployed on **Solana Devnet** (`ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4`) for prototyping per-wallet `SecurityPolicy` PDAs (spend caps, risk thresholds, emergency lock flag). Its state machine invariants are formally proved in `formal/SolShield/PolicyVault.lean`; the contract itself is Devnet-only and not required for mainnet firewall/auditor usage.

---

## Why SolShield + Venice AI?

1. **Eliminate Blind-Signing on Solana & Blinks:** Decompiles raw wire-format Solana transactions (`Legacy` & `Versioned V0`) and Solana Action (`solana-action:`) payloads before signing.
2. **Venice AI audit explanations:** Optional inference complements deterministic transaction and token checks. The application handles public BuildCheck report storage separately.
3. **Devnet Policy Vault via Anchor:** The program checks policy values on its own instruction and updates a per-wallet PDA. The mainnet scanner can assess transactions before the wallet asks for a signature.

---

## System Architecture

```mermaid
flowchart LR
    Tx["Raw Solana Tx / Blink URL / Natural Intent"] --> Parser["Bytecode & Token-2022 Inspector"]
    Parser --> Venice["Venice AI Private Auditor (llama-3.3-70b)"]
    Venice --> Verdict["Pre-sign risk report"]
    Parser --> Verdict
    Policy["Devnet Policy Vault"] --> PDA["Wallet-owned policy account"]
```

### Repository Structure

```text
solshield/
├── programs/
│   └── solshield-policy/
│       └── src/lib.rs                  # Rust / Anchor smart contract (SecurityPolicy PDA)
├── src/
│   ├── lib/
│   │   ├── solana-parser.ts            # Wire-format Solana Tx decompiler & Token-2022 hook detector
│   │   ├── venice-ai.ts                # Venice AI API integration (Risk Audit + DeFi Intent Parser)
│   │   ├── anchor-idl.ts               # Deterministic PDA derivation & IDL helper
│   │   └── presets.ts                  # Real serialized Solana attack & safe swap scenarios
│   └── app/
│       ├── page.tsx                    # Interactive Firewall, Intent Copilot & PDA Vault UI
│       └── api/
│           ├── audit/route.ts          # POST transaction simulation & Venice AI audit API
│           ├── intent/route.ts         # POST natural-language intent to guarded Jupiter swap
│           └── actions/audit-swap/     # Official Solana Actions & Blinks GET/POST/OPTIONS endpoint
├── public/
│   └── actions.json                    # Solana Actions discovery manifest
└── tests/
    ├── firewall-engine.test.ts         # Vitest unit test suite for parser, Venice audit & PDA policies
    └── solshield-policy.anchor.ts      # Anchor program integration test helper
```

---

## Security & Smart Contract Engineering Highlights

### 1. Anchor Program (`programs/solshield-policy/src/lib.rs`)
* **Canonical PDA Validation:** Derives per-wallet policy state at `seeds = [b"solshield_policy", owner.key().as_ref()]` with canonical bump verification.
* **Strict Authority Constraints:** Uses `has_one = owner @ SolShieldError::UnauthorizedOwner` and `Signer<'info>` on all policy mutations (`update_policy`, `manage_whitelist`, `set_emergency_lock`, `verify_and_record_execution`).
* **Checked Arithmetic & Rolling 24h Window:** Uses `.checked_add()` and `.checked_sub()` with `Clock::get()?.unix_timestamp` to reset and enforce daily lamport spending limits safely without integer overflow vulnerabilities.

### 2. Bytecode Threat Detection (`src/lib/solana-parser.ts`)
* **`OWNER_AUTHORITY_HIJACK`:** Detects `SPL Token Instruction Tag 6 (SetAuthority)` reassigning `AccountOwner` or `CloseAccount` authority to an external attacker.
* **`TOKEN_2022_UNVERIFIED_TRANSFER_HOOK` & `TOKEN_2022_PERMANENT_DELEGATE`:** Inspects `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` instructions for unverified 5th-account `TransferHook` CPI programs and `PermanentDelegate` (Tag 35) clawback authorities.
* **`UNLIMITED_DELEGATE_APPROVAL`:** Flags `Approve` / `ApproveChecked` instructions granting persistent token allowances.

---

## User Safety, Wallet Permissions & Privacy Disclosure

* **100% Non-Custodial:** SolShield never asks for, accesses, or stores private keys or seed phrases. All transaction analysis is read-only pre-sign simulation.
* **Bring Your Own Key (BYOK):** The web app keeps your Venice AI key in the current tab's session storage when available. SolShield relays the key to Venice AI for requested inference. BuildCheck reports have a separate storage policy for sharing and reuse.
* **Disclaimer:** SolShield is an independent open-source community project built on the Venice AI API and is not an official Venice AI product.

---

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm ci

# 2. Run the automated security & unit test suite
npm test

# 3. Start the local Next.js development server
npm run dev
```

Open `http://localhost:3000` in your browser. You can test all 4 live wire-format Solana transaction presets immediately, or click **Configure Venice API Key (BYOK)** in the top navigation bar to enable live Venice LLM inference.

### Optional Environment Variables (`.env.local`)

```env
# Optional server-side fallback key (users can also supply their own key via UI BYOK)
VENICE_API_KEY=your_venice_api_key_here
```

---

## Release configuration

- Install from the lockfile using `npm ci`. The project disables dependency installation scripts so the legacy Solana token SDK uses the JavaScript bigint implementation. Package advisories remain tracked until the legacy dependency is replaced.
- Use the bundled Browser Guard ID or set `SOLSHIELD_ALLOWED_EXTENSION_IDS` for an alternate build. Confirm the ID in Chrome when loading the extension.
- On Vercel, API limits use its client IP header. On other hosts, set `SOLSHIELD_TRUSTED_CLIENT_IP_HEADER` only after the ingress strips the incoming header and replaces it with one validated client IP. Configure the project hostname using the platform environment or `SOLSHIELD_ALLOWED_HOSTS`.
- On each CDP endpoint, configure `CDP_AUTH_TOKEN` and the matching client `BUILDCHECK_BROWSER_AUTH_TOKEN`. Use a TLS endpoint for remote connections and isolate Chromium network egress from private networks, cloud metadata and application control plane services.
- Set `BUILDCHECK_DAILY_WORK_LIMIT` separately from `SOLSHIELD_DAILY_SERVER_SCANS`. Configure Redis for shared quotas and bot publication reservations across instances.
- The extension review runs in a browser-owned SolShield window. Provider coverage depends on the wallet and on which calls its page-world wrapper can intercept. Confirm the final action in the wallet.

## License

MIT
