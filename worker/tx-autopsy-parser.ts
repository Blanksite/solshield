import { isEvmTxHash } from "../src/lib/evm-incident";
import { validBase58 } from "../src/lib/solana-incident";
import { isTronTxHash } from "../src/lib/tron-incident";

export interface ExtractedTxTarget {
  txHash: string;
  chain?: string;
}

const EXPLORER_TX_PATTERNS: Array<{ re: RegExp; chain: string }> = [
  { re: /https?:\/\/(?:www\.)?bscscan\.com\/tx\/(0x[0-9a-f]{64})/i, chain: "bsc" },
  { re: /https?:\/\/(?:www\.)?etherscan\.io\/tx\/(0x[0-9a-f]{64})/i, chain: "ethereum" },
  { re: /https?:\/\/(?:www\.)?basescan\.org\/tx\/(0x[0-9a-f]{64})/i, chain: "base" },
  { re: /https?:\/\/(?:www\.)?arbiscan\.io\/tx\/(0x[0-9a-f]{64})/i, chain: "arbitrum" },
  { re: /https?:\/\/(?:www\.)?optimistic\.etherscan\.io\/tx\/(0x[0-9a-f]{64})/i, chain: "optimism" },
  { re: /https?:\/\/(?:www\.)?polygonscan\.com\/tx\/(0x[0-9a-f]{64})/i, chain: "polygon" },
  {
    re: /https?:\/\/(?:robinhoodchain\.blockscout\.com|robinscan\.io|robin\.etherscan\.io)\/tx\/(0x[0-9a-f]{64})/i,
    chain: "robinhood",
  },
  { re: /https?:\/\/(?:www\.)?relay\.link\/transaction\/(0x[0-9a-f]{64})/i, chain: "" },
  { re: /https?:\/\/(?:www\.)?solscan\.io\/tx\/([1-9A-HJ-NP-Za-km-z]{80,92})/i, chain: "solana" },
  { re: /https?:\/\/explorer\.solana\.com\/tx\/([1-9A-HJ-NP-Za-km-z]{80,92})/i, chain: "solana" },
  {
    re: /https?:\/\/(?:www\.)?tronscan\.(?:org|io)\/#\/transaction\/([0-9a-f]{64})/i,
    chain: "tron",
  },
];

const RAW_EVM_TX_RE = /\b(0x[0-9a-f]{64})\b/i;
const RAW_TRON_TX_RE = /(?:^|[^0-9a-fx])([0-9a-f]{64})(?:$|[^0-9a-f])/i;
const RAW_SOL_SIG_RE = /\b([1-9A-HJ-NP-Za-km-z]{86,90})\b/;

const TX_AUTOPSY_VERB_RE =
  /\b(trace|autopsy|cek|check|scan|audit|drain|drained|hack|hacked|stolen|explain|verify|investigate|7702|tron|trx|trc20|multisig)\b/i;

export function extractTxTargetFromStrings(
  strings: string[]
): ExtractedTxTarget | null {
  const combined = strings.filter(Boolean).join("\n");
  if (!combined) return null;

  for (const { re, chain } of EXPLORER_TX_PATTERNS) {
    const m = combined.match(re);
    if (m?.[1]) {
      if (chain === "solana") {
        if (validBase58(m[1], 64)) return { txHash: m[1], chain: "solana" };
      } else if (chain === "tron") {
        if (isTronTxHash(m[1])) return { txHash: m[1].toLowerCase(), chain: "tron" };
      } else if (isEvmTxHash(m[1])) {
        return { txHash: m[1].toLowerCase(), chain: chain || undefined };
      }
    }
  }

  const evmMatch = combined.match(RAW_EVM_TX_RE);
  if (evmMatch?.[1] && isEvmTxHash(evmMatch[1])) {
    const lower = combined.toLowerCase();
    const chainHint = /\b(bsc|bnb)\b/.test(lower)
      ? "bsc"
      : /\b(eth|ethereum)\b/.test(lower)
        ? "ethereum"
        : /\b(base)\b/.test(lower)
          ? "base"
          : /\b(arb|arbitrum)\b/.test(lower)
            ? "arbitrum"
            : /\b(robinhood|rh)\b/.test(lower)
              ? "robinhood"
              : /\b(op|optimism)\b/.test(lower)
                ? "optimism"
                : /\b(poly|polygon)\b/.test(lower)
                  ? "polygon"
                  : undefined;
    return { txHash: evmMatch[1].toLowerCase(), chain: chainHint };
  }

  const tronMatch = combined.match(RAW_TRON_TX_RE);
  if (tronMatch?.[1] && isTronTxHash(tronMatch[1])) {
    return { txHash: tronMatch[1].toLowerCase(), chain: "tron" };
  }

  const solMatch = combined.match(RAW_SOL_SIG_RE);
  if (solMatch?.[1] && validBase58(solMatch[1], 64)) {
    return { txHash: solMatch[1], chain: "solana" };
  }

  return null;
}

export function extractTxAutopsyRequestFromMention(mention: {
  text: string;
  visibleReply?: { text: string } | null;
  expandedUrls?: string[];
  referencedTweets?: Array<{ text?: string }>;
}): ExtractedTxTarget | null {
  const replyText = mention.visibleReply?.text ?? mention.text;
  const direct = extractTxTargetFromStrings([
    replyText,
    ...(mention.expandedUrls ?? []),
  ]);
  if (direct) {
    // Direct tx hash / explorer link inside the mention itself always qualifies when accompanied by verb OR direct hash
    if (
      TX_AUTOPSY_VERB_RE.test(replyText) ||
      RAW_EVM_TX_RE.test(replyText) ||
      RAW_TRON_TX_RE.test(replyText) ||
      EXPLORER_TX_PATTERNS.some(({ re }) => re.test(replyText)) ||
      (mention.expandedUrls ?? []).some((u) =>
        EXPLORER_TX_PATTERNS.some(({ re }) => re.test(u))
      )
    ) {
      return direct;
    }
  }

  // If mention explicitly asks to trace/cek/autopsy a replied-to/quoted tweet containing a tx hash
  if (TX_AUTOPSY_VERB_RE.test(replyText)) {
    const parentTexts = (mention.referencedTweets ?? [])
      .map((r) => r.text ?? "")
      .filter(Boolean);
    if (parentTexts.length > 0) {
      const fromParent = extractTxTargetFromStrings(parentTexts);
      if (fromParent) return fromParent;
    }
  }

  return null;
}
