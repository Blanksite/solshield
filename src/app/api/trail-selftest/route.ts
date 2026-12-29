import { NextResponse } from "next/server";
import { traceMoney } from "@/lib/money-trail-sources";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
/** Only on this test branch. Never merge. */
export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "Not here." }, { status: 404 });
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
    try { const response = await real(input, init); log.push(`${response.status} ${Date.now() - t}ms ${url.slice(0, 150)}`); return response; }
    catch (error) { log.push(`ERR ${Date.now() - t}ms ${url.slice(0, 150)} ${String(error).slice(0, 60)}`); throw error; }
  };
  const events: unknown[] = [];
  try { for await (const event of traceMoney(id, began + 50_000)) events.push({ at: Date.now() - began, ...event }); }
  catch (error) { events.push({ error: String(error) }); }
  finally { globalThis.fetch = real; }
  return NextResponse.json({ ms: Date.now() - began, events, log });
}
