import { getCachedEntry, setCachedEntry } from "../scan-cache";
import { queryArchivedFeed, type BuildCheckFeedItem } from "./archive-store";

export type PulseChainKey =
  | "solana"
  | "robinhood"
  | "base"
  | "ethereum"
  | "bsc"
  | "arbitrum"
  | "all";

export type PulseColumnId = "new" | "final_stretch" | "migrated";

export interface PulseTokenCard {
  id: string;
  chain: Exclude<PulseChainKey, "all">;
  networkLabel: string;
  address: string;
  pairAddress: string | null;
  pairUrl: string | null;
  dexId: string | null;
  symbol: string;
  name: string;
  imageUrl: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number;
  volume24hUsd: number;
  volume1hUsd: number;
  priceChange5m: number | null;
  priceChange1h: number | null;
  priceChange24h: number | null;
  buys1h: number | null;
  sells1h: number | null;
  createdAt: string | null;
  ageMinutes: number | null;
  momentum: "PUMPING" | "FALLING" | "FLAT";
  liqHealth: "DEEP_LIQ" | "OK_LIQ" | "THIN_LIQ" | "LOW_LIQ";
  column: PulseColumnId;
  source: "geckoterminal" | "dexscreener";
  existingAudit: {
    id: string;
    seoPath: string;
    displayVerdict: string;
    displayLabel: string;
    buildScore: number | null;
    holderScore: number | null;
  } | null;
}

export interface PulseRadarSnapshot {
  chain: PulseChainKey;
  updatedAt: string;
  columns: Record<PulseColumnId, PulseTokenCard[]>;
  counts: Record<PulseColumnId, number>;
  sources: string[];
}

const PULSE_CACHE_NAMESPACE = "buildcheck-pulse-v1";
const PULSE_CACHE_TTL_MS = 15_000;

interface ChainSourceSpec {
  key: Exclude<PulseChainKey, "all">;
  label: string;
  geckoNetwork: string;
  dexChainId: string;
}

export const PULSE_CHAINS: Record<Exclude<PulseChainKey, "all">, ChainSourceSpec> = {
  solana: {
    key: "solana",
    label: "Solana",
    geckoNetwork: "solana",
    dexChainId: "solana",
  },
  robinhood: {
    key: "robinhood",
    label: "Robinhood L2",
    geckoNetwork: "robinhood",
    dexChainId: "robinhood",
  },
  base: {
    key: "base",
    label: "Base",
    geckoNetwork: "base",
    dexChainId: "base",
  },
  ethereum: {
    key: "ethereum",
    label: "Ethereum",
    geckoNetwork: "eth",
    dexChainId: "ethereum",
  },
  bsc: {
    key: "bsc",
    label: "BNB Chain",
    geckoNetwork: "bsc",
    dexChainId: "bsc",
  },
  arbitrum: {
    key: "arbitrum",
    label: "Arbitrum",
    geckoNetwork: "arbitrum",
    dexChainId: "arbitrum",
  },
};

export function normalizePulseChain(raw: string | null | undefined): PulseChainKey {
  const clean = (raw || "").trim().toLowerCase();
  if (clean === "all") return "all";
  if (clean in PULSE_CHAINS) return clean as Exclude<PulseChainKey, "all">;
  return "solana";
}

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function classifyPulseMomentum(
  chg5m: number | null,
  chg1h: number | null
): "PUMPING" | "FALLING" | "FLAT" {
  if (chg5m !== null) {
    if (chg5m >= 5) return "PUMPING";
    if (chg5m <= -5) return "FALLING";
  }
  if (chg1h !== null) {
    if (chg1h >= 10) return "PUMPING";
    if (chg1h <= -10) return "FALLING";
  }
  return "FLAT";
}

export function classifyLiquidityHealth(
  liquidityUsd: number,
  marketCapUsd: number | null
): PulseTokenCard["liqHealth"] {
  if (liquidityUsd < 5_000) return "LOW_LIQ";
  if (marketCapUsd && marketCapUsd > 0 && liquidityUsd / marketCapUsd < 0.05) {
    return "THIN_LIQ";
  }
  if (liquidityUsd >= 50_000) return "DEEP_LIQ";
  return "OK_LIQ";
}

