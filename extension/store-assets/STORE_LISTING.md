# SolShield Browser Guard — Chrome Web Store Submission Kit (v1.0.2)

## 1. Upload Package
- **CWS-Compliant ZIP (Upload THIS file to Chrome Web Store Developer Dashboard):**
  `extension/store-assets/solshield-browser-guard-cws-v1.0.2.zip`
  - Built automatically by `node extension/scripts/build.mjs`
  - Developer `"key"` removed (required by Chrome Web Store)
  - `http://localhost/*` and `http://127.0.0.1/*` host permissions stripped
  - Zero `externally_connectable` wildcards (removed completely — replaced by per-document HMAC-SHA256 approval receipts initialized at `document_start`, compatible with any Google-assigned Chrome Web Store Extension ID)
  - `content_scripts` narrowed to `http://*/*` and `https://*/*` (no `file://` or `ftp://`)
  - Zero sourcemaps, zero remote code, 100% MV3 self-contained bundles

## 2. Store Listing Copy

- **Extension Name (max 75 chars):**
  `SolShield Browser Guard — Solana & EVM Pre-Sign Firewall`
- **Short Summary (max 132 chars):**
  `Pre-sign transaction firewall, anti-bookmarklet shield & phishing guard for Solana & EVM wallets. Blocks drainers before you sign.` *(130 chars)*
- **Category:** `Privacy & Security`
- **Language:** `English (United States)`
- **Homepage URL:** `https://sol-shield.xyz`
- **Support URL:** `https://github.com/Blanksite/solshield/issues`
- **Privacy Policy URL:** `https://sol-shield.xyz/privacy`

### Detailed Description (Copy-Paste Ready)
```text
SolShield Browser Guard is an open-source, non-custodial pre-sign transaction firewall, anti-bookmarklet & address-poisoning shield, and phishing domain guard for Solana and EVM wallets (Phantom, Solflare, Backpack, Wallet Standard, and injected EIP-1193 wallets).

Review supported requests in a separate extension window. See the site, recipient or spender, and available balance changes before deciding whether to continue to your wallet.

Turn on Claim Only for a tab when a site only needs your address. On supported EVM wallets, only a simple account request can pass through to normal checks. Signatures, transfers, approvals and unverified calls are stopped, including legitimate claims requiring a transaction. The setting follows the tab until you close it or switch it off. Solana requests still use the standard review.

KEY PROTECTIONS
• Pre-Sign Drainer Blocking: Decodes raw Solana Legacy, Versioned V0, and Agave v4.5.0 (txv1) transactions plus EVM calldata (including EIP-7702 & Permit2) before signing — flagging SPL Token SetAuthority (AccountOwner / CloseAccount hijacks), unlimited ERC-20 / SPL ApproveChecked allowances, Token-2022 BurnChecked / CloseAccount, and Token-2022 TransferHook / PermanentDelegate traps.
• Real Balance Impact Simulation: Displays simulated token balance deltas and token mint risk scores (mint authority, freeze authority, concentration signals) inside a tamper-resistant extension review popup.
• Fail-Safe Typed Confirmation Gate: Critical threats automatically require typing ALLOW before unlocking the continue button, with Reject (Escape) focused by default.
• Phishing & Typosquat Domain Guard: Checks active tabs against verified Solana DeFi registries to catch lookalike phishing domains before you connect or sign.
• Anti-Bookmarklet, ClickFix & Address-Poisoning Shield: Detects malicious javascript: "Drag to Bookmarks" session hijackers (targeting embedded wallets), ClickFix terminal infostealer pastes, silent clipboard hijackers, and vanity head/tail address poisoning — 100% locally in-memory with zero extra permissions and zero clipboard data ever transmitted.
• Formally Verified Firewall Logic: Core verdict invariants (non-bypassable SetAuthority blocking, strict-mode fail-closed timeouts, monotonicity) are machine-checked in Lean 4 with zero sorry and zero custom axioms (sol-shield.xyz/proofs).
• Zero-Data-Retention AI Explanations: Optional Venice AI summaries run with zero data retention — your private keys and seed phrases are NEVER accessed, stored, or transmitted.

OPEN SOURCE & PRIVACY-FIRST
• 100% open source (MIT): https://github.com/Blanksite/solshield
• Non-custodial: SolShield never touches private keys, seed phrases, or wallet vaults.
• Local verdict history stays strictly inside your browser's chrome.storage.local (max 20 entries, 1-click clear).
```

