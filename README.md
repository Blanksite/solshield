<p align="center">
  <img src="./public/evidence/solshield.png" alt="SolShield" width="96" />
</p>

<h1 align="center">SolShield</h1>

<p align="center">
  <strong>Privacy-first, agentic crypto security firewall for Solana &amp; 7 EVM chains — powered by zero-data-retention <a href="https://venice.ai">Venice AI</a> private inference and formally verified Rust &amp; Lean 4 security kernels.</strong>
</p>

<p align="center">
  <a href="https://venice.ai"><img src="https://img.shields.io/badge/Powered%20by-Venice%20AI%20Private%20Inference-111827?style=flat-square&logoColor=white" alt="Powered by Venice AI" /></a>
  <a href="https://sol-shield.xyz/proofs"><img src="https://img.shields.io/badge/Formal%20Proofs-27%2F27%20Proved%20(Aristotle%20%2B%20Lean%204)-059669?style=flat-square" alt="27/27 Formally Proved" /></a>
  <a href="https://sol-shield.xyz/tools"><img src="https://img.shields.io/badge/Chains-Solana%20%2B%207%20EVM-2934FF?style=flat-square" alt="Solana + 7 EVM Chains" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-475569?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://sol-shield.xyz/"><strong>Live App</strong></a> ·
  <a href="https://sol-shield.xyz/tools">All Tools</a> ·
  <a href="https://sol-shield.xyz/docs">Docs</a> ·
  <a href="https://sol-shield.xyz/terminal">Wallet Terminal</a> ·
  <a href="https://sol-shield.xyz/before-you-run">Before You Run It</a> ·
  <a href="https://sol-shield.xyz/phishing-check">Phishing Vision</a> ·
  <a href="https://sol-shield.xyz/wallet-detox/monitor">Wallet Detox Monitor</a> ·
  <a href="https://sol-shield.xyz/buildcheck">BuildCheck</a> ·
  <a href="https://sol-shield.xyz/proofs">Formal Proofs</a> ·
  <a href="https://sol-shield.xyz/agent-firewall">SolShield MCP</a> ·
  <a href="https://sol-shield.xyz/browser-guard">Browser Guard</a> ·
  <a href="https://sol-shield.xyz/methodology">Methodology</a>
</p>


---

SolShield is an open-source, non-custodial security suite for inspecting public onchain activity, auditing project claims, monitoring wallet spending permissions across chains, and reviewing Solana transactions before signing. Every public scanner works read-only by address, signature, or repo URL without connecting a wallet.

## Two Guards, One Job

<p align="center">
  <img src="./.github/assets/perisai-and-siaga.png" alt="Perisai, a blue shield with a friendly face, helps when something is wrong with your wallet. Siaga, an orange stop sign, reads a command before you run it." width="860" />
</p>

