import { PublicKey } from "@solana/web3.js";
import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { getChartNetwork, type ChartNetwork } from "@/lib/buildcheck/chart-market";

export interface OhlcvCandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const frames = {
  "1m": ["minute", 1, 180], "5m": ["minute", 5, 160],
  "15m": ["minute", 15, 150], "1h": ["hour", 1, 150],
} as const;
type Frame = keyof typeof frames;
type Chain = "solana" | "evm";
type Pair = { address: string; network: ChartNetwork; baseMatches: boolean; liquidity: number };
interface Result {
  network: string | null;
  dexNetwork: string | null;
  poolAddress: string | null;
  dexPoolAddress: string | null;
  tf: Frame;
  actualTf: Frame | null;
  bars: OhlcvCandleBar[];
  temporary: boolean;
  note?: string;
}

const cache = new Map<string, { until: number; result: Result }>();
const gecko = "https://api.geckoterminal.com/api/v2/networks/";
const dex = "https://api.dexscreener.com";
const requestTimeout = 2400;

function address(value: unknown, pool = false): { address: string; chain: Chain } | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (/^0x[0-9a-f]{40}$/i.test(raw) || (pool && /^0x[0-9a-f]{64}$/i.test(raw))) {
    return { address: raw.toLowerCase(), chain: "evm" };
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw)) return null;
  try {
    if (new PublicKey(raw).toBase58() === raw) return { address: raw, chain: "solana" };
  } catch { /* Invalid base58 key length. */ }
  return null;
}

interface UpstreamStatus { unavailable: boolean }

async function readJson<T>(url: string, status: UpstreamStatus): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "SolShield-BuildCheck/1.0" },
      signal: AbortSignal.timeout(requestTimeout), cache: "no-store",
    });
    if (res.ok) return await res.json();
    if ([401, 403, 408, 425, 429].includes(res.status) || res.status >= 500) status.unavailable = true;
    return null;
  } catch {
    status.unavailable = true;
    return null;
  }
}

function candles(list: unknown): OhlcvCandleBar[] {
  if (!Array.isArray(list)) return [];
  const times = new Map<number, OhlcvCandleBar>();
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const values = row.slice(0, 6).map(v => typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN);
    const [time, open, high, low, close, volume] = values;
    if (!values.every(Number.isFinite) || !Number.isSafeInteger(time) || time <= 0 || low <= 0 ||
        open < low || close < low || high < open || high < close || volume < 0 || times.has(time)) continue;
    times.set(time, { time, open, high, low, close, volume });
  }
  return Array.from(times.values()).sort((a, b) => a.time - b.time);
}

async function readCandles(network: ChartNetwork, pool: string, tf: Frame, mint: string | undefined, status: UpstreamStatus) {
  const [period, aggregate, limit] = frames[tf];
  const query = new URLSearchParams({ aggregate: String(aggregate), limit: String(limit), currency: "usd", token: mint ?? "base" });
  const doc = await readJson<{
    data?: { attributes?: { ohlcv_list?: unknown } };
    meta?: { base?: { address?: string }; quote?: { address?: string } };
  }>(gecko + network.gecko + "/pools/" + pool + "/ohlcv/" + period + "?" + query, status);
  const meta = doc?.meta;
  // An arbitrary supplied pool needs evidence that it belongs to this token. For discovered pools
  // the token-specific index provides that evidence if the OHLCV response omits metadata.
  const sides = [meta?.base?.address, meta?.quote?.address].filter(Boolean);
  const matches = mint ? (sides.length ? sides.some(v => address(v)?.address === mint) : null) : !!doc?.data;
  return { matches, bars: matches === false ? [] : candles(doc?.data?.attributes?.ohlcv_list) };
}

interface DexRecord {
  pairAddress?: string; chainId?: string;
  baseToken?: { address?: string }; quoteToken?: { address?: string }; liquidity?: { usd?: number };
}

async function dexPairs(mint: string, chain: Chain, requested: ChartNetwork | null, status: UpstreamStatus): Promise<{ pairs: Pair[]; chainIds: Set<string> }> {
  type Listing = DexRecord[] | { pairs?: DexRecord[] };
  // The chain-scoped index also finds pairs outside the global token endpoint's top results.
  // Historical EVM reports without a chain still need the cross-chain endpoint to resolve ambiguity.
  const url = requested ? dex + "/token-pairs/v1/" + requested.dex + "/" + mint : dex + "/latest/dex/tokens/" + mint;
  const doc = await readJson<Listing>(url, status);
  const entries = Array.isArray(doc) ? doc : doc?.pairs;
  const pairs: Pair[] = [];
  const chainIds = new Set<string>();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry?.chainId !== "string" || !entry.chainId) continue;
    const pair = address(entry.pairAddress, true);
    const baseMatches = address(entry.baseToken?.address)?.address === mint;
    if (!pair || pair.chain !== chain || (!baseMatches && address(entry.quoteToken?.address)?.address !== mint)) continue;
    const id = entry.chainId.toLowerCase();
    if (chain === "solana" && id !== "solana") continue;
    const network = getChartNetwork(id, chain);
    chainIds.add(network?.dex ?? id);
    if (network) pairs.push({ address: pair.address, network, baseMatches, liquidity: Number(entry.liquidity?.usd) || 0 });
  }
  pairs.sort((a, b) => b.liquidity - a.liquidity);
  return { pairs, chainIds };
}

