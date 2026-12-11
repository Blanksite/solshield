<p align="center">
  <img src="./public/evidence/solshield.png" alt="SolShield" width="96" />
</p>

<h1 align="center">SolShield</h1>

<p align="center">Check project claims, review wallet permissions, and follow funds across chains.</p>

<p align="center">
  <a href="https://sol-shield.xyz/">Live app</a> ·
  <a href="https://sol-shield.xyz/tools">All tools</a> ·
  <a href="https://sol-shield.xyz/methodology">Methodology</a> ·
  <a href="https://sol-shield.xyz/articles">Articles</a>
</p>

SolShield is an open-source toolkit for inspecting public onchain activity and reviewing wallet requests before signing. You can run a project check or look up a wallet or transaction without connecting your wallet.

## $SHIELD contract address

Solana mainnet mint: `5eNT7qZhqq9veRX5wySTJ2z2JE9TPHJqJ2JQ8u5Apump`

[Pump.fun](https://pump.fun/coin/5eNT7qZhqq9veRX5wySTJ2z2JE9TPHJqJ2JQ8u5Apump) · [Solscan](https://solscan.io/token/5eNT7qZhqq9veRX5wySTJ2z2JE9TPHJqJ2JQ8u5Apump) · [SolShield](https://sol-shield.xyz/#shield-mint)

## Live tools

| Tool | What it does |
| --- | --- |
| [BuildCheck](https://sol-shield.xyz/buildcheck) | Compare project claims with evidence from source code, websites, and onchain activity. [BuildCheck Pulse](https://sol-shield.xyz/buildcheck/pulse) tracks launches and migrations. |
| [Wallet Incident Check](https://sol-shield.xyz/wallet-incident) | Start with a wallet, transaction, or public X post and follow transfers on Solana and supported EVM networks. |
| [Browser Guard](https://sol-shield.xyz/browser-guard) | Review supported Solana wallet requests in Chrome before they reach the wallet. Try the [signing demo](https://sol-shield.xyz/demos/browser-guard/index.html) with a mock wallet. |
| [Wallet Detox](https://sol-shield.xyz/wallet-detox) | Find active Solana delegates and EVM spending approvals. Review a revoke transaction in your wallet before signing it. |
| [Wallet Detox watchlist](https://sol-shield.xyz/wallet-detox/monitor) | Hold at least 1,000,000 of the current $SHIELD to monitor up to 20 Solana or supported EVM wallets and receive email reminders for approvals that are still active. |
| [Tx Firewall](https://sol-shield.xyz/tx-firewall) | Decode and simulate a Solana transaction before signing. |
| [SolShield MCP](https://sol-shield.xyz/agent-firewall) | Give an MCP client read-only access to SolShield security checks. |
| [Lean 4 Proofs](https://sol-shield.xyz/proofs) | Inspect machine-checked policy properties and the sBPF verification results. |

The [tool catalog](https://sol-shield.xyz/tools) also includes Dev Lineage, Rug Autopsy, Token Audit, Recipient Check, Privacy Check, Wallets to Watch, and Proof-of-Ship Watchdog. The homepage and articles offer English, Indonesian, Dutch, and French.

### How Wallet Detox reminders work

1. Open the [watchlist](https://sol-shield.xyz/wallet-detox/monitor) and sign a message with a Solana wallet to access your private list.
2. Add an address on Solana or a supported EVM network. Choose when to recheck it in days, weeks, or months, and whether to track all approvals or only unlimited approvals.
3. Verify your email in [Reminders](https://sol-shield.xyz/wallet-detox/monitor?tab=reminders). When a review comes due, SolShield rechecks the tracked approvals and emails you if any are still active.

The public [wallet scan](https://sol-shield.xyz/wallet-detox) can be used by address without signing in. Revoking an approval requires a transaction from the wallet that owns it.

## Run locally

Use Node.js 22.13 or later so the local Wallet Detox worker can use SQLite.

```bash
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use [`.env.example`](./.env.example) for optional RPC, database, and email configuration. `VENICE_API_KEY` enables optional AI explanations where supported. See the [privacy policy](https://sol-shield.xyz/privacy) for how SolShield handles wallet data and shared reports.

```bash
npm test
npm run build
npm run ext:typecheck
npm run ext:build
```

Load `extension/dist` as an unpacked extension in Chrome for local development. Check its extension ID against `SOLSHIELD_ALLOWED_EXTENSION_IDS` if you use a different build.

### Set up Wallet Detox email delivery

- For local testing, set `SOLSHIELD_DETOX_DB_PATH` to a private SQLite path and `SOLSHIELD_DETOX_MAIL_MODE=preview`. Set `SOLSHIELD_DETOX_MAIL_DIR` to a private output directory and `SOLSHIELD_DETOX_PUBLIC_ORIGIN` to your local app URL. Run `npm run detox:reminders` to process due reviews.
- For production, configure Postgres with `SOLSHIELD_DETOX_DATABASE_URL`, `DATABASE_URL`, or `POSTGRES_URL`. Set `SOLSHIELD_DETOX_MAIL_MODE=resend`, `RESEND_API_KEY`, `SOLSHIELD_DETOX_MAIL_FROM`, and `SOLSHIELD_DETOX_PUBLIC_ORIGIN`.
- Vercel schedules the reminder check daily through [`vercel.json`](./vercel.json). Set `CRON_SECRET` to authorize the scheduled request.

## Repository guide

| Path | Contents |
| --- | --- |
| [`public/evidence/`](./public/evidence) | Homepage, tool catalog, and articles |
| [`src/app/`](./src/app) and [`src/lib/`](./src/lib) | Tool pages, API routes, and analysis logic |
| [`extension/`](./extension) | Chrome Browser Guard |
| [`mcp-server/`](./mcp-server) | SolShield MCP server |
| [`formal/`](./formal) and [`formal-svm/`](./formal-svm) | Lean 4 proofs, sBPF artifacts, and differential tests |
| [`programs/solshield-policy/`](./programs/solshield-policy) | Experimental Anchor policy program on Solana Devnet |
| [`worker/`](./worker) and [`tests/`](./tests) | Background jobs and automated tests |

The Anchor lab is separate from mainnet analysis. The [proof registry](https://sol-shield.xyz/proofs) describes the verified properties and benchmark setup.

## Deployment notes

- Install with `npm ci`. This repository disables dependency installation scripts.
- Use the trusted client IP header from your ingress. If you set `SOLSHIELD_TRUSTED_CLIENT_IP_HEADER`, configure the ingress to replace any incoming value for that header with a validated client IP.
- For remote Chromium, configure matching `CDP_AUTH_TOKEN` and `BUILDCHECK_BROWSER_AUTH_TOKEN`, use TLS, and isolate browser egress from internal services. See the [BuildCheck setup guide](./BUILDCHECK_SETUP.md).
- Configure Redis for shared quotas across instances. Set `BUILDCHECK_DAILY_WORK_LIMIT` and `SOLSHIELD_DAILY_SERVER_SCANS` according to the deployment's capacity.

## License

[MIT](./LICENSE)
