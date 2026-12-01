# `@usesolshield/mcp` (v1.2.0)

Zero-dependency **Model Context Protocol (MCP)** server exposing SolShield's **11 non-custodial Web3 security tools** directly to AI coding and trading agents (**Claude Code, Cursor, Codex, Antigravity, OpenClaw**).

## Exposed Tools (11)

| # | Tool | Purpose |
|---|---|---|
| 1 | `solshield_guard_trade` | Pre-sign ALLOW / WARN / BLOCK trade guard (Solana + 7 EVM chains + prompt-injection firewall) |
| 2 | `solshield_sanitize_prompt` | Zero-retention prompt-injection detector & sanitizer for scraped Web3 metadata |
| 3 | `solshield_check_token_security` | Live RPC mint/freeze authority, EIP-1967 proxy, Sourcify & swap-tax simulation |
| 4 | `solshield_audit_wallet_approvals` | Read-only SPL / Token-2022 delegate + ERC-20 / Permit2 / EIP-7702 Wallet Detox |
| 5 | `solshield_check_wallet_activity` | Live balance & recent on-chain moves across Solana + 7 EVM chains |
| 6 | `solshield_verify_domain` | Phishing & typosquatting Domain Guard |
| 7 | `solshield_trace_tx` | Universal **EVM + Solana + TRON** drain autopsy (EIP-7702 root-key vs old approval, Relay cross-chain fill trace, TRON `TRC-20` & `AccountPermissionUpdate` multisig hijack) |
| 8 | `solshield_check_eip7702` | 10-chain EIP-7702 (`0xef0100...`) delegation scanner (ETH, BSC, Base, Arb, OP, Polygon, Robinhood L2, HyperEVM, Elysium, Monad) |
| 9 | `solshield_verify_lean4_repo` | Audits public Solana Lean 4 repos for `sorry` placeholders & custom axioms |
| 10 | `solshield_check_shield_tier` | Read-only Solana RPC `$SHIELD` balance, holder tier (`FREE / SCOUT / GUARDIAN / SENTINEL`) & burn telemetry |
| 11 | `solshield_simulate_lean` | Anti-RPC-spoofing Solana Shadow VM simulator powered by `MidTermDev/lean-Solana-client` (`leansol v0.19.0`) + live 2,008 B Lean 4 sBPF Policy Guard (`.so`) |

## Quick Setup

### 1. Remote Streamable HTTP — Zero Install *(Recommended)*

Point any Streamable HTTP MCP client straight to:
```text
https://sol-shield.xyz/api/mcp
```

#### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "solshield": {
      "url": "https://sol-shield.xyz/api/mcp",
      "headers": {
        "x-solshield-holder-wallet": "OPTIONAL_SOLANA_PUBLIC_WALLET_FOR_UP_TO_20X_RATE_LIMIT"
      }
    }
  }
}
```

#### Claude Code
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp
```
With `$SHIELD` holder tier boost (3× SCOUT / 9× GUARDIAN / 20× SENTINEL — read-only, zero signing):
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp \
  --header "x-solshield-holder-wallet: <YOUR_SOLANA_PUBLIC_WALLET>"
```

### 2. Local Stdio Bridge (`Antigravity` / `Cursor` / `Codex` / `OpenClaw`)

No npm registry download required when running from the repo:
```json
{
  "mcpServers": {
    "solshield": {
      "command": "node",
      "args": ["./mcp-server/bin/solshield-mcp.mjs"],
      "env": {
        "SOLSHIELD_MCP_URL": "https://sol-shield.xyz/api/mcp",
        "SOLSHIELD_HOLDER_WALLET": "OPTIONAL_SOLANA_PUBLIC_WALLET"
      }
    }
  }
}
```

## `$SHIELD` Holder Rate-Limit Multipliers (Live Enforced)

Core safety checks are free for everyone (`FREE`: 1×). Pass a read-only Solana public wallet holding `$SHIELD` via `x-solshield-holder-wallet` (HTTP) or `SOLSHIELD_HOLDER_WALLET` (stdio) to unlock higher quotas automatically:

- **FREE (`Public Shield`, 0 `$SHIELD`):** `1×` rate limit · 5 custom Lean 4 Mainnet replays / 15m (all 7 presets free)
- **SCOUT (`100K+` `$SHIELD`):** `3×` rate limit · 15 custom replays / 15m
- **GUARDIAN (`500K+` `$SHIELD`):** `9×` rate limit · 45 custom replays / 15m
- **SENTINEL (`2M+` `$SHIELD`):** `20×` rate limit · 100 custom replays / 15m

Verify your tier at [https://sol-shield.xyz/shield](https://sol-shield.xyz/shield).

## Maintainer: Publishing `@usesolshield/mcp` to npmjs.org

```bash
cd mcp-server
npm login
npm publish --access public
```
Once published, stdio clients can also run `npx -y @usesolshield/mcp`.
