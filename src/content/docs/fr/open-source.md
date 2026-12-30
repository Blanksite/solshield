# L’utiliser chez vous
SolShield est open source sous licence MIT. Tout ce site vient d’un seul dépôt.

[Ouvrir le dépôt sur GitHub](https://github.com/Blanksite/solshield)

## Le lancer sur votre ordinateur
Il vous faut Node.js 22.13 ou plus récent.

```bash
git clone https://github.com/Blanksite/solshield.git
cd solshield
npm ci
cp .env.example .env.local
npm run dev
```

Ouvrez ensuite `http://localhost:3000`. La plupart des vérifications fonctionnent sans clé. Ajoutez votre propre `VENICE_API_KEY` dans `.env.local` pour les explications de l’IA.

> [!warning] Gardez vos clés hors du code
> Ne committez jamais `.env.local`, et n’y mettez jamais la clé privée d’un portefeuille.

## Commandes utiles
| Commande | Ce qu’elle fait |
| --- | --- |
| `npm test` | Lance tous les tests |
| `npm run build` | Construit le site |
| `npm run ext:build` | Construit Browser Guard |

## Où regarder
| Dossier | Ce qu’il contient |
| --- | --- |
| `src/app` | Les pages et les routes d’API |
| `src/lib` | Les règles derrière chaque vérification |
| `extension` | Browser Guard |
| `mcp-server` | Le serveur MCP |
| `src/content/docs` | Ce guide |

## Aidez-nous
Vous avez trouvé une erreur ? [Ouvrez une issue](https://github.com/Blanksite/solshield/issues) avec l’adresse ou le lien vérifié et ce que vous attendiez. Si vous avez trouvé une faille de sécurité, écrivez d’abord à [@usesolshield](https://x.com/usesolshield), pour que nous puissions la corriger avant que d’autres la lisent.
