/**
 * SolShield Browser Guard v0.4.0 — Anti-Bookmarklet, ClickFix & Address-Poisoning Guard
 *
 * Pure deterministic detectors running inside the isolated content script (zero extra MV3 permissions):
 * 1. Address Poisoning: detects pasted EVM/Solana addresses sharing head+tail vanity chars with a recently copied address.
 * 2. Clipboard Hijacker: detects silent replacement of a recently copied address with a different address of the same chain.
 * 3. Malicious Bookmarklets & ClickFix Paste Traps: catches "Drag to Bookmarks" Privy/embedded-wallet session stealers
 *    (`javascript:...localStorage / fetch / privy...`) and OS terminal phishing payloads (`powershell -enc`, `curl | sh`).
 */

export type GuardThreatKind =
  | "ADDRESS_POISONING"
  | "CLIPBOARD_HIJACK"
  | "MALICIOUS_BOOKMARKLET"
  | "CLICKFIX_PASTE_TRAP";

export interface GuardAlert {
  kind: GuardThreatKind;
  severity: "HIGH" | "CRITICAL";
  headline: string;
  detail: string;
  pastedValue?: string;
  matchedValue?: string;
}

export interface CopiedAddressRecord {
  address: string;
  family: "evm" | "solana";
  copiedAt: number;
}

const EVM_ADDR_RE = /\b(0x[0-9a-fA-F]{40})\b/g;
const SOL_ADDR_RE = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/g;

export function extractWalletAddresses(
  text: string
): Array<{ address: string; family: "evm" | "solana" }> {
  if (!text) return [];
  const found: Array<{ address: string; family: "evm" | "solana" }> = [];
  const seen = new Set<string>();

  for (const m of text.matchAll(EVM_ADDR_RE)) {
    const addr = m[1];
    const key = addr.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push({ address: addr, family: "evm" });
    }
  }

  for (const m of text.matchAll(SOL_ADDR_RE)) {
    const addr = m[1];
    // Skip hex strings or low-entropy ordinary words
    if (addr.startsWith("0x") || /^[a-z]+$/i.test(addr)) continue;
    if (new Set(addr).size < 10) continue;
    if (!seen.has(addr)) {
      seen.add(addr);
      found.push({ address: addr, family: "solana" });
    }
  }

  return found;
}

export function isLookalikePoisonedAddress(
  a: string,
  b: string,
  family: "evm" | "solana"
): boolean {
  if (family === "evm") {
    const na = a.toLowerCase();
    const nb = b.toLowerCase();
    if (na === nb) return false;
    // Match 0x + first 4 hex chars AND last 4 hex chars (classic address poisoning vanity match)
    return na.slice(0, 6) === nb.slice(0, 6) && na.slice(-4) === nb.slice(-4);
  }
  if (a === b) return false;
  // Solana Base58: first 4 chars AND last 4 chars match (case-insensitive to catch visual homoglyphs too)
  return (
    a.slice(0, 4).toLowerCase() === b.slice(0, 4).toLowerCase() &&
    a.slice(-4).toLowerCase() === b.slice(-4).toLowerCase()
  );
}

