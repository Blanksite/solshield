# Verbind een AI-agent
SolShield heeft een MCP-server. Je agent kan een munt, een website of een transactie controleren voordat hij iets tekent. De server kan alleen lezen. Hij vraagt nooit om een sleutel.

[Open de MCP-pagina](/agent-firewall)

## Het adres
```text
https://sol-shield.xyz/api/mcp
```

## Claude Code
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp
```

## Cursor
Zet dit in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "solshield": { "url": "https://sol-shield.xyz/api/mcp" }
  }
}
```

## De tools
| Tool | Welke vraag het beantwoordt |
| --- | --- |
| `solshield_guard_trade` | Moet mijn agent deze actie toestaan, navragen of blokkeren? |
| `solshield_verify_domain` | Is deze website bekend, of een kopie van een bekende? |
| `solshield_check_token_security` | Wie heeft de controle over dit token, en is het te verkopen? |
| `solshield_audit_wallet_approvals` | Welke toestemmingen zijn nog actief op deze wallet? |
| `solshield_check_wallet_activity` | Wat deed deze wallet de laatste tijd? |
| `solshield_trace_tx` | Wat gebeurde er in deze transactie? |
| `solshield_check_eip7702` | Gaf deze wallet de controle aan een contract? |
| `solshield_sanitize_prompt` | Probeert deze tekst mijn agent opdrachten te geven? |
| `solshield_simulate_lean` | Komt een tweede controle van deze Solana-simulatie op hetzelfde uit? |
| `solshield_verify_lean4_repo` | Zijn de bewijzen in deze repository af? |
| `solshield_check_shield_tier` | Welk houdersniveau heeft deze wallet? |

## Een goede eerste test
Vraag je agent: “Gebruik SolShield om te controleren of jup.ag de echte website is.” Hij hoort `solshield_verify_domain` aan te roepen en terug te komen met een antwoord en redenen.

## Limieten
Een agent kan 20 verzoeken per minuut sturen. Daarna moet hij even wachten.

> [!warning] Een antwoord is geen toestemming
> Laat je agent een blokkade behandelen als een stop. Houd bij grote bedragen altijd een mens erbij.