## 3. Single Purpose Statement (Chrome Web Store Privacy Tab)
> Protect users from cryptocurrency wallet drainers, phishing dApps, malicious bookmarklets, and address-poisoning attacks by inspecting Web3 wallet signing requests, active tab hostnames, and local paste/bookmarklet threats before transactions reach the user's Solana or EVM wallet.

## 4. Permission Justifications (Chrome Web Store Privacy Tab)

| Permission / Field | Exact Justification for Chrome Web Store Reviewer |
|---|---|
| `storage` | Persists user preferences (enable/pause toggle, strict fail-closed mode, custom trusted/blocked domain lists, network selection, optional BYOK Venice key) and the last 20 local review verdicts strictly inside `chrome.storage.local`. |
| `activeTab` | Reads the hostname of the currently active tab solely when the user opens the toolbar popup so Domain Guard can display whether the current dApp is verified, unknown, or a typosquat lookalike. |
| `host_permissions` (`https://sol-shield.xyz/*`, `https://api.mainnet-beta.solana.com/*`, `https://api.devnet.solana.com/*`) | Allows the MV3 background service worker to submit unsigned serialized transaction payloads for Solana RPC simulation and zero-retention risk analysis without CORS failures. |
| `content_scripts` (`http://*/*`, `https://*/*`, `MAIN` + `ISOLATED`, `document_start`) | Web3 dApps and phishing sites run across arbitrary user-visited domains and invoke wallet providers immediately on load. `inject.js` (`MAIN`) wraps supported Solana/EVM wallet provider methods prior to signing; `content.js` (`ISOLATED`) relays unsigned signing requests to the background service worker and runs local in-memory checks against malicious `javascript:` bookmarklets, ClickFix shell pastes, and lookalike address poisoning. No clipboard text, passwords, browsing history, or non-Web3 form inputs are ever stored or transmitted. |
| **Remote Code?** | **No.** All JavaScript bundles (`background.js`, `content.js`, `inject.js`, `popup.js`, `options.js`, `review.js`) are compiled and packaged locally inside the extension ZIP via `esbuild`. Zero `eval`, zero remote `<script>` loading. |

## 5. Data Usage Disclosures (Chrome Web Store Privacy Tab)
- **What user data do you plan to collect from users?**
  - Check **Website content** *only* if CWS prompts for unsigned Web3 transaction payload / requesting dApp hostname inspection, OR explain clearly in the privacy disclosures that ONLY the requesting dApp hostname and unsigned serialized Web3 signing payload are sent transiently to `https://sol-shield.xyz` when a signing prompt occurs (zero retention).
  - **Do NOT collect:** Personal identifiable information, health, financial account numbers/passwords, authentication credentials/seed phrases, personal communications, location, browsing history, or clipboard contents (clipboard/address-poisoning checks run 100% locally in RAM and never leave the device).
- **Certifications (Check all 3 boxes):**
  - [x] I do not sell or transfer user data to third parties, outside of the approved use cases
  - [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

## 6. Store Graphic Assets Included in `extension/store-assets/` (All 24-bit RGB PNG, No Alpha)
1. `screenshot-1-drainer-block-1280x800.png` (`1280×800`) — Pre-Sign BLOCK overlay catching `SetAuthority` drainer + typed `ALLOW` gate
2. `screenshot-2-safe-swap-1280x800.png` (`1280×800`) — Pre-Sign SAFE overlay with simulated balance diffs & Venice AI summary
3. `screenshot-3-domain-guard-1280x800.png` (`1280×800`) — Toolbar Popup (`v0.5.0`) + Domain Guard & local audit log
4. `screenshot-4-lean4-proofs-1280x800.png` (`1280×800`) — Mathematically Proved Firewall (26 Lean 4 Theorems · 48/48 4-VM Parity)
5. `screenshot-5-bookmarklet-poisoning-1280x800.png` (`1280×800`) — Local Anti-Bookmarklet, ClickFix & Address-Poisoning Shield
6. `promo-tile-440x280.png` (`440×280`) — Small Promo Tile
7. `marquee-1400x560.png` (`1400×560`) — Marquee Promo Tile
8. Store Icon (`128×128`): `extension/public/icons/icon128.png`
