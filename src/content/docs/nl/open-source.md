# Zelf draaien
SolShield is open source onder de MIT-licentie. Alles op deze site komt uit één repository.

[Open de repository op GitHub](https://github.com/Blanksite/solshield)

## Start het op je computer
Je hebt Node.js 22.13 of nieuwer nodig.

```bash
git clone https://github.com/Blanksite/solshield.git
cd solshield
npm ci
cp .env.example .env.local
npm run dev
```

Open daarna `http://localhost:3000`. De meeste controles werken zonder sleutel. Zet je eigen `VENICE_API_KEY` in `.env.local` voor de uitleg van de AI.

> [!warning] Houd je sleutels uit de code
> Commit `.env.local` nooit, en zet er nooit de privésleutel van een wallet in.

## Handige opdrachten
| Opdracht | Wat het doet |
| --- | --- |
| `npm test` | Draait alle tests |
| `npm run build` | Bouwt de site |
| `npm run ext:build` | Bouwt Browser Guard |

## Waar je moet kijken
| Map | Wat erin zit |
| --- | --- |
| `src/app` | Pagina’s en API-routes |
| `src/lib` | De regels achter elke controle |
| `extension` | Browser Guard |
| `mcp-server` | De MCP-server |
| `src/content/docs` | Deze uitleg |

## Help ons
Een fout gevonden? [Maak een issue](https://github.com/Blanksite/solshield/issues) met het adres of de link die je controleerde en wat je verwachtte. Vond je een beveiligingslek, stuur dan eerst een bericht naar [@usesolshield](https://x.com/usesolshield), zodat we het kunnen oplossen voordat anderen erover lezen.
