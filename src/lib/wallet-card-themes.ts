import type {
  TrackedWalletItem,
  WatchedWalletActivitySnapshot,
  WatchWalletChain,
} from "./wallet-watch-client";

export type CardChipVariant = "silver" | "gold" | "platinum";

export type CardMotifKind =
  | "aurora-weave"
  | "diamond-facets"
  | "cobalt-arcs"
  | "hex-lattice"
  | "crimson-script"
  | "crystal-mesh"
  | "gold-batik"
  | "emerald-chevron";

export interface WalletChainCardTheme {
  chain: WatchWalletChain;
  networkLabel: string;
  tierCode: string;
  monogram: string;
  artworkUrl: string;
  motif: CardMotifKind;
  chipVariant: CardChipVariant;
  backgroundCss: string;
  borderCss: string;
  glowColor: string;
  accentHex: string;
  inkPrimary: string;
  inkSecondary: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
}

export const ALL_WATCH_CHAINS: readonly WatchWalletChain[] = [
  "solana",
  "robinhood",
  "ethereum",
  "base",
  "arbitrum",
  "optimism",
  "polygon",
  "bsc",
] as const;

export const WALLET_CHAIN_CARD_THEMES: Record<WatchWalletChain, WalletChainCardTheme> = {
  solana: {
    chain: "solana",
    networkLabel: "Solana",
    tierCode: "SOL · SPL / 2022",
    monogram: "SOL",
    artworkUrl: "/images/wallet-cards/solana.jpg",
    motif: "aurora-weave",
    chipVariant: "platinum",
    backgroundCss:
      "radial-gradient(120% 95% at 88% 12%, rgba(20, 241, 149, 0.32) 0%, rgba(153, 69, 255, 0.24) 42%, transparent 72%), linear-gradient(135deg, #090b13 0%, #121528 52%, #0a1719 100%)",
    borderCss: "rgba(153, 246, 228, 0.28)",
    glowColor: "rgba(20, 241, 149, 0.28)",
    accentHex: "#14F195",
    inkPrimary: "#F8FAFC",
    inkSecondary: "rgba(226, 232, 240, 0.78)",
    pillBg: "rgba(6, 10, 18, 0.56)",
    pillBorder: "rgba(20, 241, 149, 0.38)",
    pillText: "#A7F3D0",
  },
  robinhood: {
    chain: "robinhood",
    networkLabel: "Robinhood L2",
    tierCode: "RH · ORBIT L2",
    monogram: "RH",
    artworkUrl: "/images/wallet-cards/robinhood.jpg",
    motif: "emerald-chevron",
    chipVariant: "gold",
    backgroundCss:
      "radial-gradient(110% 90% at 82% 18%, rgba(0, 200, 5, 0.34) 0%, rgba(16, 185, 129, 0.12) 48%, transparent 74%), linear-gradient(140deg, #07120c 0%, #0d2116 55%, #070d0a 100%)",
    borderCss: "rgba(74, 222, 128, 0.32)",
    glowColor: "rgba(0, 200, 5, 0.26)",
    accentHex: "#00C805",
    inkPrimary: "#F0FDF4",
    inkSecondary: "rgba(220, 252, 231, 0.78)",
    pillBg: "rgba(5, 16, 10, 0.62)",
    pillBorder: "rgba(74, 222, 128, 0.4)",
    pillText: "#86EFAC",
  },
  ethereum: {
    chain: "ethereum",
    networkLabel: "Ethereum",
    tierCode: "ETH · MAINNET",
    monogram: "Ξ",
    artworkUrl: "/images/wallet-cards/ethereum.jpg",
    motif: "diamond-facets",
    chipVariant: "platinum",
    backgroundCss:
      "radial-gradient(105% 88% at 85% 15%, rgba(98, 126, 234, 0.38) 0%, rgba(148, 163, 184, 0.14) 50%, transparent 76%), linear-gradient(138deg, #101420 0%, #1d253d 52%, #0d111a 100%)",
    borderCss: "rgba(191, 219, 254, 0.3)",
    glowColor: "rgba(98, 126, 234, 0.3)",
    accentHex: "#93C5FD",
    inkPrimary: "#F8FAFC",
    inkSecondary: "rgba(226, 232, 240, 0.78)",
    pillBg: "rgba(10, 15, 28, 0.58)",
    pillBorder: "rgba(147, 197, 253, 0.36)",
    pillText: "#DBEAFE",
  },
  base: {
    chain: "base",
    networkLabel: "Base",
    tierCode: "BASE · L2",
    monogram: "BASE",
    artworkUrl: "/images/wallet-cards/base.jpg",
    motif: "cobalt-arcs",
    chipVariant: "silver",
    backgroundCss:
      "radial-gradient(110% 95% at 88% 12%, rgba(96, 165, 250, 0.45) 0%, rgba(0, 82, 255, 0.25) 45%, transparent 74%), linear-gradient(135deg, #001875 0%, #0047e1 56%, #00239c 100%)",
    borderCss: "rgba(191, 219, 254, 0.42)",
    glowColor: "rgba(0, 82, 255, 0.38)",
    accentHex: "#93C5FD",
    inkPrimary: "#FFFFFF",
    inkSecondary: "rgba(224, 238, 255, 0.84)",
    pillBg: "rgba(4, 17, 68, 0.56)",
    pillBorder: "rgba(191, 219, 254, 0.44)",
    pillText: "#EFF6FF",
  },
  arbitrum: {
    chain: "arbitrum",
    networkLabel: "Arbitrum",
    tierCode: "ARB · ONE L2",
    monogram: "ARB",
    artworkUrl: "/images/wallet-cards/arbitrum.jpg",
    motif: "hex-lattice",
    chipVariant: "silver",
    backgroundCss:
      "radial-gradient(115% 90% at 86% 18%, rgba(40, 160, 240, 0.42) 0%, rgba(33, 49, 71, 0.2) 52%, transparent 76%), linear-gradient(138deg, #0c1729 0%, #162e52 54%, #0d1a30 100%)",
    borderCss: "rgba(125, 211, 252, 0.34)",
    glowColor: "rgba(40, 160, 240, 0.3)",
    accentHex: "#38BDF8",
    inkPrimary: "#F0F9FF",
    inkSecondary: "rgba(224, 242, 254, 0.8)",
    pillBg: "rgba(8, 20, 40, 0.58)",
    pillBorder: "rgba(125, 211, 252, 0.4)",
    pillText: "#BAE6FD",
  },
  optimism: {
    chain: "optimism",
    networkLabel: "Optimism",
    tierCode: "OP · MAINNET",
    monogram: "OP",
    artworkUrl: "/images/wallet-cards/optimism.jpg",
    motif: "crimson-script",
    chipVariant: "gold",
    backgroundCss:
      "radial-gradient(115% 95% at 85% 15%, rgba(255, 110, 118, 0.36) 0%, rgba(255, 4, 32, 0.2) 48%, transparent 74%), linear-gradient(135deg, #5e0810 0%, #c81022 56%, #7d0a14 100%)",
    borderCss: "rgba(254, 202, 202, 0.38)",
    glowColor: "rgba(255, 4, 32, 0.32)",
    accentHex: "#FCA5A5",
    inkPrimary: "#FFF5F5",
    inkSecondary: "rgba(254, 226, 226, 0.84)",
    pillBg: "rgba(69, 6, 12, 0.58)",
    pillBorder: "rgba(254, 202, 202, 0.4)",
    pillText: "#FEE2E2",
  },
  polygon: {
    chain: "polygon",
    networkLabel: "Polygon",
    tierCode: "POL · POS",
    monogram: "POL",
    artworkUrl: "/images/wallet-cards/polygon.jpg",
    motif: "crystal-mesh",
    chipVariant: "platinum",
    backgroundCss:
      "radial-gradient(115% 95% at 86% 14%, rgba(167, 139, 250, 0.42) 0%, rgba(130, 71, 229, 0.24) 48%, transparent 76%), linear-gradient(138deg, #1b0b38 0%, #4b2194 56%, #241047 100%)",
    borderCss: "rgba(221, 214, 254, 0.36)",
    glowColor: "rgba(130, 71, 229, 0.34)",
    accentHex: "#C4B5FD",
    inkPrimary: "#FAF5FF",
    inkSecondary: "rgba(237, 233, 254, 0.82)",
    pillBg: "rgba(25, 11, 52, 0.58)",
    pillBorder: "rgba(221, 214, 254, 0.4)",
    pillText: "#EDE9FE",
  },
  bsc: {
    chain: "bsc",
    networkLabel: "BNB Chain",
    tierCode: "BNB · BEP-20",
    monogram: "BNB",
    artworkUrl: "/images/wallet-cards/bsc.jpg",
    motif: "gold-batik",
    chipVariant: "gold",
    backgroundCss:
      "radial-gradient(115% 90% at 84% 16%, rgba(250, 204, 21, 0.44) 0%, rgba(180, 120, 12, 0.26) 46%, transparent 76%), linear-gradient(138deg, #1f1708 0%, #523b0d 52%, #241a07 100%)",
    borderCss: "rgba(253, 224, 71, 0.42)",
    glowColor: "rgba(240, 185, 11, 0.32)",
    accentHex: "#FACC15",
    inkPrimary: "#FEFCE8",
    inkSecondary: "rgba(254, 249, 195, 0.84)",
    pillBg: "rgba(24, 17, 5, 0.62)",
    pillBorder: "rgba(253, 224, 71, 0.44)",
    pillText: "#FEF08A",
  },
};

