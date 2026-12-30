# Run it yourself
SolShield is open source under the MIT license. Everything on this site comes from one repository.

[Open the repository on GitHub](https://github.com/Blanksite/solshield)

## Start it on your computer
You need Node.js 22.13 or newer.

```bash
git clone https://github.com/Blanksite/solshield.git
cd solshield
npm ci
cp .env.example .env.local
npm run dev
```

Then open `http://localhost:3000`. Most checks work without a key. Add your own `VENICE_API_KEY` to `.env.local` for the AI explanations.

> [!warning] Keep your keys out of the code
> Never commit `.env.local`, and never put a wallet’s private key in it.

## Useful commands
| Command | What it does |
| --- | --- |
| `npm test` | Runs all tests |
| `npm run build` | Builds the site |
| `npm run ext:build` | Builds Browser Guard |

## Where to look
| Folder | What’s inside |
| --- | --- |
| `src/app` | Pages and API routes |
| `src/lib` | The rules behind every check |
| `extension` | Browser Guard |
| `mcp-server` | The MCP server |
| `src/content/docs` | These docs |

## Help us
Found a mistake? [Open an issue](https://github.com/Blanksite/solshield/issues) with the address or link you checked and what you expected. If you found a security problem, message [@usesolshield](https://x.com/usesolshield) first, so we can fix it before others read about it.
