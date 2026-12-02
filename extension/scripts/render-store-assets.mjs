import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const extensionDir = path.resolve(__dirname, "..");
const outDir = path.join(extensionDir, "store-assets");
const tmpDir = path.join(os.tmpdir(), "solshield-cws-assets");
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

const iconB64 = fs
  .readFileSync(path.join(extensionDir, "public", "icons", "icon128.png"))
  .toString("base64");
const iconUri = `data:image/png;base64,${iconB64}`;
const { version: manifestVersion } = JSON.parse(
  fs.readFileSync(path.join(extensionDir, "public", "manifest.json"), "utf8")
);

function findPlaywrightChromium() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const pwRoot = path.join(localAppData, "ms-playwright");
  if (!fs.existsSync(pwRoot)) return null;
  for (const dir of fs.readdirSync(pwRoot).sort().reverse()) {
    if (!dir.startsWith("chromium-")) continue;
    const cand = path.join(pwRoot, dir, "chrome-win64", "chrome.exe");
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

const chrome = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  findPlaywrightChromium(),
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && fs.existsSync(p));

if (!chrome) {
  throw new Error("Chrome/Chromium executable not found to render store assets.");
}

function baseCss(w, h) {
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${w}px; height: ${h}px; overflow: hidden;
      background: #06080F; color: #F8FAFC;
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .mono { font-family: "JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace; }
    .bg {
      position: relative; width: ${w}px; height: ${h}px;
      background:
        radial-gradient(620px 420px at 14% 14%, rgba(41, 52, 255, 0.24), transparent 64%),
        radial-gradient(560px 420px at 86% 84%, rgba(16, 185, 129, 0.16), transparent 64%),
        linear-gradient(180deg, #070A13 0%, #05070C 100%);
    }
    .grid-bg {
      position: absolute; inset: 0;
      background-image:
        linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
      background-size: 40px 40px;
      pointer-events: none;
    }
    .z1 { position: relative; z-index: 2; }
  `;
}

function screenshotShell(title, accent, subtitle, rightMockupHtml, badgeText, badgeColor) {
  return `<!doctype html><html><head><meta charset="utf-8" /><style>
    ${baseCss(1280, 800)}
    .wrap {
      display: grid; grid-template-columns: 1.02fr 0.98fr; gap: 44px;
      align-items: center; height: 100%; padding: 54px 60px;
    }
    .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
    .brand img { width: 42px; height: 42px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.2); }
    .brand-txt { font-size: 16px; font-weight: 800; letter-spacing: 0.05em; }
    .brand-sub { font-size: 11px; color: #94A3B8; letter-spacing: 0.12em; text-transform: uppercase; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 800;
      letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 18px;
      background: ${badgeColor}22; border: 1px solid ${badgeColor}88; color: ${badgeColor};
    }
    h1 { font-size: 48px; line-height: 1.06; font-weight: 850; letter-spacing: -0.03em; margin-bottom: 16px; }
    .accent { color: ${accent}; }
    .sub { font-size: 17.5px; line-height: 1.55; color: #CBD5E1; margin-bottom: 26px; }
    .bullets { list-style: none; display: flex; flex-direction: column; gap: 11px; font-size: 14.5px; color: #E2E8F0; }
    .bullets li { display: flex; align-items: center; gap: 10px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: ${accent}; flex-shrink: 0; }
    .foot { position: absolute; bottom: 26px; left: 60px; font-size: 12.5px; color: #64748B; }
    .modal {
      background: #0B101B; border: 1px solid ${badgeColor}77; border-radius: 18px;
      padding: 20px 22px; box-shadow: 0 28px 70px rgba(0,0,0,0.75);
    }
    .m-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; font-size: 13px; font-weight: 700; }
    .m-brand { display: flex; align-items: center; gap: 8px; }
    .m-brand img { width: 22px; height: 22px; border-radius: 5px; }
    .m-tag { font-size: 11px; padding: 3px 9px; border-radius: 999px; background: #141C2E; border: 1px solid #26314A; color: #94A3B8; }
    .m-verdict { background: ${badgeColor}1E; border: 1px solid ${badgeColor}; border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; }
    .m-vtop { display: flex; justify-content: space-between; font-weight: 800; font-size: 13px; color: ${badgeColor}; margin-bottom: 5px; }
    .m-vhead { font-size: 13.5px; font-weight: 600; color: #F8FAFC; }
    .m-sec { background: #101727; border: 1px solid #1E293B; border-radius: 10px; padding: 11px 13px; margin-bottom: 10px; }
    .m-stitle { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748B; font-weight: 700; margin-bottom: 6px; }
    .m-row { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; border-bottom: 1px dashed rgba(148,163,184,0.16); }
    .m-row:last-child { border-bottom: none; }
    .m-ul { padding-left: 16px; font-size: 12.5px; color: #CBD5E1; line-height: 1.5; }
    .m-gate { background: rgba(239,68,68,0.11); border: 1px solid rgba(239,68,68,0.55); border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; font-size: 12px; color: #FECACA; }
    .m-input { margin-top: 7px; background: #070B14; border: 1px solid #EF4444; border-radius: 7px; padding: 7px 10px; color: #94A3B8; font-size: 12px; }
    .m-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .m-btn { text-align: center; padding: 11px; border-radius: 10px; font-size: 13px; font-weight: 700; }
    .m-btn-rej { background: #2934FF; color: #FFF; }
    .m-btn-dis { background: #172033; color: #64748B; border: 1px solid #334155; }
    .m-btn-ok { background: #10B981; color: #04130D; }
  </style></head><body><div class="bg"><div class="grid-bg"></div><div class="wrap z1">
    <div>
      <div class="brand">
        <img src="${iconUri}" alt="SolShield" />
        <div><div class="brand-txt">SOLSHIELD BROWSER GUARD</div><div class="brand-sub mono">MV3 PRE-SIGN FIREWALL · v${manifestVersion}</div></div>
      </div>
      <div class="pill mono">${badgeText}</div>
      <h1>${title}</h1>
      <p class="sub">${subtitle}</p>
      <ul class="bullets">
        <li><span class="dot"></span><span>Non-custodial — never touches seed phrases or private keys</span></li>
        <li><span class="dot"></span><span>Supports Phantom, Solflare, Backpack, Wallet Standard &amp; EVM</span></li>
        <li><span class="dot"></span><span>Zero-data-retention Venice AI risk explanations</span></li>
      </ul>
    </div>
    <div>${rightMockupHtml}</div>
  </div><div class="foot mono z1">sol-shield.xyz · github.com/Blanksite/solshield · Open-Source Solana &amp; EVM Security</div></div></body></html>`;
}

const assets = [
  {
    name: "screenshot-1-drainer-block-1280x800.png",
    w: 1280,
    h: 800,
    html: screenshotShell(
      `Stop <span class="accent">Wallet Drainers</span><br/>Before You Sign.`,
      "#F87171",
      "SolShield intercepts SPL SetAuthority owner hijacks, unlimited approvals, and Token-2022 transfer hooks before the signing prompt ever reaches your wallet.",
      `<div class="modal">
        <div class="m-head"><div class="m-brand"><img src="${iconUri}"/><span>SOLSHIELD BROWSER GUARD</span></div><span class="m-tag mono">Phantom · signTransaction</span></div>
        <div class="m-verdict"><div class="m-vtop mono"><span>BLOCK</span><span>Risk 98/99</span></div><div class="m-vhead">CRITICAL: SPL Token SetAuthority AccountOwner Hijack Detected</div></div>
        <div class="m-sec"><div class="m-stitle mono">Domain Guard</div><div class="m-row"><span class="mono">jup-claim-rewards.xyz</span><span class="mono" style="color:#F87171;font-weight:700;">TYPOSQUAT_CRITICAL</span></div></div>
        <div class="m-sec"><div class="m-stitle mono">Security Findings</div><ul class="m-ul">
          <li>SPL Token Instruction Tag 6 (SetAuthority) reassigns your USDC token account owner to an external attacker address.</li>
          <li>Domain closely impersonates verified brand jup.ag (Levenshtein match).</li>
        </ul></div>
        <div class="m-gate">Transaction blocked due to CRITICAL risk. Type <strong>ALLOW</strong> to unlock continue:<div class="m-input mono">Type ALLOW</div></div>
        <div class="m-btns"><div class="m-btn m-btn-rej">Reject Transaction (Esc)</div><div class="m-btn m-btn-dis">Proceed Anyway</div></div>
      </div>`,
      "DRAINER BLOCKED · RISK 98/99",
      "#EF4444"
    ),
  },
  {
    name: "screenshot-2-safe-swap-1280x800.png",
    w: 1280,
    h: 800,
    html: screenshotShell(
      `Simulate Every <span class="accent">Swap</span><br/>With Clear Diffs.`,
      "#34D399",
      "Preview exact simulated token outflows, inflows, mint authority status, and plain-English Venice AI summaries before approving legitimate DeFi swaps.",
      `<div class="modal">
        <div class="m-head"><div class="m-brand"><img src="${iconUri}"/><span>SOLSHIELD BROWSER GUARD</span></div><span class="m-tag mono">Phantom · signAndSendTransaction</span></div>
        <div class="m-verdict"><div class="m-vtop mono"><span>SAFE</span><span>Risk 6/99</span></div><div class="m-vhead">Verified Jupiter V6 Swap — No Dangerous Authority Changes</div></div>
        <div class="m-sec"><div class="m-stitle mono">Domain Guard</div><div class="m-row"><span class="mono">jup.ag</span><span class="mono" style="color:#34D399;font-weight:700;">VERIFIED · Jupiter</span></div></div>
        <div class="m-sec"><div class="m-stitle mono">Simulated Balance Impact (1 tx)</div>
          <div class="m-row"><span>SOL</span><span class="mono" style="color:#F87171;font-weight:700;">-1.0000</span></div>
          <div class="m-row"><span>USDC</span><span class="mono" style="color:#34D399;font-weight:700;">+182.4500</span></div>
        </div>
        <div class="m-sec" style="border-color:rgba(41,52,255,0.45);"><div class="m-stitle mono">Venice AI Zero-Retention Summary</div><div style="font-size:12.5px;color:#CBD5E1;line-height:1.45;">Standard routed swap on verified Jupiter Aggregator V6. Mint and freeze authorities checked cleanly; no persistent delegate approvals.</div></div>
        <div class="m-btns"><div class="m-btn m-btn-rej">Reject Transaction (Esc)</div><div class="m-btn m-btn-ok">Continue to wallet</div></div>
      </div>`,
      "VERIFIED SAFE · ZERO RETENTION",
      "#10B981"
    ),
  },
  {
    name: "screenshot-3-domain-guard-1280x800.png",
    w: 1280,
    h: 800,
    html: screenshotShell(
      `Instant <span class="accent">Domain Guard</span><br/>&amp; Local Audit Log.`,
      "#60A5FA",
      "Check active tab verification status, wrapped Solana & EVM wallet coverage, strict fail-closed mode, and your local history directly from the Chrome toolbar.",
      `<div class="modal" style="max-width:410px;margin:0 auto;">
        <div class="m-head"><div class="m-brand"><img src="${iconUri}"/><span>SOLSHIELD GUARD <span style="color:#93C5FD;font-size:11px;">v${manifestVersion}</span></span></div><span class="m-tag mono" style="color:#6EE7B7;border-color:#10B981;">ACTIVE</span></div>
        <div class="m-sec"><div class="m-stitle mono">Active Tab Domain Guard · MAINNET</div><div class="m-row"><span class="mono" style="font-weight:700;">raydium.io</span><span class="mono" style="color:#6EE7B7;font-weight:700;">VERIFIED</span></div></div>
        <div class="m-sec"><div class="m-stitle mono">Wallet Review Coverage</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
            <span class="m-tag mono">Legacy: Phantom</span><span class="m-tag mono">Standard: Solflare</span><span class="m-tag mono">EVM: MetaMask</span>
          </div>
        </div>
        <div class="m-sec"><div class="m-stitle mono">Recent Local Verdicts (chrome.storage.local)</div>
          <div class="m-row"><span class="mono">jup-claim-rewards.xyz</span><span class="mono" style="color:#FCA5A5;">BLOCK (98)</span></div>
          <div class="m-row"><span class="mono">jup.ag</span><span class="mono" style="color:#6EE7B7;">SAFE (6)</span></div>
          <div class="m-row"><span class="mono">pump.fun</span><span class="mono" style="color:#FCD34D;">WARNING (44)</span></div>
        </div>
        <div class="m-btns"><div class="m-btn m-btn-rej">Settings &amp; API</div><div class="m-btn m-btn-dis" style="color:#E2E8F0;">BuildCheck V2</div></div>
      </div>`,
      "TOOLBAR POPUP · LOCAL PRIVACY",
      "#3B82F6"
    ),
  },
  {
    name: "screenshot-4-lean4-proofs-1280x800.png",
    w: 1280,
    h: 800,
    html: screenshotShell(
      `Firewall Logic <span class="accent">Proved</span><br/>in Lean 4.`,
      "#34D399",
      "SolShield's core pre-sign firewall rules are machine-checked in Lean 4 (0 sorry, 0 custom axioms) and paired with our 2,008-byte native Solana sBPF v3 Policy Guard.",
      `<div class="modal">
        <div class="m-head"><div class="m-brand"><img src="${iconUri}"/><span>FORMAL VERIFICATION RECEIPT</span></div><span class="m-tag mono" style="color:#6EE7B7;border-color:#10B981;">0 SORRY · 0 AXIOMS</span></div>
        <div class="m-sec mono" style="font-size:12px;line-height:1.65;color:#CBD5E1;">
          <div style="color:#6EE7B7;font-weight:700;">✓ set_authority_hijack_non_bypassable_by_padding</div>
          <div style="color:#6EE7B7;font-weight:700;">✓ strict_mode_timeout_fail_closed</div>
          <div style="color:#6EE7B7;font-weight:700;">✓ typosquat_domain_always_blocks</div>
          <div style="color:#6EE7B7;font-weight:700;">✓ firewall_monotonic_under_extra_flags</div>
        </div>
        <div class="m-sec mono" style="font-size:12px;">
          <div class="m-stitle">Native sBPF v3 Policy Guard (aeyakovenko/lean-svm)</div>
          <div class="m-row"><span>Binary Size</span><span style="color:#93C5FD;font-weight:700;">2,008 bytes (0B stack/heap)</span></div>
          <div class="m-row"><span>4-VM Parity</span><span style="color:#34D399;font-weight:700;">48/48 PASS · 0 ΔCU</span></div>
          <div class="m-row"><span>lean-svm-jit OnTheFly</span><span style="color:#93C5FD;font-weight:700;">1.79 µs/tx (38.81× LiteSVM)</span></div>
        </div>
        <div style="text-align:center;font-size:12px;color:#93C5FD;" class="mono">Inspect live proofs &amp; leansol Shadow VM at sol-shield.xyz/proofs</div>
      </div>`,
      "26 LEAN 4 THEOREMS · 48/48 4-VM PARITY",
      "#10B981"
    ),
  },
  {
    name: "screenshot-5-bookmarklet-poisoning-1280x800.png",
    w: 1280,
    h: 800,
    html: screenshotShell(
      `Block <span class="accent">Bookmarklets</span><br/>&amp; Address Poisoning.`,
      "#F59E0B",
      "Catch vanity lookalike address-poisoning pastes, clipboard hijackers, ClickFix terminal traps, and drag-to-bookmark session stealers — 100% locally in memory.",
      `<div class="modal">
        <div class="m-head"><div class="m-brand"><img src="${iconUri}"/><span>SOLSHIELD LOCAL SHIELD</span></div><span class="m-tag mono" style="color:#FCD34D;border-color:#F59E0B;">ZERO DATA SENT</span></div>
        <div class="m-verdict"><div class="m-vtop mono"><span>CRITICAL</span><span>ADDRESS POISONING</span></div><div class="m-vhead">Pasted Address Matches Start &amp; End — Middle Differs!</div></div>
        <div class="m-sec mono" style="font-size:12px;">
          <div class="m-stitle">Address Diff Comparison (100% Local In-Memory)</div>
          <div class="m-row"><span>Copied</span><span style="color:#34D399;">0xd1a8...b5b354efa...8128</span></div>
          <div class="m-row"><span>Pasted</span><span style="color:#F87171;">0xd1a8...999999999...8128</span></div>
        </div>
        <div class="m-sec"><div class="m-stitle mono">Also Blocked Locally (Zero Extra Permissions)</div><ul class="m-ul">
          <li>Malicious <span class="mono">javascript:</span> bookmarklet session hijackers (Privy / embedded wallets)</li>
          <li>ClickFix <span class="mono">powershell -enc</span> &amp; <span class="mono">curl | sh</span> clipboard infostealer traps</li>
        </ul></div>
        <div class="m-btns"><div class="m-btn m-btn-rej" style="background:#EF4444;">Clear Pasted Field</div><div class="m-btn m-btn-dis" style="color:#E2E8F0;">Dismiss Alert</div></div>
      </div>`,
      "100% LOCAL IN-MEMORY SHIELD · v" + manifestVersion,
      "#F59E0B"
    ),
  },
  {
    name: "promo-tile-440x280.png",
    w: 440,
    h: 280,
    html: `<!doctype html><html><head><meta charset="utf-8" /><style>
      ${baseCss(440, 280)}
      .box { height: 100%; padding: 26px 28px; display: flex; flex-direction: column; justify-content: space-between; }
      .top { display: flex; align-items: center; gap: 12px; }
      .top img { width: 44px; height: 44px; border-radius: 11px; border: 1px solid rgba(255,255,255,0.2); }
      .name { font-size: 17px; font-weight: 850; letter-spacing: 0.03em; }
      .sub { font-size: 10.5px; color: #93C5FD; letter-spacing: 0.1em; text-transform: uppercase; }
      h1 { font-size: 27px; line-height: 1.12; font-weight: 850; letter-spacing: -0.025em; }
      .g { color: #34D399; }
      .foot { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #94A3B8; }
      .chip { padding: 4px 10px; border-radius: 999px; background: rgba(16,185,129,0.16); border: 1px solid rgba(16,185,129,0.45); color: #6EE7B7; font-weight: 700; }
    </style></head><body><div class="bg"><div class="grid-bg"></div><div class="box z1">
      <div class="top"><img src="${iconUri}"/><div><div class="name">SOLSHIELD</div><div class="sub mono">Browser Guard</div></div></div>
      <h1>Pre-Sign <span class="g">Firewall</span><br/>for Solana &amp; EVM.</h1>
      <div class="foot mono"><span>sol-shield.xyz</span><span class="chip">ZERO RETENTION</span></div>
    </div></div></body></html>`,
  },
  {
    name: "marquee-1400x560.png",
    w: 1400,
    h: 560,
    html: `<!doctype html><html><head><meta charset="utf-8" /><style>
      ${baseCss(1400, 560)}
      .box { height: 100%; padding: 54px 72px; display: flex; align-items: center; justify-content: space-between; gap: 50px; }
      .left { max-width: 760px; }
      .top { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
      .top img { width: 56px; height: 56px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.22); }
      .name { font-size: 22px; font-weight: 850; letter-spacing: 0.04em; }
      .sub { font-size: 12px; color: #93C5FD; letter-spacing: 0.14em; text-transform: uppercase; margin-top: 2px; }
      h1 { font-size: 56px; line-height: 1.05; font-weight: 850; letter-spacing: -0.03em; margin-bottom: 18px; }
      .g { background: linear-gradient(95deg, #34D399 0%, #60A5FA 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
      p { font-size: 19px; color: #CBD5E1; line-height: 1.5; }
      .right { width: 430px; background: #0B101B; border: 1px solid rgba(41,52,255,0.5); border-radius: 20px; padding: 26px; box-shadow: 0 28px 70px rgba(0,0,0,0.7); }
      .stat { padding: 13px 0; border-bottom: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; align-items: center; font-size: 15px; }
      .stat:last-child { border-bottom: none; }
      .k { color: #94A3B8; }
      .v { font-weight: 800; color: #FFFFFF; }
    </style></head><body><div class="bg"><div class="grid-bg"></div><div class="box z1">
      <div class="left">
        <div class="top"><img src="${iconUri}"/><div><div class="name">SOLSHIELD® BROWSER GUARD</div><div class="sub mono">Open-Source Solana &amp; EVM Security · MV3</div></div></div>
        <h1>Never <span class="g">Blind-Sign</span><br/>Another Wallet Drainer.</h1>
        <p>Pre-sign bytecode simulation, phishing Domain Guard, Token-2022 hook detection, and Lean 4 formally verified firewall rules — with zero key access.</p>
      </div>
      <div class="right mono">
        <div class="stat"><span class="k">SPL SetAuthority Guard</span><span class="v" style="color:#34D399;">AUTO-BLOCK</span></div>
        <div class="stat"><span class="k">Token-2022 Hooks</span><span class="v" style="color:#34D399;">DETECTED</span></div>
        <div class="stat"><span class="k">Lean 4 Firewall Proofs</span><span class="v" style="color:#93C5FD;">0 SORRY</span></div>
        <div class="stat"><span class="k">AI Inference Privacy</span><span class="v" style="color:#34D399;">ZERO RETENTION</span></div>
        <div class="stat"><span class="k">Custody / Keys Read</span><span class="v" style="color:#FFFFFF;">NONE (0)</span></div>
      </div>
    </div></div></body></html>`,
  },
];

for (const asset of assets) {
  const htmlPath = path.join(tmpDir, asset.name.replace(/\.png$/, ".html"));
  const pngPath = path.join(outDir, asset.name);
  fs.writeFileSync(htmlPath, asset.html, "utf8");
  execFileSync(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    `--window-size=${asset.w},${asset.h}`,
    "--force-device-scale-factor=1",
    "--virtual-time-budget=1500",
    `--screenshot=${pngPath}`,
    "file:///" + htmlPath.replace(/\\/g, "/"),
  ]);
  const stat = fs.statSync(pngPath);
  console.log(`Rendered ${asset.name} (${asset.w}x${asset.h}, ${Math.round(stat.size / 1024)} KB)`);
}
