import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { incidentPublicFetch } from "./incident-public-http";
import { finalizedMainnetRpc } from "./rings-receipt";
import { validBase58 } from "./solana-incident";
import type { ActivityContext, ActivityRow, ActivitySide, Moment, WalletWindow } from "./incident-timeline";
import { historyChainIds } from "./incident-investigation";

const pageSize = 20;
const week = 7 * 86400;
const hexHash = /^0x[0-9a-f]{64}$/i;
const addressPattern = /^0x[0-9a-f]{40}$/i;
const networks = new Map<string,{label:string;explorer:string;key?:EvmChainKey}>(Object.values(EVM_CHAINS).map(c => [historyChainIds[c.key], { label: c.shortName, explorer: c.explorerUrl, key:c.key }]));
networks.set("elysium", { label: "Elysium", explorer: "https://elysiumexplore.com" });
networks.set("hyper", { label: "HyperEVM", explorer: "https://hyperevmscan.io" });
networks.set("stable", { label: "Stable", explorer: "https://stablescan.xyz" });
type Side = "before" | "after";
const rec = (v: unknown): Record<string, unknown> => typeof v === "object" && v !== null ? v as Record<string, unknown> : {};
const number = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const safeText = (v: unknown) => typeof v === "string" && /^[\w .-]{1,38}$/.test(v) ? v : "";
const same = (v: unknown, address: string) => typeof v === "string" && v.toLowerCase() === address;

export function parseWindow(body: Record<string, unknown>, now: number): WalletWindow | null {
  const family = body.family;
  if ((family !== "solana" && family !== "evm") || typeof body.address !== "string") return null;
  const address = family === "evm" ? body.address.toLowerCase() : body.address;
  if (family === "evm" ? !addressPattern.test(address) : !validBase58(address, 32)) return null;
  const moment = (value: unknown): Moment | null => {
    const m = rec(value);
    if (!number(m.time) || m.time > now + 60 || (!number(m.slot) && !(m.slot === null && family === "evm")) || typeof m.signature !== "string" ||
        (family === "evm" ? !hexHash.test(m.signature) : !validBase58(m.signature, 64))) return null;
    return { time: m.time, slot: number(m.slot) ? m.slot : null, signature: m.signature };
  };
  const first = moment(body.first), last = moment(body.last);
  if (!first || !last || first.time > last.time || (family === "solana" && first.slot! > last.slot!)) return null;
  return { address, family, first, last, label: "" };
}

type Page = { entries: unknown[]; tokens?: Record<string, unknown> };
type LoadPage = (w: WalletWindow, side: Side, cursor?: string | number) => Promise<Page>;
async function loadPage(w: WalletWindow, side: Side, cursor?: string | number): Promise<Page> {
  if (w.family === "solana") {
    const bounds = side === "before" ? { before: cursor ?? w.first.signature } : { until: w.last.signature, ...(cursor ? { before: cursor } : {}) };
    const resp = await finalizedMainnetRpc("getSignaturesForAddress", [w.address, { ...bounds, limit: pageSize, commitment: "finalized" }]);
    if (resp.error || !Array.isArray(resp.result)) throw new Error("Solana history unavailable.");
    return { entries: resp.result };
  }
  const url = new URL("https://api.rabby.io/v1/user/history_list");
  url.search = new URLSearchParams({ id: w.address, page_count: String(pageSize), start_time: String(cursor) }).toString();
  const resp = await incidentPublicFetch(url, { cache: "no-store", signal: AbortSignal.timeout(6500) });
  if (!resp.ok) throw new Error("EVM history unavailable.");
  const data = await resp.json();
  if (!Array.isArray(data?.history_list)) throw new Error("EVM history unavailable.");
  return { entries: data.history_list, tokens: rec(data.token_dict) };
}

