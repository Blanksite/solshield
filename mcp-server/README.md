# `@solshield/mcp`

Zero-dependency **Model Context Protocol (MCP)** server exposing SolShield's 10 non-custodial Web3 security tools directly to AI coding and trading agents (**Claude Code, Cursor, Codex, Antigravity, OpenClaw**).

## Exposed Tools (10)

| Tool | Purpose |
|---|---|
| `solshield_guard_trade` | Pre-sign ALLOW / WARN / BLOCK trade guard (Solana + 7 EVM chains + prompt-injection firewall) |
| `solshield_sanitize_prompt` | Zero-retention prompt-injection detector & sanitizer for scraped Web3 metadata |
| `solshield_check_token_security` | Live RPC mint/freeze authority, EIP-1967 proxy, Sourcify & swap-tax simulation |
| `solshield_audit_wallet_approvals` | Read-only SPL / Token-2022 delegate + ERC-20 / Permit2 / EIP-7702 Wallet Detox |
| `solshield_check_wallet_activity` | Live balance & recent on-chain moves across Solana + 7 EVM chains |
| `solshield_verify_domain` | Phishing & typosquatting Domain Guard |
| `solshield_trace_tx` | Universal EVM/Solana drain autopsy (EIP-7702 root-key vs old approval + Relay cross-chain trace) |
| `solshield_check_eip7702` | 10-chain EIP-7702 (`0xef0100...`) delegation scanner (ETH, BSC, Base, Arb, OP, Polygon, Robinhood L2, HyperEVM, Elysium, Monad) |
| `solshield_verify_lean4_repo` | Audits public Solana Lean 4 repos for `sorry` placeholders & custom axioms |
| `solshield_check_shield_tier` | Read-only `$SHIELD` balance & holder tier verification |

## Quick Setup

### 1. Remote Streamable HTTP (Zero Install)
Point any HTTP-capable MCP host straight to:
```
https://sol-shield.xyz/api/mcp
```

### 2. Local Stdio (`Claude Code` / `Cursor` / `Antigravity` / `Codex`)
```json
{
  "mcpServers": {
    "solshield": {
      "command": "node",
      "args": ["./mcp-server/bin/solshield-mcp.mjs"],
      "env": {
        "SOLSHIELD_MCP_URL": "https://sol-shield.xyz/api/mcp"
      }
    }
  }
}
```

Or once published to npm:
```json
{
  "mcpServers": {
    "solshield": {
      "command": "npx",
      "args": ["-y", "@solshield/mcp"]
    }
  }
}
```
