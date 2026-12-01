# SolShield Browser Guard — Chrome Web Store Submission Kit (v0.4.0)

## 1. Upload Package
- **CWS-Compliant ZIP (Upload THIS file to Chrome Web Store Developer Dashboard):**
  `extension/store-assets/solshield-browser-guard-cws-v0.4.0.zip`
  - Built automatically by `node extension/scripts/build.mjs`
  - Developer `"key"` removed (required by Chrome Web Store)
  - `http://localhost/*` and `http://127.0.0.1/*` host permissions stripped
  - `externally_connectable` restricted strictly to `https://*/*`
  - Zero sourcemaps, zero remote code, 100% MV3 self-contained bundles

## 2. Store Listing Copy

- **Extension Name (max 75 chars):**
  `SolShield Browser Guard — Solana & EVM Pre-Sign Firewall`
- **Short Summary (max 132 chars):**
  `Pre-sign transaction firewall & phishing domain guard for Solana & EVM wallets. Blocks drainers before you sign.` *(112 chars)*
- **Category:** `Privacy & Security` (or `Workflow & Planning` / `Developer Tools`)
- **Language:** `English (United States)`
- **Homepage URL:** `https://sol-shield.xyz`
- **Support URL:** `https://github.com/Blanksite/solshield/issues`
- **Privacy Policy URL:** `https://sol-shield.xyz/privacy`

### Detailed Description (Copy-Paste Ready)
```text
SolShield Browser Guard is an open-source, non-custodial pre-sign transaction firewall and phishing domain guard for Solana and EVM wallets (Phantom, Solflare, Backpack, Wallet Standard, and injected EIP-1193 wallets).

Before any dApp signing prompt reaches your wallet, SolShield intercepts and simulates the payload so you never blind-sign a wallet drainer.

KEY PROTECTIONS
• Pre-Sign Drainer Blocking: Decodes raw Solana Legacy & Versioned V0 transactions and EVM calldata before signing — flagging SPL Token SetAuthority (AccountOwner / CloseAccount hijacks), unlimited ERC-20 / SPL ApproveChecked allowances, and Token-2022 TransferHook / PermanentDelegate traps.
• Real Balance Impact Simulation: Displays simulated token balance deltas and token mint risk scores (mint authority, freeze authority, concentration signals) inside a closed Shadow-DOM review overlay.
• Fail-Safe Typed Confirmation Gate: Critical threats automatically require typing ALLOW before unlocking the continue button, with Escape-to-reject focused by default.
• Phishing & Typosquat Domain Guard: Checks active tabs against verified Solana DeFi registries to catch lookalike phishing domains before you connect or sign.
• Anti-Bookmarklet, ClickFix & Address-Poisoning Shield (v0.4.0): Blocks malicious javascript: "Drag to Bookmarks" session hijackers (targeting Privy/FOMO/Axiom/GMGN embedded wallets), ClickFix terminal infostealer pastes, silent clipboard hijacks, and vanity head/tail address poisoning alerts — with zero extra browser permissions.
• Formally Modeled Firewall Logic: Core verdict invariants (non-bypassable SetAuthority blocking, strict-mode fail-closed timeouts, monotonicity) are machine-checked in Lean 4 with zero sorry and zero custom axioms (sol-shield.xyz/proofs).
• Zero-Data-Retention AI Explanations: Optional Venice AI summaries run with zero data retention — your private keys and seed phrases are NEVER accessed, stored, or transmitted.

OPEN SOURCE & PRIVACY-FIRST
• 100% open source: https://github.com/Blanksite/solshield
• Non-custodial: SolShield never touches private keys, seed phrases, or wallet vaults.
• Local verdict history stays strictly inside your browser's chrome.storage.local (max 20 entries, 1-click clear).
```

## 3. Single Purpose Statement (Chrome Web Store Privacy Tab)
> Protect users from cryptocurrency wallet drainers and phishing dApps by inspecting Web3 wallet signing requests and active tab domains before transactions reach the user's Solana or EVM wallet.

## 4. Permission Justifications (Chrome Web Store Privacy Tab)

| Permission / Field | Exact Justification for Chrome Web Store Reviewer |
|---|---|
| `storage` | Persists user preferences (enable/pause toggle, strict fail-closed mode, custom trusted/blocked domain lists, network selection) and the last 20 local review verdicts strictly inside `chrome.storage.local`. |
| `activeTab` | Reads the hostname of the currently active tab solely when the user opens the toolbar popup so Domain Guard can show whether the current dApp is verified, unknown, or a typosquat lookalike. |
| `host_permissions` (`https://sol-shield.xyz/*`, `https://api.mainnet-beta.solana.com/*`, `https://api.devnet.solana.com/*`) | Allows the background service worker to submit unsigned serialized transaction payloads for Solana RPC simulation and zero-retention risk analysis without CORS failures. |
| `content_scripts` (`<all_urls>`, `MAIN` + `ISOLATED`, `document_start`) | Web3 dApps run across arbitrary user-visited domains and inject wallet requests immediately on page load. `inject.js` (`MAIN`) wraps supported Solana/EVM wallet provider methods prior to signing; `content.js` (`ISOLATED`) relays unsigned request metadata to the extension's background service worker. No non-Web3 page content, passwords, or form inputs are ever read or transmitted. |
| `externally_connectable` (`https://*/*`) | Used strictly for a single-use cryptographic approval receipt (`SOLSHIELD_VERIFY_APPROVAL`) bound to the tab's `documentId` and 64-hex SHA-256 request fingerprint so a malicious page script cannot forge a SolShield approval. No settings, history, or privileged actions are exposed externally. |
| **Remote Code?** | **No.** All JavaScript bundles (`background.js`, `content.js`, `inject.js`, `popup.js`, `options.js`, `review.js`) are compiled and packaged locally inside the extension ZIP via `esbuild`. Zero `eval`, zero remote `<script>` loading. |

## 5. Data Usage Disclosures (Chrome Web Store Privacy Tab)
- **Does the extension collect/transmit private keys, passwords, browsing history, or personal identity?** **No.**
- **What is sent to `https://sol-shield.xyz`?** Only the active dApp hostname (for Domain Guard lookup) and unsigned serialized Web3 transaction/signing payloads when the user triggers a wallet signing request — processed transiently for simulation and risk scoring (zero-data-retention).
- **Sold to third parties / used for ads / creditworthiness?** **No** (certify all 3 checkboxes).

## 6. Store Graphic Assets Included in `extension/store-assets/`
- `screenshot-1-drainer-block-1280x800.png` (`1280×800`) — Pre-Sign BLOCK overlay catching `SetAuthority` drainer + typed `ALLOW` gate
- `screenshot-2-safe-swap-1280x800.png` (`1280×800`) — Pre-Sign SAFE overlay with simulated balance diffs & Venice AI summary
- `screenshot-3-domain-guard-1280x800.png` (`1280×800`) — Toolbar Popup + Typosquat Domain Guard alert
- `screenshot-4-lean4-proofs-1280x800.png` (`1280×800`) — Mathematically Proved Firewall (Lean 4) + BuildCheck V2
- `promo-tile-440x280.png` (`440×280`) — Small Promo Tile
- `marquee-1400x560.png` (`1400×560`) — Marquee Promo Tile
- Store Icon (`128×128`): `extension/public/icons/icon128.png`
