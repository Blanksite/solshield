import { NextResponse } from "next/server";
import { traceMoney } from "@/lib/money-trail-sources";
import { readEvidence } from "@/lib/drain-evidence";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
/** Only on this test branch. Never merge. */
export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "Not here." }, { status: 404 });
  const find = new URL(request.url).searchParams.get("find");
  if (find) {
    const url = find === "base" ? "https://mainnet.base.org" : find === "bsc" ? "https://bsc-dataseed.binance.org" : "https://ethereum-rpc.publicnode.com", back = Number(new URL(request.url).searchParams.get("back") ?? 40);
    const ask = async (method: string, params: unknown[]) => (await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(9000) })).json()).result;
    const last = Number(await ask("eth_blockNumber", [])), out: string[] = [];
    const blocks = await Promise.all(Array.from({ length: 24 }, (_, i) => ask("eth_getBlockByNumber", ["0x" + (last - back - i).toString(16), true]).catch(() => null)));
    for (const b of blocks) for (const t of (b?.transactions ?? []) as { hash: string; from: string; to: string; input: string }[]) {
      const d = t.input?.toLowerCase() ?? "", me = t.from.slice(2).toLowerCase();
      if (d.startsWith("0x23b872dd") && d.slice(34, 74) !== me) out.push("transferFrom " + t.hash);
      else if (/d505accf|2b67b570|30f28b7a|2a2d80d1/.test(d) && !d.includes(me) && !["0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45"].includes(t.to)) out.push("signed " + d.slice(0, 10) + " " + t.hash);
    }
    return NextResponse.json({ blocks: blocks.filter(Boolean).length, out: out.slice(0, 40) });
  }
  const cause = new URL(request.url).searchParams.get("cause");
  if (cause) { const t = Date.now(); try { return NextResponse.json({ evidence: await readEvidence(cause), ms: Date.now() - t }); } catch (e) { return NextResponse.json({ error: String(e), ms: Date.now() - t }); } }
  const probe = new URL(request.url).searchParams.get("probe");
  if (probe) {
    const NODES: Record<string, string[]> = {
      eth: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://rpc.mevblocker.io", "https://1rpc.io/eth", "https://cloudflare-eth.com", "https://eth.merkle.io", "https://rpc.flashbots.net", "https://eth.blockscout.com/api/eth-rpc", "https://ethereum.public.blockpi.network/v1/rpc/public", "https://eth-mainnet.public.blastapi.io", "https://api.zan.top/eth-mainnet", "https://endpoints.omniatech.io/v1/eth/mainnet/public", "https://eth.api.onfinality.io/public", "https://rpc.ankr.com/eth", "https://gateway.tenderly.co/public/mainnet", "https://mainnet.gateway.tenderly.co", "https://ethereum.rpc.subquery.network/public"],
      base: ["https://mainnet.base.org", "https://base.drpc.org", "https://1rpc.io/base", "https://base.blockscout.com/api/eth-rpc", "https://base.gateway.tenderly.co", "https://gateway.tenderly.co/public/base", "https://base.api.onfinality.io/public", "https://base-mainnet.public.blastapi.io", "https://base.lava.build"],
      bsc: ["https://bsc-dataseed.binance.org", "https://bsc-dataseed1.defibit.io", "https://bsc.drpc.org", "https://1rpc.io/bnb", "https://bsc.blockpi.network/v1/rpc/public", "https://bnb.api.onfinality.io/public", "https://bsc-mainnet.public.blastapi.io", "https://binance.llamarpc.com", "https://bsc.rpc.blxrbdn.com", "https://rpc-bsc.48.club"],
    };
    const [chain, hash] = probe.split(",");
    return NextResponse.json(await Promise.all((NODES[chain] ?? []).map(async url => {
      const t = Date.now();
      const ask = async (method: string) => { try { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [hash] }), signal: AbortSignal.timeout(6000) }); const b = await r.json().catch(() => null); return `${r.status} ${b?.result ? "found" : JSON.stringify(b?.error ?? b).slice(0, 90)}`; } catch (e) { return String(e).slice(0, 60); } };
      return [url, await ask("eth_getTransactionByHash"), await ask("eth_getTransactionReceipt"), Date.now() - t];
    })));
  }
  const pick = new URL(request.url).searchParams.get("pick");
  if (pick) {
    const P: Record<string, [string, string, number, number]> = { arbitrum: ["https://arb1.arbitrum.io/rpc", "0xaf88d065e77c8cc2239327c5edb3a432268e5831", 700_000, 60], optimism: ["https://mainnet.optimism.io", "0x0b2c639c533813f4aa9d7837caf62653d097ff85", 90_000, 60], polygon: ["https://polygon-bor-rpc.publicnode.com", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", 90_000, 20], base: ["https://base-rpc.publicnode.com", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", 90_000, 8] };
    const [url, address, back, span] = P[pick];
    const ask = async (method: string, params: unknown[]) => (await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
    const last = Number(await ask("eth_blockNumber", []));
    const logs = await ask("eth_getLogs", [{ address, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"], fromBlock: "0x" + (last - back).toString(16), toBlock: "0x" + (last - back + span).toString(16) }]) as { transactionHash: string; data: string }[];
    const count = new Map<string, number>(); for (const l of logs) count.set(l.transactionHash, (count.get(l.transactionHash) ?? 0) + 1);
    return NextResponse.json(logs.filter(l => count.get(l.transactionHash) === 1).map(l => [l.transactionHash, Number(BigInt(l.data)) / 1e6]).filter(l => Number(l[1]) > 300).slice(0, 12));
  }
  const wide = new URL(request.url).searchParams.get("wide");
  if (wide) {
    const topic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", wallet = "0x000000000000000000000000ecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece";
    const SETS: Record<string, { token: string; month: number; urls: string[] }> = {
      bsc: { token: "0x55d398326f99059ff775485246999027b3197955", month: 5_700_000, urls: ["https://bsc-rpc.publicnode.com", "https://rpc-bsc.48.club", "https://0.48.club", "https://bsc.rpc.blxrbdn.com", "https://1rpc.io/bnb", "https://bsc.meowrpc.com", "https://bnb.rpc.subquery.network/public", "https://bnb.api.onfinality.io/public", "https://public-bsc.nownodes.io", "https://bsc-pokt.nodies.app", "https://bsc-dataseed.bnbchain.org", "https://bsc-dataseed1.ninicoin.io", "https://api.zan.top/bsc-mainnet", "https://bsc.drpc.org", "https://gateway.tenderly.co/public/bsc", "https://bsc.gateway.tenderly.co", "https://rpc.owlracle.info/bsc/70d38ce1826c4a60bb2a8e05a6c8b20f", "https://bsc.therpc.io", "https://binance.nodereal.io", "https://bsc.blockrazor.xyz", "https://bsc-mainnet.rpcfast.com", "https://bsc-mainnet.gateway.tatum.io", "https://api-bsc-mainnet-full.n.dwellir.com/public", "https://bsc-public.nodies.app"] },
      arbitrum: { token: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", month: 10_300_000, urls: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc", "https://arbitrum.drpc.org", "https://1rpc.io/arb", "https://gateway.tenderly.co/public/arbitrum", "https://arbitrum.gateway.tenderly.co", "https://arbitrum.meowrpc.com", "https://arb-pokt.nodies.app"] },
      optimism: { token: "0x0b2c639c533813f4aa9d7837caf62653d097ff85", month: 1_300_000, urls: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io", "https://optimism.drpc.org", "https://1rpc.io/op", "https://gateway.tenderly.co/public/optimism", "https://optimism.gateway.tenderly.co", "https://op-pokt.nodies.app"] },
      polygon: { token: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", month: 1_290_000, urls: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org", "https://1rpc.io/matic", "https://gateway.tenderly.co/public/polygon", "https://polygon.gateway.tenderly.co", "https://polygon-public.nodies.app", "https://polygon.api.onfinality.io/public", "https://polygon-mainnet.gateway.tatum.io", "https://rpc-mainnet.matic.quiknode.pro", "https://polygon.rpc.subquery.network/public"] },
      robinhood: { token: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", month: 1_000_000, urls: ["https://rpc.mainnet.chain.robinhood.com"] },
    };
    const set = SETS[wide]; if (!set) return NextResponse.json({ error: "no" });
    const ask = async (url: string, method: string, params: unknown[]) => { const t = Date.now(); try { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(9000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); const text = await r.text(); let b: { result?: unknown; error?: unknown } | null = null; try { b = JSON.parse(text); } catch { /* not json */ } return { status: r.status, result: b?.result, error: JSON.stringify(b?.error ?? text).slice(0, 90), ms: Date.now() - t }; } catch (e) { return { status: 0, result: undefined, error: String(e).slice(0, 60), ms: Date.now() - t }; } };
    return NextResponse.json(await Promise.all(set.urls.map(async url => {
      const head = await ask(url, "eth_blockNumber", []), last = typeof head.result === "string" ? Number(head.result) : 0;
      if (!last) return `${url.slice(8)} head ${head.status} ${head.error}`;
      const out = [url.slice(8), String(last)];
      for (const [name, back] of [["new", 60_000], ["old", set.month]] as const) for (const span of [2_000, 9_900, 45_000]) {
        const from = last - back, r = await ask(url, "eth_getLogs", [{ address: set.token, topics: [topic, wallet], fromBlock: "0x" + from.toString(16), toBlock: "0x" + (from + span).toString(16) }]);
        out.push(`${name}${span}:${Array.isArray(r.result) ? "OK" + r.result.length : r.status + " " + r.error} ${r.ms}ms`);
      }
      return out.join(" | ");
    })));
  }
  if (new URL(request.url).searchParams.get("logs")) {
    const topic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", wallet = "0x000000000000000000000000ecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece";
    const cases: [string, string, number][] = [];
    for (const span of [9_000, 45_000, 200_000, 1_000_000]) {
      for (const url of ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://gateway.tenderly.co/public/mainnet", "https://eth-mainnet.public.blastapi.io", "https://rpc.mevblocker.io", "https://cloudflare-eth.com"]) cases.push([url, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48,26513130", span]);
      for (const url of ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.drpc.org", "https://gateway.tenderly.co/public/base", "https://base-mainnet.public.blastapi.io"]) cases.push([url, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913,63354700", span]);
      for (const url of ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org", "https://bsc.drpc.org", "https://bsc-mainnet.public.blastapi.io", "https://gateway.tenderly.co/public/bsc"]) cases.push([url, "0x55d398326f99059ff775485246999027b3197955,136213500", span]);
    }
    return NextResponse.json(await Promise.all(cases.map(async ([url, what, span]) => {
      const [address, from] = what.split(","), t = Date.now();
      try {
        const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(9000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ address, topics: [topic, wallet], fromBlock: "0x" + Number(from).toString(16), toBlock: "0x" + (Number(from) + span).toString(16) }] }) });
        const b = await r.json().catch(() => null);
        return `${span} ${url.slice(8, 50)} ${r.status} ${Array.isArray(b?.result) ? "logs " + b.result.length : JSON.stringify(b?.error ?? b).slice(0, 110)} ${Date.now() - t}ms`;
      } catch (e) { return `${span} ${url.slice(8, 50)} ${String(e).slice(0, 50)}`; }
    })));
  }
  const id = new URL(request.url).searchParams.get("id") ?? "", log: string[] = [], began = Date.now(), real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input), t = Date.now();
    if (request.url.includes("norabby") && url.includes("rabby")) return new Response("{}", { status: 429 });
    try { const response = await real(input, init); log.push(`${response.status} ${Date.now() - t}ms ${url.slice(0, 150)}`); return response; }
    catch (error) { log.push(`ERR ${Date.now() - t}ms ${url.slice(0, 150)} ${String(error).slice(0, 60)}`); throw error; }
  };
  const events: unknown[] = [];
  try { for await (const event of traceMoney(id, began + 50_000)) events.push({ at: Date.now() - began, ...event }); }
  catch (error) { events.push({ error: String(error) }); }
  finally { globalThis.fetch = real; }
  return NextResponse.json({ ms: Date.now() - began, events, log });
}