function evmRow(w: WalletWindow, row: Record<string, unknown>, tokens: Record<string, unknown>): ActivityRow | null {
  const net = networks.get(String(row.chain));
  const tx = rec(row.tx);
  if (!net || !number(row.time_at) || typeof row.id !== "string" || !hexHash.test(row.id) || row.is_scam === true) return null;
  const sender = same(tx.from_addr, w.address), recipient = same(tx.to_addr, w.address);
  if (!sender && !recipient) return null;
  const sends = Array.isArray(row.sends) ? row.sends : [], receives = Array.isArray(row.receives) ? row.receives : [];
  const item = rec(sends[0] ?? receives[0]);
  const token = rec(tokens[String(item.token_id)]);
  const amount = typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount >= 0 ? String(item.amount) : "";
  const asset = safeText(token.symbol);
  const failed = tx.status === 0;
  const method = safeText(tx.name);
  const approval = method === "approve" || method === "setApprovalForAll" || row.cate_id === "approve";
  const activity = failed ? "Failed transaction" : sender && approval ? "Token approval activity" :
    sends.length && receives.length ? "Assets sent and received" : sends.length ? "Sent assets" :
    receives.length ? "Received assets" : sender ? "Submitted transaction" : "Received transaction";
  const detail = [!failed && amount && asset ? amount + " " + asset : "", method && "Method: " + method].filter(Boolean).join(" · ");
  return { chain: net.label, network:net.key, time: row.time_at, hash: row.id.toLowerCase(), url: net.explorer + "/tx/" + row.id, activity, detail,
    source: "Rabby index", status: failed ? "Failed" : tx.status === 1 ? "Indexed success" : "Status unavailable" };
}

async function readSide(w: WalletWindow, side: Side, now: number, load: LoadPage): Promise<ActivitySide> {
  const result: ActivitySide = { rows: [], skipped: 0, status: "available" };
  const rows = new Map<string, ActivityRow>();
  const seen = new Set<string>();
  const upper = Math.min(now, w.last.time + week);
  let cursor: number | string | undefined = w.family === "evm" ? (side === "before" ? w.first.time : upper + 1) : undefined;
  for (let page = 0; page < 2; page++) {
    let data: Page;
    try { data = await load(w, side, cursor); }
    catch { result.status = page === 0 ? "unavailable" : "partial"; break; }
    let crossed = false;
    for (const raw of data.entries) {
      const r = rec(raw);
      const solana = w.family === "solana";
      const pos = solana ? r.slot : r.time_at;
      if (!number(pos)) { result.skipped++; continue; }
      const start = solana ? w.first.slot! : w.first.time;
      const end = solana ? w.last.slot! : w.last.time;
      if (side === "after" && pos <= end) crossed = true;
      if (side === "before" ? pos >= start : pos <= end) continue;
      const id = solana ? r.signature : r.id;
      if (typeof id === "string") {
        const key = String(r.chain ?? "solana") + "/" + id;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      let row: ActivityRow | null = null;
      if (solana) {
        if (!number(r.blockTime) || typeof r.signature !== "string" || !validBase58(r.signature,64) || !("err" in r)) { result.skipped++; continue; }
        if (side === "after" && r.blockTime > upper) continue;
        row = { hash: r.signature, time: r.blockTime, slot:pos, chain: "Solana", network:"solana", url: "https://explorer.solana.com/tx/" + r.signature, activity: "Wallet referenced",
          detail: "Slot " + r.slot, status: r.err === null ? "Succeeded" : "Failed", source: "Finalized Solana RPC" };
      } else {
        if (side === "after" && pos > upper) continue;
        row = evmRow(w, r, data.tokens ?? {});
      }
      if (!row) { result.skipped++; continue; }
      if (row.hash !== w.first.signature && row.hash !== w.last.signature) rows.set(row.chain + "/" + row.hash, row);
    }
    if (data.entries.length < pageSize || crossed || (side === "before" && rows.size >= 5)) break;
    const tail = rec(data.entries.at(-1));
    // The EVM index uses second-resolution pagination. Keep the boundary second
    // in the next page and report a partial sample if it cannot advance.
    const next = w.family === "solana" ? tail.signature : number(tail.time_at) ? tail.time_at + 1 : null;
    if (page === 1 || (typeof next !== "string" && typeof next !== "number") || next === cursor) { result.status = "partial"; break; }
    cursor = next;
  }
  const ordered = [...rows.values()].sort((a,b) => (a.slot ?? a.time) - (b.slot ?? b.time) || a.hash.localeCompare(b.hash));
  result.rows = side === "before" ? ordered.slice(-5) : ordered.slice(0,5);
  return result;
}

export async function loadNeighbors(w: WalletWindow, now = Math.floor(Date.now()/1000), load = loadPage): Promise<ActivityContext> {
  const [before, after] = await Promise.all([readSide(w,"before",now,load), readSide(w,"after",now,load)]);
  return { before, after, asOf: now };
}