export function classifyPulseColumn(card: {
  liquidityUsd: number;
  volume1hUsd: number;
  ageMinutes: number | null;
  dexId: string | null;
  priceChange1h: number | null;
}): PulseColumnId {
  const dex = (card.dexId || "").toLowerCase();
  const isGraduatedDex =
    dex.includes("raydium") ||
    dex.includes("pumpswap") ||
    dex.includes("orca") ||
    dex.includes("meteora") ||
    dex.includes("uniswap") ||
    dex.includes("aerodrome") ||
    dex.includes("pancake") ||
    dex.includes("camelot");

  if (card.liquidityUsd >= 55_000 || (isGraduatedDex && card.liquidityUsd >= 35_000)) {
    return "migrated";
  }

  const heatingUp =
    (card.liquidityUsd >= 15_000 && card.liquidityUsd < 55_000) ||
    (card.volume1hUsd >= 12_000 && card.liquidityUsd >= 8_000) ||
    ((card.priceChange1h ?? 0) >= 15 && card.liquidityUsd >= 10_000);

  if (heatingUp) {
    return "final_stretch";
  }

  return "new";
}

interface GeckoPoolItem {
  id?: string;
  attributes?: {
    address?: string;
    name?: string;
    base_token_price_usd?: string | null;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    pool_created_at?: string | null;
    price_change_percentage?: {
      m5?: string | null;
      h1?: string | null;
      h24?: string | null;
    };
    volume_usd?: {
      h1?: string | null;
      h24?: string | null;
    };
    transactions?: {
      h1?: { buys?: number; sells?: number };
    };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface GeckoIncludedToken {
  id?: string;
  type?: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    image_url?: string | null;
  };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 5200,
  fetchImpl: typeof fetch = fetch
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "SolShield-BuildCheck-Pulse/1.0",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGeckoPoolsForChain(
  spec: ChainSourceSpec,
  endpoint: "new_pools" | "trending_pools",
  fetchImpl: typeof fetch = fetch
): Promise<PulseTokenCard[]> {
  const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(
    spec.geckoNetwork
  )}/${endpoint}?include=base_token&page=1`;
  const json = await fetchJsonWithTimeout<{
    data?: GeckoPoolItem[];
    included?: GeckoIncludedToken[];
  }>(url, 5200, fetchImpl);

  if (!json || !Array.isArray(json.data)) return [];

  const tokenMap = new Map<string, GeckoIncludedToken["attributes"]>();
  for (const inc of json.included || []) {
    if (inc?.id && inc.attributes) {
      tokenMap.set(inc.id, inc.attributes);
    }
  }

  const nowMs = Date.now();
  const out: PulseTokenCard[] = [];

  for (const pool of json.data.slice(0, 24)) {
    const attr = pool.attributes;
    if (!attr) continue;
    const baseTokenId = pool.relationships?.base_token?.data?.id || "";
    const tokenMeta = tokenMap.get(baseTokenId);
    const rawAddress =
      tokenMeta?.address ||
      (baseTokenId.includes("_") ? baseTokenId.split("_").slice(1).join("_") : "");
    if (!rawAddress) continue;

    const liquidityUsd = toNum(attr.reserve_in_usd) ?? 0;
    const marketCapUsd = toNum(attr.market_cap_usd) ?? toNum(attr.fdv_usd);
    const priceUsd = toNum(attr.base_token_price_usd);
    const volume1hUsd = toNum(attr.volume_usd?.h1) ?? 0;
    const volume24hUsd = toNum(attr.volume_usd?.h24) ?? 0;
    const priceChange5m = toNum(attr.price_change_percentage?.m5);
    const priceChange1h = toNum(attr.price_change_percentage?.h1);
    const priceChange24h = toNum(attr.price_change_percentage?.h24);
    const buys1h = toNum(attr.transactions?.h1?.buys);
    const sells1h = toNum(attr.transactions?.h1?.sells);
    const createdAt = attr.pool_created_at || null;
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    const ageMinutes =
      Number.isFinite(createdMs) && createdMs > 0
        ? Math.max(0, Math.round((nowMs - createdMs) / 60_000))
        : null;
    const dexId = pool.relationships?.dex?.data?.id || null;
    const pairAddress = attr.address || null;

    const fallbackSymbol = (attr.name || "").split("/")[0]?.trim() || rawAddress.slice(0, 6);
    const symbol = (tokenMeta?.symbol || fallbackSymbol).trim();
    const name = (tokenMeta?.name || symbol).trim();

    const column =
      endpoint === "new_pools" && liquidityUsd < 35_000
        ? liquidityUsd >= 15_000
          ? "final_stretch"
          : "new"
        : classifyPulseColumn({
            liquidityUsd,
            volume1hUsd,
            ageMinutes,
            dexId,
            priceChange1h,
          });

    out.push({
      id: `${spec.key}:${rawAddress.toLowerCase()}`,
      chain: spec.key,
      networkLabel: spec.label,
      address: rawAddress,
      pairAddress,
      pairUrl: pairAddress
        ? `https://www.geckoterminal.com/${spec.geckoNetwork}/pools/${pairAddress}`
        : null,
      dexId,
      symbol,
      name,
      imageUrl:
        tokenMeta?.image_url && !tokenMeta.image_url.includes("missing.png")
          ? tokenMeta.image_url
          : null,
      priceUsd,
      marketCapUsd,
      liquidityUsd,
      volume24hUsd,
      volume1hUsd,
      priceChange5m,
      priceChange1h,
      priceChange24h,
      buys1h,
      sells1h,
      createdAt,
      ageMinutes,
      momentum: classifyPulseMomentum(priceChange5m, priceChange1h),
      liqHealth: classifyLiquidityHealth(liquidityUsd, marketCapUsd),
      column,
      source: "geckoterminal",
      existingAudit: null,
    });
  }

  return out;
}

