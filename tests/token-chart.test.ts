import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getChartNetwork } from "../src/lib/buildcheck/chart-market";
import { GET } from "../src/app/api/token-chart/route";

vi.mock("@/lib/api-guard", () => ({
  guardApiRoute: vi.fn(async () => ({ ok: true, rateHeaders: { "x-test-guard": "yes" } })),
  buildGuardErrorResponse: vi.fn(),
}));

const sol = "So11111111111111111111111111111111111111112";
const solPool = "GNGFarHeFPxxmtACQxF52YGWV5z6qC5eyG7p6LEoFx6W";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const evm = (n: number) => "0x" + n.toString(16).padStart(40, "0");
const bars = [[180, 5, 6, 4, 5.5, 250], [120, 3, 6, 2, 5, 100]];
const feed = (rows: unknown, base?: string, quote?: string) => ({
  data: { attributes: { ohlcv_list: rows } }, meta: { base: { address: base }, quote: { address: quote } },
});
const pair = (chainId: string, pairAddress: string, base: string, quote: string = evm(900)) =>
  ({ chainId, pairAddress, baseToken: { address: base }, quoteToken: { address: quote } });
const indexed = (network: string, pool: string, mint: string) => ({
  attributes: { address: pool }, relationships: { base_token: { data: { id: network + "_" + mint } } },
});
function setup(fn: (url: URL) => unknown) {
  const fetcher = vi.fn(async (url: string) => Response.json(fn(new URL(url))));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
async function query(params: Record<string, string>) {
  const res = await GET(new NextRequest("http://localhost/api/token-chart?" + new URLSearchParams(params)));
  return { status: res.status, body: await res.json(), headers: res.headers };
}
afterEach(() => vi.unstubAllGlobals());

describe("pool chart networks", () => {
  it.each([
    ["ETH", "eth", "ethereum"], ["Base", "base", "base"], ["BNB Smart Chain", "bsc", "bsc"],
    ["Robinhood L2", "robinhood", "robinhood"], ["Arbitrum One", "arbitrum", "arbitrum"],
    ["polygon_pos", "polygon_pos", "polygon"], ["Avalanche C-Chain", "avax", "avalanche"],
    ["BSC Network", "bsc", "bsc"], ["BASE Network", "base", "base"], ["ETHEREUM Network", "eth", "ethereum"],
  ])("maps %s", (input, gecko, dex) => {
    expect(getChartNetwork(input, "evm")).toEqual({ gecko, dex });
  });
  it("uses Solana for launchpad labels and does not assume Ethereum for unidentified EVM chains", () => {
    expect(getChartNetwork("pump.fun", "solana")?.dex).toBe("solana");
    expect(getChartNetwork(null, "evm")).toBeNull();
    expect(getChartNetwork("unrecognized", "evm")).toBeNull();
  });
});

describe("token chart API", () => {
  it("resolves a Solana DEX pair case-sensitively after a Gecko discovery timeout", async () => {
    const fetcher = setup(url => {
      if (url.pathname.includes("/tokens/") && url.hostname.includes("gecko")) throw new DOMException("timeout", "TimeoutError");
      if (url.hostname.includes("dexscreener")) {
        expect(url.pathname).toBe("/token-pairs/v1/solana/" + sol);
        return [pair("solana", solPool, sol, usdc)];
      }
      expect(url.pathname).toContain("/solana/pools/" + solPool + "/ohlcv/minute");
      expect(url.searchParams.get("token")).toBe(sol);
      return feed(bars, sol, usdc);
    });
    const q = await query({ mint: sol, network: "pump.fun", tf: "1m" });
    expect(q.headers.get("x-test-guard")).toBe("yes");
    expect(q.body).toMatchObject({ poolAddress: solPool, network: "solana", dexNetwork: "solana",
      dexPoolAddress: solPool, actualTf: "1m", bars: [{ time: 120 }, { time: 180 }] });
    const again = await query({ mint: sol, network: "solana", tf: "1m" });
    expect(again.body.cached).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("recovers from a stale explicit pool, ignores foreign EVM chains and unrelated tokens, preserves winning network in cache", async () => {
    const mint = evm(12), stale = evm(19), good = evm(20);
    const paths: string[] = [];
    const fetcher = setup(url => {
      paths.push(url.pathname);
      if (url.pathname.includes(stale + "/ohlcv")) throw Error("read timeout");
      if (url.hostname.includes("dexscreener")) return { pairs: [pair("ethereum", evm(18), mint), pair("base", good, mint)] };
      if (url.pathname.endsWith("/pools")) return { data: [indexed("base", evm(21), evm(99))] };
      return feed(bars, mint, evm(99));
    });
    const params = { mint, pool: stale, network: "Base" };
    const result = await query(params);
    expect(result.body).toMatchObject({ network: "base", dexNetwork: "base", poolAddress: good, actualTf: "5m", cached: false });
    expect(paths.some(p => p.includes("/networks/eth/") || p.includes("/pools/" + evm(21)))).toBe(false);
    const calls = fetcher.mock.calls.length;
    expect((await query(params)).body).toMatchObject({ cached: true, poolAddress: good, network: "base" });
    expect(fetcher).toHaveBeenCalledTimes(calls);
  });

  it("uses quote token USD history for a quote mint, strictly validates OHLCV, and reports the actual hourly fallback", async () => {
    const mint = evm(29), pool = evm(30), base = evm(31);
    setup(url => {
      if (url.hostname.includes("dexscreener")) return { pairs: [pair("bsc", pool, base, mint)] };
      if (url.pathname.endsWith("/pools")) return { data: [] };
      expect(url.searchParams.get("token")).toBe(mint);
      if (url.pathname.endsWith("/minute")) return feed([], base, mint);
      return feed([ ...bars, [180, 9, 9, 9, 9, 10], [0, 2, 3, 1, 2, 2], [121, null, 6, 3, 4, 0],
        [122, 5, 4, 2, 3, 1], [123, 3, 5, 2, 0, 5], [124, 2, 3, 1, 2, -10], [125, "Infinity", 7, 1, 6, 10] ], base, mint);
    });
    expect((await query({ mint, network: "BNB chain" })).body).toMatchObject({
      poolAddress: pool, dexPoolAddress: null, network: "bsc", tf: "5m", actualTf: "1h",
      bars: [{ time: 120, open: 3 }, { time: 180, open: 5 }],
    });
    // Same pool, different token must not reuse the quote-side cache.
    expect((await query({ mint: base, pool, network: "BNB chain" })).body.cached).toBe(false);
  });

  it("avoids wrong charts on EVM network ambiguity and resolves an explicit pair on its exact network", async () => {
    const mint = evm(32), basePool = evm(33), ethPool = evm(34);
    setup(url => url.hostname.includes("dexscreener")
      ? { pairs: [pair("ethereum", ethPool, mint), pair("base", basePool, mint)] }
      : url.pathname.endsWith("/pools") ? { data: [] } : feed(bars, mint, evm(90)));
    expect((await query({ mint })).body).toMatchObject({ network: null, dexNetwork: null, poolAddress: null, bars: [] });
    expect((await query({ mint, pool: basePool })).body).toMatchObject({ network: "base", poolAddress: basePool, actualTf: "5m" });
    expect((await query({ mint, pool: basePool, network: "unsupported-chain" })).body).toMatchObject({ network: null, poolAddress: null, bars: [] });
  });

  it("omits a stale unrelated pool from both native candles and external links", async () => {
    const mint = evm(41), pool = evm(42);
    setup(url => url.hostname.includes("dexscreener") ? { pairs: [pair("ethereum", pool, mint)] }
      : url.pathname.endsWith("/pools") ? { data: [] } : feed(bars, evm(96), evm(98)));
    expect((await query({ mint, pool, network: "base" })).body).toMatchObject({
      network: "base", poolAddress: null, dexPoolAddress: null, bars: [], actualTf: null,
    });
  });

  it("retains a verified external pair when all OHLCV reads fail", async () => {
    const mint = evm(51), pool = evm(52);
    setup(url => {
      if (url.hostname.includes("dexscreener")) return { pairs: [pair("avalanche", pool, mint)] };
      throw new DOMException("timeout", "TimeoutError");
    });
    expect((await query({ mint, network: "avax" })).body).toMatchObject({
      network: "avax", dexNetwork: "avalanche", poolAddress: pool, dexPoolAddress: pool, bars: [], actualTf: null, temporary: true,
    });
  });

  it("distinguishes index outages or rate limits from a genuine empty market response", async () => {
    const params = { mint: evm(53), network: "Ethereum Network" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("dexscreener")) throw new DOMException("timeout", "TimeoutError");
      return new Response(null, { status: 429 });
    }));
    expect((await query(params)).body).toMatchObject({ bars: [], temporary: true, poolAddress: null });
    setup(url => url.hostname.includes("dexscreener") ? { pairs: [] } : { data: [] });
    expect((await query(params)).body).toMatchObject({ bars: [], temporary: false, poolAddress: null });
  });

  it("accepts metadata-less explicit candles only after the token-specific index matches the pool", async () => {
    const mint = evm(61), pool = evm(62);
    let indexedMint = evm(63);
    setup(url => url.hostname.includes("dexscreener") ? { pairs: [] }
      : url.pathname.endsWith("/pools") ? { data: [indexed("base", pool, indexedMint)] } : feed(bars));
    expect((await query({ mint, pool, network: "base" })).body.bars).toEqual([]);
    indexedMint = mint;
    expect((await query({ mint, pool, network: "base" })).body).toMatchObject({ actualTf: "5m", bars: [{ time: 120 }, { time: 180 }] });
  });

  it("keeps an explicit pool verified by Gecko metadata even if neither index supplies candles", async () => {
    const mint = evm(71), pool = evm(72);
    setup(url => url.hostname.includes("dexscreener") ? { pairs: [] }
      : url.pathname.endsWith("/pools") ? { data: [] } : feed([], mint, evm(74)));
    expect((await query({ mint, pool, network: "base" })).body).toMatchObject({ poolAddress: pool, dexPoolAddress: null, bars: [] });
  });

  it("supports pool-only requests, while rejecting a malformed supplied mint or mismatched pool family", async () => {
    const evmPool = "0x" + "ab".repeat(32);
    const fetcher = setup(url => { expect(url.searchParams.get("token")).toBe("base"); return feed(bars); });
    expect((await query({ pool: evmPool, network: "Robinhood" })).body).toMatchObject({ network: "robinhood", actualTf: "5m", poolAddress: evmPool });
    expect((await query({ mint: "123", pool: evmPool })).status).toBe(400);
    expect((await query({ mint: sol, pool: evmPool })).status).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