export function getWalletChainCardTheme(chain: WatchWalletChain): WalletChainCardTheme {
  return WALLET_CHAIN_CARD_THEMES[chain] ?? WALLET_CHAIN_CARD_THEMES.solana;
}

/**
 * Formats a Solana Base58 or EVM 0x address into embossed card-style digit groups
 * (`eRFv  ••••  ••••  tRBH` or `0x5136  ••••  ••••  d71e`).
 */
export function formatCardMaskedAddress(
  address: string,
  chain: WatchWalletChain
): string {
  const clean = address.trim();
  if (!clean) return "••••  ••••  ••••  ••••";
  if (clean.length <= 12) return clean;
  if (chain !== "solana" && /^0x/i.test(clean)) {
    return `${clean.slice(0, 6)}  ••••  ••••  ${clean.slice(-4)}`;
  }
  return `${clean.slice(0, 4)}  ••••  ••••  ${clean.slice(-4)}`;
}

/**
 * Returns the compact native balance text shown inside the card's top-right pill.
 */
export function getCardBalanceDisplay(
  wallet: TrackedWalletItem,
  snapshot?: WatchedWalletActivitySnapshot | null
): string {
  const raw = snapshot?.nativeBalance || wallet.lastNativeBalance;
  if (raw && raw.trim()) return raw.trim();
  return "—";
}