async function attachArchivedAudits(cards: PulseTokenCard[]): Promise<PulseTokenCard[]> {
  if (cards.length === 0) return cards;
  const archived = await queryArchivedFeed({ kind: "token", limit: 90, offset: 0 });
  if (archived.items.length === 0) return cards;

  const byAddress = new Map<string, BuildCheckFeedItem>();
  for (const item of archived.items) {
    if (item.address) {
      byAddress.set(item.address.toLowerCase(), item);
    }
  }

  return cards.map((card) => {
    const match = byAddress.get(card.address.toLowerCase());
    if (!match) return card;
    return {
      ...card,
      existingAudit: {
        id: match.id,
        seoPath: match.seoPath,
        displayVerdict: match.displayVerdict,
        displayLabel: match.displayLabel,
        buildScore: match.buildScore,
        holderScore: match.holderScore,
      },
    };
  });
}

/**
 * Collects live new launches, final-stretch movers, and graduated pools across
 * Solana, Robinhood Chain L2, and major EVM chains with 15s shared caching.
 */
export async function fetchPulseRadarSnapshot(
  chain: PulseChainKey = "solana",
  options: { bypassCache?: boolean; fetchImpl?: typeof fetch } = {}
): Promise<PulseRadarSnapshot> {
  const normalizedChain = normalizePulseChain(chain);
  const cacheKey = `pulse:${normalizedChain}`;
  if (!options.bypassCache) {
    const cached = await getCachedEntry<PulseRadarSnapshot>(PULSE_CACHE_NAMESPACE, cacheKey);
    if (cached?.value) {
      return cached.value;
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const targetSpecs: ChainSourceSpec[] =
    normalizedChain === "all"
      ? [PULSE_CHAINS.solana, PULSE_CHAINS.robinhood, PULSE_CHAINS.base, PULSE_CHAINS.ethereum]
      : [PULSE_CHAINS[normalizedChain]];

  const batches = await Promise.all(
    targetSpecs.flatMap((spec) => [
      fetchGeckoPoolsForChain(spec, "new_pools", fetchImpl),
      fetchGeckoPoolsForChain(spec, "trending_pools", fetchImpl),
    ])
  );

  // Deduplicate by chain:address keeping the record with richer liquidity/volume
  const dedup = new Map<string, PulseTokenCard>();
  for (const list of batches) {
    for (const card of list) {
      const prev = dedup.get(card.id);
      if (!prev || card.liquidityUsd > prev.liquidityUsd) {
        dedup.set(card.id, card);
      }
    }
  }

  const enriched = await attachArchivedAudits(Array.from(dedup.values()));
  const columns: Record<PulseColumnId, PulseTokenCard[]> = {
    new: [],
    final_stretch: [],
    migrated: [],
  };

  for (const card of enriched) {
    columns[card.column].push(card);
  }

  columns.new.sort((a, b) => (a.ageMinutes ?? 999999) - (b.ageMinutes ?? 999999));
  columns.final_stretch.sort((a, b) => b.volume1hUsd - a.volume1hUsd);
  columns.migrated.sort((a, b) => b.volume24hUsd - a.volume24hUsd);

  columns.new = columns.new.slice(0, 24);
  columns.final_stretch = columns.final_stretch.slice(0, 24);
  columns.migrated = columns.migrated.slice(0, 24);

  const snapshot: PulseRadarSnapshot = {
    chain: normalizedChain,
    updatedAt: new Date().toISOString(),
    columns,
    counts: {
      new: columns.new.length,
      final_stretch: columns.final_stretch.length,
      migrated: columns.migrated.length,
    },
    sources: ["GeckoTerminal"],
  };

  await setCachedEntry(PULSE_CACHE_NAMESPACE, cacheKey, snapshot, PULSE_CACHE_TTL_MS);
  return snapshot;
}
