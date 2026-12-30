# Connect an AI agent
SolShield has an MCP server. Your agent can check a coin, a website or a transaction before it signs anything. It can only read. It never asks for a key.

[Open the MCP page](/agent-firewall)

## The address
```text
https://sol-shield.xyz/api/mcp
```

## Claude Code
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp
```

## Cursor
Add this to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "solshield": { "url": "https://sol-shield.xyz/api/mcp" }
  }
}
```

## The tools
| Tool | What it answers |
| --- | --- |
| `solshield_guard_trade` | Should my agent allow, question or block this action? |
| `solshield_verify_domain` | Is this website known, or a copy of a known one? |
| `solshield_check_token_security` | Who controls this token, and can it be sold? |
| `solshield_audit_wallet_approvals` | Which permissions are still active on this wallet? |
| `solshield_check_wallet_activity` | What did this wallet do lately? |
| `solshield_trace_tx` | What happened in this transaction? |
| `solshield_check_eip7702` | Did this wallet hand its control to a contract? |
| `solshield_sanitize_prompt` | Does this text try to give my agent orders? |
| `solshield_simulate_lean` | Does a second check of this Solana simulation agree? |
| `solshield_verify_lean4_repo` | Are the proofs in this repository finished? |
| `solshield_check_shield_tier` | Which $SHIELD tier does this wallet have? |

## A good first test
Ask your agent: “Use SolShield to check if jup.ag is the real website.” It should call `solshield_verify_domain` and come back with an answer and reasons.

## Limits
Without a wallet you get 20 requests a minute. You can pass a public Solana wallet that holds $SHIELD in the `x-solshield-holder-wallet` header for more. See [$SHIELD](/docs/shield).

> [!warning] An answer isn’t a permission
> Let your agent treat a block as a stop. Keep a person in the loop for anything large.