**[Perisai](https://sol-shield.xyz/terminal)** is for when something already feels wrong. Tell it what happened in your own words, like “My USDC is gone, I clicked an airdrop link last night”. It asks for what is missing, picks the checks itself, follows the money, and ends with a list of what to do first.

**[Siaga](https://sol-shield.xyz/before-you-run)** is for the moment before. Some fake “prove you’re human” pages, job tests and helpful strangers ask you to paste a command on your computer. Show it to Siaga first. It takes the command apart, opens scrambled text, and says in plain words what it would do. It reads the command. It never runs it, and it isn’t saved.

Siaga runs on **DeepSeek V4.1 Flash Uncensored** (`deepseek-v4-1-flash-1017-uncensored`), on Venice’s private tier. A careful model may refuse to look at malware just when someone needs to know what it does. This one reads it.

| | Perisai | Siaga |
| --- | --- | --- |
| What Venice AI does | Picks the next check from a fixed list, and explains the result | Explains the command in plain words |
| What it can’t do | See your wallet address, call something safe by itself, or move money | Call a command safe, or make a warning smaller |
| Who decides if it’s dangerous | Fixed rules | Fixed rules. The AI can only raise the alarm |
| Source | [`perisai.ts`](./src/app/terminal/perisai.ts) | [`run-check.ts`](./src/lib/run-check.ts) · [`run-explain.ts`](./src/lib/run-explain.ts) |

Neither one needs your recovery phrase. If you paste one by mistake, the page stops before anything is sent.

---

## Why Venice AI Is Core to SolShield

Pre-sign transaction ASTs, unsigned wallet payloads, active token approvals, deployer graphs, and wallet incident traces are sensitive financial security telemetry. Sending them to centralized LLM APIs that retain prompts or train on user inputs breaks the exact privacy guarantees security-conscious crypto users expect.

SolShield uses the **[Venice AI API](https://venice.ai)** (`https://api.venice.ai/api/v1/chat/completions` &amp; `/audio/speech`, `@VeniceAI`) with `venice_parameters: { include_venice_system_prompt: false }` and `cache: "no-store"` across the live production modules listed below, routed over **5 flagship zero-data-retention private lanes** (`fast`, `deep`, `code`, `vision`, `flagship`) plus **Private Zero-Retention TTS** — and an onchain Anchor policy gate that consumes `venice_risk_score` directly. Every Venice call supports native strict JSON Schema validation, live Venice Web Search Citations, automatic primary→fallback failover, and a deterministic local fallback engine so security checks remain reliable even offline or without an API key.

```mermaid
flowchart LR
    U["Web App · Chrome Guard v1.0.2<br/>SolShield MCP · X &amp; TG Bots"] --> D["Deterministic Telemetry Engine<br/>Solana Agave v4.5.0 txv1 · Token-2022 · 7 EVM Chains · Domain Guard"]
    D --> V["Venice AI 5-Lane Flagship Router + Private TTS<br/>api.venice.ai · Zero-Data-Retention (@VeniceAI)<br/>Grok-4.7 · Grok-4.20 Multi-Agent · Kimi-K3.1 Pro · DeepSeek-V4 · Qwen-3.8 · TTS-Kokoro"]
    V --> O["Risk Score (0–100) · Live Web Threat Citations<br/>Vision OCR · Reasoning Trace · Spoken Private Briefing"]
    O --> P["Policy &amp; Signing Layer<br/>Anchor Policy Vault (venice_risk_score &lt;= max)<br/>Human / AI Agent Decision"]
```

### Live Venice AI Integrations in This Repository

| Capability | Role of Venice AI | Source |
| --- | --- | --- |
| **5-Lane Flagship Security Router** | Routes security workloads across verified `privacy: "private"` Venice flagship models (`fast`: `deepseek-v4-1-flash-1017-uncensored`, `deep`: `kimi-k3-1-pro`, `code`: `deepseek-v4-pro-0813`, `vision`: `qwen-3-8-27b`, `flagship`: `grok-4-7` `most_intelligent` → `grok-4-20-multi-agent` 2M ctx) with native strict JSON Schema, live Web Search Citations, reasoning trace extraction, and automatic failover. | [`src/lib/venice-router.ts`](./src/lib/venice-router.ts) |
| **Venice Vision Phishing Scanner (Module #9)** | Inspects uploaded/pasted wallet popups, fake airdrop sites, and support DM screenshots (`PNG/JPEG/WebP/GIF`, zero persistence, `cacheKey: null`) with selectable **Flagship `grok-4-7`**, **2M Multi-Agent `grok-4-20-multi-agent`**, or **Fast Vision `qwen-3-8-27b`**, live Web Threat Citations, Domain Guard, and anti prompt-injection floor defense. | [`src/lib/phishing-vision.ts`](./src/lib/phishing-vision.ts) · [`/phishing-check`](https://sol-shield.xyz/phishing-check) |
| **Private Voice Security Briefings (Module #10)** | Synthesizes zero-data-retention spoken verdict briefings directly in the browser via Venice AI Private TTS (`tts-kokoro` → automatic failover `tts-xai-v1`, `Cache-Control: no-store`). | [`src/lib/venice-voice.ts`](./src/lib/venice-voice.ts) · [`/api/venice-voice`](./src/app/api/venice-voice/route.ts) |
| **Pre-Sign Tx Firewall Audit** | Auto-routes standard Solana tx audits to `fast` (`deepseek-v4-1-flash-1017-uncensored`) and escalates critical / Token-2022 TransferHook threats to `flagship` (`grok-4-7`) for structured `riskScore`, `classification`, and `privacyAttestation`. | [`src/lib/venice-ai.ts`](./src/lib/venice-ai.ts) (`auditTransactionWithVenice`) |
| **Private DeFi Intent Parser** | Translates natural-language swap intents into guarded Jupiter swap parameters before policy enforcement. | [`src/lib/venice-ai.ts`](./src/lib/venice-ai.ts) (`parseDeFiIntentWithVenice`) |
| **Agentic Report Review Planner** | Plans evidence-reading order for the **Airdrop Review** (`claim`) and **Wallet Incident Analyst** (`incident`) agents based on live onchain signals. | [`src/lib/report-agent-plan.ts`](./src/lib/report-agent-plan.ts) (`planReview`) |
| **Solana Wallet Detox Auditor** | Explains active SPL / Token-2022 delegate exposures and revoke priorities in plain language (EN / ID / NL / FR). | [`src/lib/wallet-detox.ts`](./src/lib/wallet-detox.ts) |
| **Multi-Chain EVM Detox Auditor** | Synthesizes ERC-20 unlimited spending approval findings across Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Smart Chain, and Robinhood Chain L2. | [`src/lib/evm-detox.ts`](./src/lib/evm-detox.ts) |
| **Token Security Scanner** | Produces grounded briefings on mint/freeze authorities, Token-2022 extensions, and holder risk signals. | [`src/lib/token-scanner.ts`](./src/lib/token-scanner.ts) |
| **BuildCheck Live Try** | Reads the page of a crypto project and picks which button to press next, only from a list that fixed rules call safe. Fixed rules, not the AI, judge what happened. | [`src/lib/buildcheck/product-try.ts`](./src/lib/buildcheck/product-try.ts) (`pickWithVenice`) |
| **Wallet Terminal** | Explains a finished wallet, token, link, transaction or screenshot check in plain words and answers follow-up questions. Recovery phrases are stopped before they reach the AI. | [`src/lib/terminal-answer.ts`](./src/lib/terminal-answer.ts) · [`/terminal`](https://sol-shield.xyz/terminal) |
| **Perisai, the Terminal Agent** | Reads what happened to someone’s wallet and picks the next check from a fixed list, until there is an answer. Fixed rules decide what is dangerous, and the AI never sees the address. | [`src/app/terminal/perisai.ts`](./src/app/terminal/perisai.ts) · [`/terminal`](https://sol-shield.xyz/terminal) |
| **Siaga, the Command Reader** | Explains a pasted command in plain words with an uncensored private model, because a careful one may refuse to look at real malware. Fixed rules give the verdict. The AI can raise it, never lower it. | [`src/lib/run-explain.ts`](./src/lib/run-explain.ts) · [`/before-you-run`](https://sol-shield.xyz/before-you-run) |
| **Dev Lineage &amp; Launch Forensics** | Explains in a few plain sentences which wallet made a token, how many tokens that wallet has made, and what could not be seen. Fixed rules decide the verdict. | [`src/lib/dev-lineage.ts`](./src/lib/dev-lineage.ts) |
| **Privacy Rings Visibility Explainer** | Answers user privacy questions (`participants`, `payment`, `implication`) strictly grounded in observed cryptographic facts. | [`src/lib/rings-explanation.ts`](./src/lib/rings-explanation.ts) (`explainRingVisibility`) |
| **Onchain Policy Vault Gate** | Experimental Anchor instruction `verify_and_record_execution` enforces `venice_risk_score <= policy.max_allowed_risk_score` onchain alongside a 24h lamport cap. | [`programs/solshield-policy/`](./programs/solshield-policy) · [`src/lib/anchor-idl.ts`](./src/lib/anchor-idl.ts) |

### Planned Expansion on Venice
- **E2EE Confidential Compute (`e2ee-*`) lane:** Optional end-to-end encrypted TEE inference lane (`e2ee-kimi-k3-1-pro-p`) for institutional treasury and multisig audits.
- **Browser Guard live DOM + Vision guardrails:** Pair real-time Chrome Browser Guard interception directly with the `fast` and `flagship` private Venice lanes for instant overlay warnings.

---

## Live Tools

| Tool | What it does |
| --- | --- |
| [BuildCheck](https://sol-shield.xyz/buildcheck) | Paste a coin, website, GitHub link or X post and get three plain answers: does the tech work, is this its coin, and can this coin hurt you. Then watch our browser [try the product live](#buildcheck-try-the-product-live). [BuildCheck Pulse](https://sol-shield.xyz/buildcheck/pulse) tracks launches and migrations. |
| [Wallet Terminal](https://sol-shield.xyz/terminal) (early version) | Tell Perisai what happened, or paste a wallet, token, link, transaction or screenshot, and get a plain answer about what can go wrong on Solana and EVM networks. After a theft it follows the money and helps you find out how they got in. No wallet connection. |
| [Before You Run It](https://sol-shield.xyz/before-you-run) | Paste a command someone gave you. Siaga says what each piece does and what you could lose, before you run it. There is also a list for when you already did. |
| [Airdrop Check](https://sol-shield.xyz/airdrop) | Inspect an airdrop link and preview its transaction before signing. |
| [Wallet Detox](https://sol-shield.xyz/wallet-detox) | Scan active Solana delegates and EVM spending approvals across **8 chains** (Solana, Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Smart Chain, Robinhood Chain L2) and review revoke transactions before signing. |
| [Wallet Detox Monitor](https://sol-shield.xyz/wallet-detox/monitor) | Mobile-first multi-chain physical wallet card deck &amp; stacked reminder schedule. Monitor Solana &amp; EVM wallets (2 free slots, expandable up to 20) with scheduled email digests for approvals that remain active, plus a warning if an approved EVM contract joins the exploited list. |
| [Wallets to Watch](https://sol-shield.xyz/wallets) | Track smart money, early buyers, and dev wallets across Solana &amp; EVM with chain-differentiated physical cards, live activity timelines, and EIP-7702 delegation drift checks. |
| [Tx Firewall](https://sol-shield.xyz/tx-firewall) | Decode and simulate Solana transactions (including Agave v4.5.0 `txv1` &amp; Token-2022 `BurnChecked` / `TransferHook`) with Venice AI private risk scoring before signing. |
| [Phishing Vision](https://sol-shield.xyz/phishing-check) | Upload or paste any suspicious wallet popup, fake airdrop page, or support DM screenshot for zero-retention Venice AI Vision phishing inspection fused with Domain Guard &amp; prompt-injection defense. |
| [Browser Guard (v1.0.2)](https://sol-shield.xyz/browser-guard) | Review supported Solana and EVM wallet requests in Chrome. Optional **Claim Only** lets you share your address while blocking supported EVM spending approvals, signatures and unverified calls in that tab. [Add it from the Chrome Web Store](https://chromewebstore.google.com/detail/solshield-browser-guard/dkddplibjobnngcgdhiglallpgclfhih), [download the ZIP](https://sol-shield.xyz/downloads/solshield-browser-guard-v1.0.2.zip) or try the [signing demo](https://sol-shield.xyz/demos/browser-guard/index.html) with a mock wallet. |
| [Wallet Incident Check](https://sol-shield.xyz/wallet-incident) | Start from a wallet, transaction signature, or public X post and trace fund movements vs permission changes across Solana and supported EVM networks. |
| [SolShield MCP](https://sol-shield.xyz/agent-firewall) | Give autonomous AI agents and MCP clients read-only access to SolShield pre-sign and forensic checks. [Connect yours in one line](#connect-your-ai-agent). |
| [Formal Proofs](https://sol-shield.xyz/proofs) | Inspect machine-checked security proofs across **Harmonic Aristotle Rust kernels** and **Lean 4 / sBPF** verification suites. |

The [tool catalog](https://sol-shield.xyz/tools) also includes **Dev Lineage**, **Rug Autopsy**, **Token Audit**, **Recipient Check**, **Privacy Check**, and **Proof-of-Ship Watchdog**. The app supports **English, Indonesian, Dutch, and French**.

---

## Connect Your AI Agent

Your agent can check a coin, a website or a transaction before it signs anything. It can only read, and it never asks for a key.

```bash
# Claude Code
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp

# Codex
codex mcp add solshield --url https://sol-shield.xyz/api/mcp

# Antigravity
agy mcp add solshield https://sol-shield.xyz/api/mcp
```

Any other client that speaks Streamable HTTP can use the same address. Then ask: “Use SolShield to check if jup.ag is the real website.” The [MCP guide](https://sol-shield.xyz/docs/mcp) lists all 11 tools.

---

## BuildCheck: Try the Product Live

Many coins claim to have a working product. BuildCheck opens the project's own website in a real browser and uses it, while you watch every step.

<p align="center">
  <img src="./.github/assets/buildcheck-live-try.png" alt="BuildCheck result for the $arc coin: real and running, the project shows this coin address, and no warning signs. Below it, the steps our browser took on arc.fun." width="860" />
</p>
<p align="center"><sub>A real check of $arc on 27 December 2026. Not an endorsement and not financial advice.</sub></p>

| What the browser tries | What it proves |
| --- | --- |
| Asks the project's AI two questions with known answers | A real AI gets them right. One prepared reply to both questions is called out. |
| Pastes the addresses of two well-known coins | A real scanner names both. |
| Searches for a word on the page, then for a made-up word | A real search shows results for the first and none for the second. |
| Presses buttons that look like the product | Live data arrives, or a result appears. |
| Watches numbers that move by themselves | A counter that keeps moving while the page receives no data is not a live number. |

Every check also looks for signs that people use the project: code package downloads, app downloads from GitHub, and recent activity on the Solana program named in its code.

**What it never does:** connect a wallet, sign in, pay, download, fill in personal details or write in a chat with real people. It stays on the project's own website.

**What it cannot tell you:** a product that opens only with a wallet or an account is reported as exactly that, not as fake. A visit takes up to about a minute, and one that proves nothing says so. The rules are in [`product-try-rules.ts`](./src/lib/buildcheck/product-try-rules.ts), and the visit itself is in [`product-try.ts`](./src/lib/buildcheck/product-try.ts).

---

## Formally Verified Security Kernels

Critical SolShield policy and accounting logic is backed by machine-checked proofs in [`experiments/`](./experiments), [`formal/`](./formal), and [`formal-svm/`](./formal-svm):

| Rust Kernel | Scope | Verification Result |
| --- | --- | --- |
| `verified_reward` | Live WASM reward calculation bounds &amp; conservation | **7 / 7 Proved** (0 Refuted) |
| `verify_and_record_execution` | Policy Vault `venice_risk_score` gate, 24h rolling cap, emergency lock &amp; transfer-hook guard | **9 / 9 Proved** (0 Refuted) |
| `apply_incident_step` | Permission vs Payment invariant (e.g. token approval records `0` moved funds) | **11 / 11 Proved** (0 Refuted) |

All **27 / 27** Rust properties are verified with Harmonic Aristotle alongside Lean 4 policy proofs and sBPF differential tests. See the [Proof Registry](https://sol-shield.xyz/proofs) for full artifacts.

---

## How Wallet Detox Email Reminders Work

1. Open the [Wallet Detox Monitor](https://sol-shield.xyz/wallet-detox/monitor) and sign a message with a Solana wallet to unlock your private watchlist.
2. Add any address on Solana or a supported EVM network — each wallet renders as a chain-differentiated physical card. Choose the recheck cadence (days, weeks, or months) and approval scope (all approvals or unlimited approvals only).
3. Verify your email in [Reminders](https://sol-shield.xyz/wallet-detox/monitor?tab=reminders). When a scheduled review comes due, SolShield rechecks the tracked approvals and emails a single digest only if matching approvals are still active. Once all scheduled reviews complete, your email address is automatically removed.

The public [wallet scan](https://sol-shield.xyz/wallet-detox) works by address without signing in. Revoking an approval always requires a transaction signed by the owning wallet.

### Wallet Changes

Choose a wallet in Watchlist and select **Check now** to compare detected approvals with the previous successful scan. An existing watch or an unlimited-only reminder may need a first full scan. The comparison includes additions, removals, increases, decreases, newly unlimited limits and changes in Permit2 expiry. A failed check leaves the previous result intact. The original scheduled review keeps its own scope, initial approvals and due date.

| Watchlist | Wallets | Visible history | Target interval with alerts on |
| --- | ---: | ---: | ---: |
| Free | 2 | 7 days | 24 hours |
| At least 1,000,000 $SHIELD | 20 | 90 days | Daily on Vercel, 6 hours with a continuous worker |

The timeline keeps the latest result and earlier changes, up to 90 comparisons per wallet. Wallet removal also deletes its snapshots and history. EVM discovery covers a limited set of recent events and allowance probes. Saved approvals are read again even after they leave that window. Changes between scans can go unseen.

After verifying an email in Reminders, turn on **Email alerts** separately for each wallet. The worker checks until the scheduled review and only emails about new approvals, higher limits or newly unlimited access. Manual checks can flag a change for the next automatic check. Turning off email clears pending alerts. Checks remain available manually after the review.

---

## Run Locally

Use **Node.js 22.13 or later** (required for the local SQLite Wallet Detox worker).

```bash
npm ci
cp .env.example .env.local
# Add VENICE_API_KEY in .env.local to enable live zero-data-retention Venice AI inference
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). See [`.env.example`](./.env.example) for Venice AI, RPC, database, and email settings, and the [privacy policy](https://sol-shield.xyz/privacy) for how SolShield handles wallet telemetry and shared reports.

### Test &amp; Build Commands

```bash
npm test              # Full Vitest suite (1,570+ unit & integration tests)
npm run build         # Next.js production build
npm run ext:typecheck # Chrome Browser Guard TypeScript check
npm run ext:build     # Build Chrome Browser Guard MV3 bundle into extension/dist
```

Load `extension/dist` as an unpacked extension in Chrome for local development. Match its extension ID against `SOLSHIELD_ALLOWED_EXTENSION_IDS` when testing a custom build.

### Set Up Wallet Detox Email Delivery

- **Local preview:** Set `SOLSHIELD_DETOX_DB_PATH` to a private SQLite path, `SOLSHIELD_DETOX_MAIL_MODE=preview`, `SOLSHIELD_DETOX_MAIL_DIR` to a local output directory, and `SOLSHIELD_DETOX_PUBLIC_ORIGIN` to your local URL. Run `npm run detox:reminders` to process due reviews.
- **Production:** Configure Postgres (`SOLSHIELD_DETOX_DATABASE_URL`, `DATABASE_URL`, or `POSTGRES_URL`) plus `SOLSHIELD_DETOX_MAIL_MODE=resend`, `RESEND_API_KEY`, `SOLSHIELD_DETOX_MAIL_FROM`, and `SOLSHIELD_DETOX_PUBLIC_ORIGIN`.
- Vercel triggers the daily reminder check via [`vercel.json`](./vercel.json) protected by `CRON_SECRET`.
- The daily trigger first warns verified subscribers whose EVM wallets still approve a contract listed in [`compromised-spenders.ts`](./src/lib/compromised-spenders.ts). After you add a contract and deploy, use **Run** on the cron job in Vercel to send those warnings right away.
- The daily trigger also picks up due Wallet Changes checks. For subdaily checks and timely retries, run the persistent `npm run detox:reminders` worker against the same database. Only set `SOLSHIELD_DETOX_CONTINUOUS_WORKER=1` on Vercel while this worker is running. Actual delivery depends on worker availability and successful chain reads.

---

## Repository Guide

| Path | Contents |
| --- | --- |
| [`src/lib/venice-ai.ts`](./src/lib/venice-ai.ts) | Core Venice AI zero-retention client, transaction auditor, and private DeFi intent parser |
| [`src/app/`](./src/app) &amp; [`src/lib/`](./src/lib) | Next.js App Router pages, API routes, multi-chain scanners, and Venice synthesis modules |
| [`src/components/`](./src/components) | Mobile-first physical wallet card decks, Wallet Detox Monitor, BuildCheck UI, and Report Agent |
| [`extension/`](./extension) | Chrome Browser Guard MV3 extension (`v1.0.2`) |
| [`mcp-server/`](./mcp-server), [`packages/`](./packages) | SolShield MCP server for read-only AI agent security guardrails, and the [`solshield-mcp`](https://www.npmjs.com/package/solshield-mcp) command line client |
| [`src/content/docs/`](./src/content/docs) | The [documentation](https://sol-shield.xyz/docs) in English, Indonesian, Dutch and French |
| [`vendor/`](./vendor) | Small replacements we wrote ourselves for libraries with known security notes |
| [`experiments/`](./experiments), [`formal/`](./formal), [`formal-svm/`](./formal-svm) | Harmonic Aristotle Rust verification specs (`27/27 Proved`), Lean 4 proofs, and sBPF artifacts |
| [`programs/solshield-policy/`](./programs/solshield-policy) | Experimental Anchor Policy Vault program on Solana Devnet (`venice_risk_score` gate) |
| [`public/evidence/`](./public/evidence) | Homepage, tool catalog, methodology, and multilingual articles |
| [`worker/`](./worker) &amp; [`tests/`](./tests) | Background reminder/bot workers and automated test suite |

The Anchor lab is separate from mainnet analysis.

---

## Deployment Notes

- Install with `npm ci`. This repository disables dependency installation scripts.
- Configure your ingress to overwrite any incoming client header used in `SOLSHIELD_TRUSTED_CLIENT_IP_HEADER` with a validated client IP.
- For remote Chromium in BuildCheck, configure matching `CDP_AUTH_TOKEN` and `BUILDCHECK_BROWSER_AUTH_TOKEN`, use TLS, and isolate browser egress from internal services. See [`BUILDCHECK_SETUP.md`](./BUILDCHECK_SETUP.md).
- Configure Redis for shared quotas across instances and tune `BUILDCHECK_DAILY_WORK_LIMIT` and `SOLSHIELD_DAILY_SERVER_SCANS` to deployment capacity.

## Security

Found a way in? Please [tell us privately](https://github.com/Blanksite/solshield/security/advisories/new) instead of opening a public issue. [`SECURITY.md`](./SECURITY.md) says what to send.

## License

[MIT](./LICENSE)