export function detectClipboardOrPoisoningThreat(params: {
  pastedText: string;
  recentCopied: CopiedAddressRecord[];
  nowMs?: number;
}): GuardAlert | null {
  const now = params.nowMs ?? Date.now();
  const pastedAddrs = extractWalletAddresses(params.pastedText);
  if (pastedAddrs.length === 0 || params.recentCopied.length === 0) return null;

  // 1. Check lookalike address poisoning against ALL recent copied addresses (highest severity)
  for (const pasted of pastedAddrs) {
    for (const recent of params.recentCopied) {
      if (recent.family !== pasted.family) continue;
      if (isLookalikePoisonedAddress(pasted.address, recent.address, pasted.family)) {
        return {
          kind: "ADDRESS_POISONING",
          severity: "CRITICAL",
          headline: "SOLSHIELD ADDRESS POISONING ALERT",
          detail: `The pasted ${pasted.family.toUpperCase()} address (${pasted.address.slice(0, 8)}...${pasted.address.slice(-6)}) shares the same start & end as a wallet you recently copied (${recent.address.slice(0, 8)}...${recent.address.slice(-6)}), but the middle characters DIFFER! Double-check every character before sending.`,
          pastedValue: pasted.address,
          matchedValue: recent.address,
        };
      }
    }
  }

  // 2. Check silent clipboard hijacker (malware swapped address within 90s of copy)
  const latest = params.recentCopied[0];
  if (latest && now - latest.copiedAt <= 90_000) {
    const firstPasted = pastedAddrs[0];
    if (
      firstPasted.family === latest.family &&
      firstPasted.address.toLowerCase() !== latest.address.toLowerCase()
    ) {
      return {
        kind: "CLIPBOARD_HIJACK",
        severity: "HIGH",
        headline: "SOLSHIELD CLIPBOARD SWAP WARNING",
        detail: `You copied ${latest.address.slice(0, 8)}...${latest.address.slice(-6)} seconds ago, but pasted a DIFFERENT ${firstPasted.family.toUpperCase()} address (${firstPasted.address.slice(0, 8)}...${firstPasted.address.slice(-6)}). Verify whether clipboard-hijacking malware altered your clipboard.`,
        pastedValue: firstPasted.address,
        matchedValue: latest.address,
      };
    }
  }

  return null;
}

const BOOKMARKLET_EXFIL_SIGNALS: RegExp[] = [
  /localStorage/i,
  /sessionStorage/i,
  /document\.cookie/i,
  /privy/i,
  /fetch\s*\(/i,
  /XMLHttpRequest/i,
  /new\s+Image\s*\(/i,
  /atob\s*\(/i,
  /eval\s*\(/i,
  /Function\s*\(/i,
  /privateKey|mnemonic|seedPhrase/i,
  /webhook|discord\.com\/api|api\.telegram\.org/i,
];

const CLICKFIX_SHELL_PATTERNS: RegExp[] = [
  /powershell(?:\.exe)?\s+.*(?:-e|-enc|-encodedcommand|iex|invoke-expression|downloadstring)/i,
  /mshta(?:\.exe)?\s+https?:\/\//i,
  /curl\s+[^\n|]*\|\s*(?:ba)?sh\b/i,
  /wget\s+[^\n|]*\|\s*(?:ba)?sh\b/i,
  /cmd(?:\.exe)?\s+\/c\s+.*(?:curl|powershell|certutil|bitsadmin)/i,
];

export function detectMaliciousBookmarkletOrPaste(
  rawText: string
): GuardAlert | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. javascript: bookmarklet URL (classic FOMO / Axiom / BullX / Privy session drainer)
  if (/^javascript\s*:/i.test(trimmed)) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    const hits = BOOKMARKLET_EXFIL_SIGNALS.filter((re) => re.test(decoded));
    if (hits.length >= 1) {
      return {
        kind: "MALICIOUS_BOOKMARKLET",
        severity: "CRITICAL",
        headline: "SOLSHIELD BLOCKED MALICIOUS BOOKMARKLET",
        detail:
          "This javascript: bookmarklet accesses browser storage, cookies, wallet secrets, or external exfiltration endpoints. 'Drag to Bookmarks' scripts are a top vector used to hijack embedded trading wallets (Privy / FOMO / Axiom / GMGN).",
      };
    }
  }

  // 2. ClickFix fake-CAPTCHA / terminal infostealer paste traps
  for (const re of CLICKFIX_SHELL_PATTERNS) {
    if (re.test(trimmed)) {
      return {
        kind: "CLICKFIX_PASTE_TRAP",
        severity: "CRITICAL",
        headline: "SOLSHIELD CLICKFIX INFOSTEALER ALERT",
        detail:
          "The text you pasted contains an obfuscated OS terminal command commonly distributed via fake CAPTCHA / 'Verify Human' crypto scams to steal browser wallet vaults.",
      };
    }
  }

  return null;
}