async function geckoPools(network: ChartNetwork, mint: string, chain: Chain, status: UpstreamStatus): Promise<string[]> {
  type TokenRef = { data?: { id?: string } };
  const doc = await readJson<{ data?: { attributes?: { address?: string };
    relationships?: { base_token?: TokenRef; quote_token?: TokenRef } }[] }>(gecko + network.gecko + "/tokens/" + mint + "/pools", status);
  const matches: string[] = [];
  for (const pool of Array.isArray(doc?.data) ? doc.data : []) {
    const candidate = address(pool?.attributes?.address, true);
    if (!candidate || candidate.chain !== chain) continue;
    const ids = [pool.relationships?.base_token?.data?.id, pool.relationships?.quote_token?.data?.id].filter(Boolean);
    const prefix = network.gecko + "_";
    if (!ids.some(id => typeof id === "string" && id.startsWith(prefix) && address(id.slice(prefix.length))?.address === mint)) continue;
    if (!matches.includes(candidate.address)) matches.push(candidate.address);
    if (matches.length === 3) break;
  }
  return matches;
}

async function lookup(chain: Chain, hint: string | null, mint: string | undefined, pool: string | undefined, tf: Frame): Promise<Result> {
  const upstream = { unavailable: false };
  let network = getChartNetwork(hint, chain);
  const result: Result = { network: network?.gecko ?? null, dexNetwork: network?.dex ?? null,
    poolAddress: null, dexPoolAddress: null, tf, actualTf: null, bars: [], temporary: false };
  if (!network && hint && !/^(evm(?: network| mainnet)?|unknown)$/i.test(hint)) {
    return { ...result, note: "This market network is not supported." };
  }
  const initial = pool && network ? await readCandles(network, pool, tf, mint, upstream) : null;
  if (initial?.matches && initial.bars.length) return { ...result, poolAddress: pool!, bars: initial.bars, actualTf: tf };

  const [dexList, indexed] = await Promise.all([
    mint ? dexPairs(mint, chain, network, upstream) : { pairs: [] as Pair[], chainIds: new Set<string>() },
    mint && network ? geckoPools(network, mint, chain, upstream) : [],
  ]);

  let geckoMatches = indexed;
  if (!network && mint) {
    const exact = dexList.pairs.filter(p => p.address === pool);
    if (exact.length && new Set(exact.map(p => p.network.dex)).size === 1) network = exact[0].network;
    else if (dexList.chainIds.size === 1) network = dexList.pairs[0]?.network ?? null;
    if (network) geckoMatches = await geckoPools(network, mint, chain, upstream);
  }
  if (!network) return { ...result, temporary: upstream.unavailable, note: upstream.unavailable
    ? "Market providers are temporarily unavailable." : "The market network could not be determined for this address." };
  result.network = network.gecko;
  result.dexNetwork = network.dex;
  const scoped = dexList.pairs.filter(p => p.network.dex === network.dex);
  const indexedPools = new Set([...geckoMatches, ...scoped.map(p => p.address)]);
  result.dexPoolAddress = scoped.find(p => p.baseMatches && p.address === pool)?.address ??
    scoped.find(p => p.baseMatches)?.address ?? null;
  if (pool && initial?.matches === null && initial.bars.length && indexedPools.has(pool)) {
    return { ...result, poolAddress: pool, actualTf: tf, bars: initial.bars };
  }
  // Bound retries to three distinct markets, retain one candidate from each independent index.
  const candidates = Array.from(new Set([pool, geckoMatches[0], scoped[0]?.address, ...geckoMatches, ...scoped.map(p => p.address)]
    .filter((value): value is string => !!value))).slice(0, 3);
  const known = candidates.find(p => indexedPools.has(p));
  result.poolAddress = pool && initial?.matches ? pool : known ?? null;
  const steps: Frame[] = tf === "1h" ? [tf] : [tf, "1h"];
  for (const step of steps) {
    const alternate = candidates.filter(candidate => !(candidate === pool && step === tf && initial));
    const reads = await Promise.all(alternate.map(candidate => readCandles(network, candidate, step, mint, upstream)));
    const found = reads.findIndex((read, i) => read.bars.length > 0 && (read.matches === true ||
      (read.matches === null && indexedPools.has(alternate[i]))));
    if (found !== -1) return { ...result, poolAddress: alternate[found], actualTf: step, bars: reads[found].bars };
  }
  return { ...result, temporary: upstream.unavailable, note: upstream.unavailable
    ? "Market providers are temporarily unavailable." : "No indexed price history was available for this token and timeframe." };
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const guarded = await guardApiRoute(req, { profile: "web-tool", kind: "read" });
  if (!guarded.ok) return buildGuardErrorResponse(guarded);
  const opts = { req, policy: "web" as const, headers: guarded.rateHeaders };
  const params = req.nextUrl.searchParams;
  const mint = address(params.get("mint"));
  const pool = address(params.get("pool"), true);
  if ((params.has("mint") && !mint) || (!mint && !pool) || (pool && mint && pool.chain !== mint.chain)) {
    return corsJson({ ok: false, error: "A valid token or pool on the same chain is required." }, { ...opts, status: 400 });
  }
  const chain = (mint ?? pool)!.chain;
  const hint = params.get("network")?.trim().toLowerCase() || null;
  const raw = params.get("tf") ?? "";
  const tf: Frame = Object.prototype.hasOwnProperty.call(frames, raw) ? raw as Frame : "5m";
  // Include token orientation, requested network and requested pool, even after a fallback.
  const key = [chain, getChartNetwork(hint, chain)?.gecko ?? hint, mint?.address, pool?.address, tf].join(":");
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return corsJson({ ok: true, cached: true, ...cached.result }, opts);
  const result = await lookup(chain, hint, mint?.address, pool?.address, tf);
  if (result.bars.length) {
    if (cache.size >= 50) cache.delete(cache.keys().next().value!);
    cache.set(key, { until: Date.now() + 25_000, result });
  }
  return corsJson({ ok: true, cached: false, ...result }, opts);
}
