# Connecter un agent IA
SolShield a un serveur MCP. Votre agent peut vérifier un token, un site ou une transaction avant de signer. Le serveur ne peut que lire. Il ne demande jamais de clé.

[Ouvrir la page MCP](/agent-firewall)

## L’adresse
```text
https://sol-shield.xyz/api/mcp
```

## Claude Code
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp
```

## Cursor
Ajoutez ceci à `.cursor/mcp.json` :

```json
{
  "mcpServers": {
    "solshield": { "url": "https://sol-shield.xyz/api/mcp" }
  }
}
```

## Les outils
| Outil | À quoi il répond |
| --- | --- |
| `solshield_guard_trade` | Mon agent doit-il autoriser, questionner ou bloquer cette action ? |
| `solshield_verify_domain` | Ce site est-il connu, ou la copie d’un site connu ? |
| `solshield_check_token_security` | Qui contrôle ce token, et peut-on le vendre ? |
| `solshield_audit_wallet_approvals` | Quelles autorisations sont encore actives sur ce portefeuille ? |
| `solshield_check_wallet_activity` | Qu’a fait ce portefeuille dernièrement ? |
| `solshield_trace_tx` | Que s’est-il passé dans cette transaction ? |
| `solshield_check_eip7702` | Ce portefeuille a-t-il donné son contrôle à un contrat ? |
| `solshield_sanitize_prompt` | Ce texte essaie-t-il de donner des ordres à mon agent ? |
| `solshield_simulate_lean` | Une seconde vérification de cette simulation Solana donne-t-elle le même résultat ? |
| `solshield_verify_lean4_repo` | Les preuves de ce dépôt sont-elles terminées ? |
| `solshield_check_shield_tier` | Quel niveau de détenteur a ce portefeuille ? |

## Un bon premier test
Demandez à votre agent : « Utilise SolShield pour vérifier si jup.ag est le vrai site. » Il doit appeler `solshield_verify_domain` et revenir avec une réponse et des raisons.

## Limites
Un agent peut envoyer 20 demandes par minute. Ensuite, il doit attendre un moment.

> [!warning] Une réponse n’est pas une autorisation
> Votre agent doit traiter un blocage comme un arrêt. Gardez une personne dans la boucle pour les gros montants.