/**
 * Returns distinct chains present in the user's watchlist in canonical order.
 */
export function extractPresentChains(
  wallets: readonly TrackedWalletItem[]
): WatchWalletChain[] {
  const present = new Set<WatchWalletChain>();
  for (const w of wallets) present.add(w.chain);
  return ALL_WATCH_CHAINS.filter((c) => present.has(c));
}

/**
 * Resolves any SolShield or Wallet Detox network key (e.g. `solana`, `sol:mainnet`,
 * `evm:robinhood`, `bsc`, `robinhood`) into a canonical WatchWalletChain theme key.
 */
export function resolveCardChainFromNetwork(network: string): WatchWalletChain {
  const clean = network.trim().toLowerCase();
  if (!clean) return "solana";
  if (clean === "solana" || clean.startsWith("sol:")) return "solana";
  const normalized = clean.startsWith("evm:") ? clean.slice(4) : clean;
  if ((ALL_WATCH_CHAINS as readonly string[]).includes(normalized)) {
    return normalized as WatchWalletChain;
  }
  return "solana";
}

/**
 * Returns distinct chains present across arbitrary network strings in canonical order.
 */
export function extractPresentCardChains(networks: readonly string[]): WatchWalletChain[] {
  const present = new Set<WatchWalletChain>();
  for (const n of networks) present.add(resolveCardChainFromNetwork(n));
  return ALL_WATCH_CHAINS.filter((c) => present.has(c));
}

export type ReviewCountdown =
  | { kind: "reviewed"; days: 0 }
  | { kind: "dueNow"; days: 0 }
  | { kind: "tomorrow"; days: 1 }
  | { kind: "days"; days: number };

const DAY_MS = 86_400_000;

/**
 * Computes a Worthful-style review countdown badge state for a monitored Detox wallet.
 */
export function getReviewCountdown(
  dueAt: number,
  reviewedAt: number | null,
  nowMs: number = Date.now()
): ReviewCountdown {
  if (reviewedAt !== null) {
    return { kind: "reviewed", days: 0 };
  }
  const delta = dueAt - nowMs;
  if (delta <= 0) {
    return { kind: "dueNow", days: 0 };
  }
  const days = Math.ceil(delta / DAY_MS);
  if (days <= 1) {
    return { kind: "tomorrow", days: 1 };
  }
  return { kind: "days", days };
}
