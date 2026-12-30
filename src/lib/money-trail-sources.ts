import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { loadEvmIncident, receiptRpc } from "./evm-incident";
import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { asRecord, bridgeJson, evmAddress, readBridgeReceipt } from "./incident-bridge-evidence";
import { hasCctpBurn, matchCctp } from "./incident-cctp-trace";
import { historyChainIds } from "./incident-investigation";
import { matchNearIntents } from "./incident-near-trace";
import { incidentPublicFetch } from "./incident-public-http";
import { hasRelayDeposit, matchRelayBridge, RELAY_SOLANA_CHAIN_ID } from "./incident-relay-trace";
import { isTraceNetwork } from "./incident-trace-types";
import { knownPlace, placeFromProject, SOLANA_BRIDGES } from "./known-places";
import { readNearStatus } from "./near-intents-solana";
import { findStart, followMoney, keeper, leavers, type Arrival, type Beyond, type Coin, type Holding, type Outflow, type TrailNetwork, type TrailSource } from "./money-trail";
import { loadReport, solanaNames } from "./read-transaction";
import { finalizedMainnetRpc } from "./rings-receipt";
import { analyzeIncident, loadIncidentTransaction } from "./solana-incident";
import type { TrailEvent } from "./terminal-trail";
import type { IncidentReport } from "./wallet-incident";

/* Public records the trail is read from. Each source answers the same few questions. */

export const HOUR = 3600;
/** Look close to the arrival first. Stolen money usually moves within hours. */
const SPANS = [6 * HOUR, 48 * HOUR, 14 * 24 * HOUR, 90 * 24 * HOUR];
const wait = (time: number) => new Promise(resolve => setTimeout(resolve, time));

/** When the index told us to slow down, leave it alone for a while and use the nodes. */
const REST = 60_000;
let resting = 0;

export async function getJson(url: string): Promise<Record<string, unknown>> {
  for (let attempt = 0; ; attempt++) {
    const response = await incidentPublicFetch(url, { cache: "no-store", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
    if (response.ok) return asRecord(await response.json());
    if (response.status === 429) resting = Date.now() + REST;
    if (response.status !== 429 || attempt) throw new Error("Public index unavailable: " + response.status);
    await wait(1_500);
  }
}
/* Pages that run from new to old */

/** `oldest` is the last row of the page, also when that row says nothing about this coin. */
export interface Page<T> { items: T[]; more: boolean; oldest: number | null }
type Dated = { hash: string; time: number | null; amount: number };

/** Everything after a moment, oldest first, from an index that only reads backwards in time. */
export async function scanAfter<T extends Dated>(load: (until: number | null) => Promise<Page<T>>, after: { hash: string; time: number; amount: number }): Promise<{ list: T[]; busy: boolean }> {
  // Fast networks can pass money on within the same second.
  const isAfter = (item: T) => (item.time ?? 0) >= after.time && item.hash !== after.hash;
  const reached = (page: Page<T>) => !page.more || page.oldest === null || page.oldest < after.time;
  const order = (items: T[]) => [...new Map(items.filter(isAfter).map(item => [item.hash, item])).values()].sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  const newest = await load(null);
  if (reached(newest)) return { list: order(newest.items), busy: false };
  for (const span of SPANS) {
    if (after.time + span >= newest.oldest!) break;
    let page = await load(after.time + span);
    const items = [...page.items];
    for (let extra = 0; extra < 3 && !reached(page); extra++) {
      page = await load(page.oldest! + 1);
      items.push(...page.items);
    }
    if (!reached(page)) return { list: order(items), busy: true };
    const list = order(items);
    if (list.some(item => item.amount >= after.amount * 0.01)) return { list, busy: false };
  }
  // What is left lies between the last look and the newest page.
  const items = [...newest.items];
  let page = newest;
  for (let extra = 0; extra < 3 && !reached(page); extra++) {
    page = await load(page.oldest! + 1);
    items.push(...page.items);
  }
  return { list: order(items), busy: !reached(page) };
}

/* Rabby: reads every network, knows exchange addresses, and shows what a wallet got back in the same row */

type RabbyItem = Outflow & { method: string; back: { coin: Coin; amount: number } | null };

function rabbyRows(data: Record<string, unknown>, from: Holding, chain: string, native: string): RabbyItem[] {
  const tokens = asRecord(data.token_dict), exchanges = asRecord(data.cex_dict), projects = asRecord(data.project_dict);
  const own = (id: unknown) => id === chain ? null : evmAddress(id);
  const moves = (value: unknown, side: "to_addr" | "from_addr") => (Array.isArray(value) ? value : []).map(asRecord)
    .map(row => ({ token: row.token_id, id: own(row.token_id), other: evmAddress(row[side]), amount: typeof row.amount === "number" && row.amount > 0 ? row.amount : 0, price: Number(row.price ?? 0) }));
  return (Array.isArray(data.history_list) ? data.history_list : []).flatMap((entry): RabbyItem[] => {
    const row = asRecord(entry), tx = asRecord(row.tx);
    if (row.is_scam === true || tx.status === 0 || typeof row.id !== "string" || typeof row.time_at !== "number") return [];
    const sent = moves(row.sends, "to_addr").filter(item => (item.token === chain ? null : item.id) === from.coin.id && item.amount > 0 && (item.id || item.token === chain));
    const main = sent.sort((a, b) => b.amount - a.amount)[0];
    const base = { hash: row.id.toLowerCase(), block: 0, time: Math.floor(row.time_at) };
    if (!main?.other) return [];
    const got = moves(row.receives, "from_addr").filter(item => item.amount > 0 && item.id !== from.coin.id).sort((a, b) => b.price * b.amount - a.price * a.amount || b.amount - a.amount)[0];
    const exchange = asRecord(exchanges[main.other]).name, project = asRecord(projects[String(row.project_id)]).name;
    return [{
      ...base, to: main.other, amount: sent.reduce((sum, item) => sum + item.amount, 0), method: typeof tx.name === "string" ? tx.name : "",
      place: knownPlace(main.other) ?? (typeof exchange === "string" ? { kind: "exchange", name: exchange } : typeof project === "string" ? placeFromProject(String(row.project_id), project) : null),
      contract: typeof project === "string",
      back: got ? { coin: got.token === chain ? { id: null, symbol: native } : { id: got.id, symbol: String(asRecord(tokens[String(got.token)]).symbol ?? "unnamed token") }, amount: got.amount } : null,
    }];
  });
}

/* Public nodes: a second way to find token transfers when the index is busy */

const LOG_NODES: Partial<Record<EvmChainKey, { url: string; blocks: number }>> = {
  ethereum: { url: "https://rpc.mevblocker.io", blocks: 9_900 }, base: { url: "https://base-rpc.publicnode.com", blocks: 45_000 },
  arbitrum: { url: "https://arb1.arbitrum.io/rpc", blocks: 45_000 }, optimism: { url: "https://mainnet.optimism.io", blocks: 9_900 },
  polygon: { url: "https://polygon-bor-rpc.publicnode.com", blocks: 9_900 }, robinhood: { url: "https://rpc.mainnet.chain.robinhood.com", blocks: 45_000 },
};
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const hexNumber = (value: unknown) => typeof value === "string" && /^0x[0-9a-f]{1,13}$/i.test(value) ? Number(value) : null;

async function logOutflows(network: EvmChainKey, from: Holding, decimals: number, isContract: (address: string) => Promise<boolean>): Promise<{ list: Outflow[]; busy: boolean }> {
  const node = LOG_NODES[network], urls = EVM_CHAINS[network].rpcUrls;
  if (!node || !from.coin.id) throw new Error("No second source for this coin");
  const [head, sent] = await Promise.all([receiptRpc<string>(urls, "eth_blockNumber", []), from.block ? null : receiptRpc<{ blockNumber?: string }>(urls, "eth_getTransactionByHash", [from.hash])]);
  const last = hexNumber(head), first = (from.block || hexNumber(sent?.blockNumber) || 0) + 1;
  if (last === null || first < 2) throw new Error("Block unknown");
  const topic = "0x" + from.wallet.slice(2).padStart(64, "0"), found: Outflow[] = [];
  for (let round = 0, at = first; at <= last; round++) {
    if (round === 5) throw new Error("Too far back");
    const parts = await Promise.all(Array.from({ length: 5 }, (_, index) => at + index * node.blocks).filter(block => block <= last).map(async block => {
      const range = [{ address: from.coin.id, topics: [TRANSFER, topic], fromBlock: "0x" + block.toString(16), toBlock: "0x" + Math.min(last, block + node.blocks - 1).toString(16) }];
      const read = (timeoutMs: number) => receiptRpc<unknown[]>([node.url], "eth_getLogs", range, { timeoutMs }).catch(() => null);
      const logs = await read(3_000) ?? await read(3_000) ?? await read(7_000);
      if (!Array.isArray(logs)) throw new Error("Logs unavailable");
      return logs;
    }));
    for (const entry of parts.flat()) {
      const log = asRecord(entry), topics = Array.isArray(log.topics) ? log.topics : [], to = typeof topics[2] === "string" ? evmAddress("0x" + topics[2].slice(-40)) : null;
      const amount = typeof log.data === "string" && /^0x[0-9a-f]{64}$/i.test(log.data) ? Number(BigInt(log.data)) / 10 ** decimals : 0;
      if (to && amount > 0 && typeof log.transactionHash === "string") found.push({ hash: log.transactionHash.toLowerCase(), block: hexNumber(log.blockNumber) ?? 0, time: hexNumber(log.blockTimestamp), to, amount, place: knownPlace(to), contract: false });
    }
    if (found.length > 150) return { list: found, busy: true };
    if (found.some(item => item.amount >= from.amount * 0.01)) break;
    at += 5 * node.blocks;
  }
  const list = found.sort((a, b) => a.block - b.block).slice(0, 12);
  await Promise.all(list.map(async item => {
    item.contract = !item.place && await isContract(item.to);
    item.time ??= hexNumber((await receiptRpc<{ timestamp?: string }>(urls, "eth_getBlockByNumber", ["0x" + item.block.toString(16), false]))?.timestamp);
  }));
  return { list, busy: false };
}

/* Everything we need to know about the EVM networks */

function evmSource(network: EvmChainKey): TrailSource {
  const chain = EVM_CHAINS[network], rabby = historyChainIds[network];
  const rows = new Map<string, RabbyItem>();
  // One wallet can hold the money in several coins, one after the other.
  const pages = new Map<string, Promise<Record<string, unknown>>>();
  const page = (query: string) => {
    const known = pages.get(query) ?? getJson("https://api.rabby.io/v1/user/history_list?" + query);
    pages.set(query, known);
    return known;
  };
  const code = new Map<string, Promise<boolean>>();
  const isContract = (address: string) => {
    const known = code.get(address) ?? receiptRpc<string>(chain.rpcUrls, "eth_getCode", [address, "latest"], { timeoutMs: 4_000 })
      // A normal wallet with a helper contract attached (EIP-7702) is still a wallet.
      .then(value => typeof value === "string" && value.length > 2 && !value.toLowerCase().startsWith("0xef0100"), () => false);
    code.set(address, known);
    return known;
  };
  const read = (to: string, data: string) => receiptRpc<string>(chain.rpcUrls, "eth_call", [{ to, data }, "latest"]).then(value => value && /^0x[0-9a-f]{1,64}$/i.test(value) ? BigInt(value) : null);
  const decimalsOf = async (token: string) => {
    const known = chain.canonicalTokens.find(item => item.address.toLowerCase() === token)?.decimals ?? Number(await read(token, "0x313ce567") ?? NaN);
    if (!Number.isInteger(known) || known > 36) throw new Error("Unknown token size");
    return known;
  };
  async function fromIndex(from: Holding) {
    const { list, busy } = await scanAfter<RabbyItem>(async until => {
      const data = await page(new URLSearchParams({ id: from.wallet, chain_id: rabby, page_count: "20", ...(until ? { start_time: String(until) } : {}) }).toString());
      const items = rabbyRows(data, from, rabby, chain.nativeSymbol), all = Array.isArray(data.history_list) ? data.history_list : [];
      for (const item of items) rows.set(item.hash, item);
      const oldest = asRecord(all.at(-1)).time_at;
      return { items, more: all.length >= 20, oldest: typeof oldest === "number" ? Math.floor(oldest) : null };
    }, { hash: from.hash, time: from.time ?? 0, amount: from.amount });
    return { busy, list: await Promise.all(list.map(async item => ({ ...item, contract: item.contract || (!item.place && item.method !== "" && item.method !== "transfer" && await isContract(item.to)) }))) };
  }
  return {
    isContract: (_, address) => isContract(address),
    async outflows(from) {
      const fromNodes = async (token: string) => logOutflows(network, from, await decimalsOf(token), isContract);
      const token = LOG_NODES[network] ? from.coin.id : null;
      if (token && Date.now() < resting) return fromNodes(token);
      try { return await fromIndex(from); }
      catch (error) { if (token) return fromNodes(token); throw error; }
    },
    async received(from, out) {
      const row = rows.get(out.hash);
      if (row) return row.back;
      // Without the index: read the transaction itself. Some apps take money in with an ordinary wallet, so that says nothing.
      const report = await loadEvmIncident(out.hash, chain, from.wallet);
      const got = report?.transfers.filter(item => item.destination === from.wallet && item.mint !== from.coin.id && item.tokenId === undefined && Number(item.unit === "base units" ? item.currentTokenAmount : item.amount) > 0)
        .sort((a, b) => Number(b.tokenLabelSource === "registry") - Number(a.tokenLabelSource === "registry"))[0];
      return got ? { coin: { id: got.mint, symbol: got.tokenSymbol ?? "unnamed token" }, amount: Number(got.unit === "base units" ? got.currentTokenAmount : got.amount) } : null;
    },
    crossed: (from, out) => crossedEvm(network, from, out),
    async balance({ wallet, coin }) {
      if (!coin.id) {
        const raw = await receiptRpc<string>(chain.rpcUrls, "eth_getBalance", [wallet, "latest"]);
        return raw && /^0x[0-9a-f]{1,64}$/i.test(raw) ? Number(BigInt(raw)) / 1e18 : null;
      }
      const [raw, decimals] = await Promise.all([read(coin.id, "0x70a08231" + wallet.slice(2).padStart(64, "0")), decimalsOf(coin.id)]);
      return raw === null ? null : Number(raw) / 10 ** decimals;
    },
  };
}

async function crossedEvm(network: EvmChainKey, from: Holding, out: Outflow): Promise<Arrival | null> {
  if (!isTraceNetwork(network)) return null;
  const receipt = await readBridgeReceipt(network, out.hash);
  if (!receipt) return null;
  const moved = receipt.transfers.filter(item => item.from === from.wallet && item.token === from.coin.id).sort((a, b) => a.amount < b.amount ? 1 : -1)[0];
  const paths = hasRelayDeposit(receipt) ? await matchRelayBridge(receipt)
    : !moved ? [] : hasCctpBurn(receipt) ? await matchCctp(receipt, moved, readBridgeReceipt, bridgeJson) : await matchNearIntents(receipt, from.wallet, moved, readBridgeReceipt, bridgeJson);
  const path = paths.find(item => item.arrival), arrival = path?.arrival;
  if (!path || !arrival) return null;
  const via = path.title.split(" · ")[0].replace(/ V2$| Protocol$/, "");
  const target = Object.values(EVM_CHAINS).find(chain => chain.chainId === arrival.chainId);
  const report = target ? await loadEvmIncident(arrival.hash.toLowerCase(), target, null) : arrival.chainId === RELAY_SOLANA_CHAIN_ID ? (await loadReport(arrival.hash))?.report : null;
  if (!report || report.status !== "success" || report.slot === null) return null;
  const wallet = target ? arrival.recipient.toLowerCase() : arrival.recipient;
  const got = report.transfers.filter(item => (item.destinationOwner ?? item.destination) === wallet && Number(item.amount) > 0).sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  if (!got) return null;
  const names = target ? new Map<string, string>() : await solanaNames(got.mint ? [got.mint] : []);
  return {
    via, network: target?.key ?? "solana", wallet, hash: report.signature, block: report.slot, time: report.time, amount: Number(got.unit === "base units" ? got.currentTokenAmount ?? NaN : got.amount),
    coin: { id: got.mint, symbol: got.mint ? names.get(got.mint) ?? got.tokenSymbol ?? "unnamed token" : report.nativeSymbol, ...(target ? {} : { account: got.destination }) },
  };
}

/* Solana */

const WRAPPED_SOL = "So11111111111111111111111111111111111111112";
export async function solanaRpc(method: string, params: unknown[]): Promise<unknown> {
  try {
    const response = await finalizedMainnetRpc(method, params);
    if (!response.error) return response.result;
  } catch { /* Ask the public node instead. */ }
  const response = await fetch("https://solana-rpc.publicnode.com", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(7_000),
  });
  const body = await response.json();
  if (!response.ok || body?.error) throw new Error("Solana node unavailable");
  return body.result;
}
/** Where the money came out, when it went to a deposit address of NEAR Intents. */
async function crossedSolana(from: Holding, out: Outflow): Promise<Arrival | Beyond | null> {
  if (out.contract || (out.place && out.place.kind !== "reported")) return null;
  const url = new URL("https://1click.chaindefuser.com/v0/status");
  url.searchParams.set("depositAddress", out.to);
  const found = readNearStatus(await bridgeJson(url), { to: out.to, hash: out.hash, amount: out.amount }), via = "NEAR Intents";
  if (!found) return null;
  const chain = found.network && EVM_CHAINS[found.network], report = chain && found.hash ? await loadEvmIncident(found.hash.toLowerCase(), chain, null).catch(() => null) : null;
  const got = report?.transfers.filter(item => item.destination === found.recipient && item.tokenId === undefined && Number(item.unit === "base units" ? item.currentTokenAmount : item.amount) > 0)
    .sort((a, b) => Number(b.unit === "base units" ? b.currentTokenAmount : b.amount) - Number(a.unit === "base units" ? a.currentTokenAmount : a.amount))[0];
  // Public nodes don't show coins that a contract pays out, but then their own record has the amount.
  const coin = got ? { id: got.mint, symbol: got.mint ? got.tokenSymbol ?? "unnamed token" : chain!.nativeSymbol } : found.symbol ? { id: null, symbol: found.symbol } : null;
  if (!found.network || !report || report.status !== "success" || report.slot === null || !coin) return { via, beyond: found.name, to: found.recipient, got: coin ? { amount: found.amount, symbol: coin.symbol } : null };
  return { via, network: found.network, wallet: found.recipient, hash: report.signature, block: report.slot, time: report.time, amount: found.amount, coin };
}
const onCurve = (address: string) => { try { return PublicKey.isOnCurve(new PublicKey(address).toBytes()); } catch { return true; } };

interface SolanaFlow { out: Outflow | null; back: { mint: string | null; amount: number; account?: string } | null }

/** What one transaction did to one coin of one wallet. */
export function solanaFlow(report: IncidentReport, programs: string[], from: Pick<Holding, "wallet" | "coin">): SolanaFlow {
  const { wallet, coin } = from, native = coin.id === null || coin.id === WRAPPED_SOL;
  const ownAccounts = new Set(report.balances.filter(item => item.owner === wallet).map(item => item.account));
  for (const item of report.transfers) {
    if (item.sourceOwner === wallet) ownAccounts.add(item.source);
    if (item.destinationOwner === wallet) ownAccounts.add(item.destination);
  }
  const mine = (item: IncidentReport["transfers"][number]) => item.source === wallet || item.sourceOwner === wallet || (!!coin.account && item.source === coin.account);
  const moves = report.transfers.filter(item => mine(item) && (native ? item.mint === null || item.mint === WRAPPED_SOL : item.mint === coin.id) &&
    item.destination !== wallet && item.destinationOwner !== wallet && !ownAccounts.has(item.destination) && Number(item.amount) > 0);
  const amount = moves.reduce((sum, item) => sum + Number(item.amount), 0);
  const first = moves.sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  // One coin can come back when another one leaves: that's a trade.
  const gains = new Map<string, { amount: number; account: string }>();
  for (const item of report.balances) {
    const delta = Number(item.delta);
    if (item.mint && item.owner === wallet && item.mint !== coin.id && !(native && item.mint === WRAPPED_SOL) && delta > 0) gains.set(item.mint, { amount: (gains.get(item.mint)?.amount ?? 0) + delta, account: item.account });
  }
  const sol = report.balances.filter(item => item.mint === null && item.account === wallet).reduce((sum, item) => sum + Number(item.delta), 0) + (report.feePayer === wallet ? Number(report.fee ?? 0) : 0);
  const token = [...gains].sort((a, b) => b[1].amount - a[1].amount)[0];
  const back = token ? { mint: token[0], ...token[1] } : !native && sol > 0.003 ? { mint: null, amount: sol } : null;
  if (!first || (native && amount < 0.003)) return { out: null, back: null };
  const last = back ? first : keeper(report, first), to = last.destinationOwner ?? last.destination;
  const bridge = programs.map(program => SOLANA_BRIDGES[program]).find(Boolean);
  return { back, out: {
    hash: report.signature, block: report.slot ?? 0, time: report.time, to, amount, place: knownPlace(to) ?? (bridge && !back ? { kind: "bridge", name: bridge } : null), contract: !onCurve(to), account: last.asset === "token" ? last.destination : undefined,
  } };
}

export const programsOf = (transaction: ParsedTransactionWithMeta) => transaction.transaction.message.instructions.map(item => item.programId.toBase58());

function solanaSource(): TrailSource {
  const back = new Map<string, SolanaFlow["back"]>();
  return {
    isContract: async (_, address) => !onCurve(address),
    async outflows(from) {
      const account = from.coin.id ? from.coin.account ?? from.wallet : from.wallet;
      const rows: { signature: string; time: number | null }[] = [];
      let before: string | undefined, full = true;
      for (let page = 0; page < 3 && full; page++) {
        const result = await solanaRpc("getSignaturesForAddress", [account, { commitment: "finalized", until: from.hash, limit: 1000, ...(before ? { before } : {}) }]);
        const list = (Array.isArray(result) ? result : []).map(asRecord);
        rows.push(...list.filter(row => row.err === null && typeof row.signature === "string").map(row => ({ signature: String(row.signature), time: typeof row.blockTime === "number" ? row.blockTime : null })));
        full = list.length >= 1000;
        before = list.at(-1)?.signature as string | undefined;
      }
      if (full) return { list: [], busy: true };
      const next = rows.reverse(), early = next.filter(row => row.time !== null && from.time !== null && row.time < from.time + 6 * HOUR).length;
      if (early > 150) return { list: [], busy: true };
      const list: Outflow[] = [];
      let sum = 0, read = 0;
      for (; read < Math.min(next.length, 24) && sum < from.amount * 0.9; read += 4) {
        const batch = await Promise.all(next.slice(read, read + 4).map(async row => {
          const transaction = await loadIncidentTransaction(row.signature);
          return transaction ? solanaFlow(analyzeIncident(row.signature, transaction, from.wallet), programsOf(transaction), from) : null;
        }));
        for (const flow of batch) if (flow?.out) {
          back.set(flow.out.hash, flow.back);
          list.push(flow.out);
          if (flow.out.amount >= from.amount * 0.01) sum += flow.out.amount;
        }
      }
      return { list, busy: !sum && read < next.length };
    },
    async received(_, out) {
      const got = back.get(out.hash);
      if (!got) return null;
      const names = got.mint ? await solanaNames([got.mint]) : null;
      return { amount: got.amount, coin: got.mint ? { id: got.mint, symbol: names?.get(got.mint) ?? "unnamed token", account: got.account } : { id: null, symbol: "SOL" } };
    },
    crossed: crossedSolana,
    async balance({ wallet, coin }) {
      if (!coin.id) { const result = asRecord(await solanaRpc("getBalance", [wallet, { commitment: "finalized" }])); return typeof result.value === "number" ? result.value / 1e9 : null; }
      if (!coin.account) return null;
      try { const value = asRecord(asRecord(await solanaRpc("getTokenAccountBalance", [coin.account, { commitment: "finalized" }])).value); return typeof value.uiAmountString === "string" ? Number(value.uiAmountString) : null; }
      // A closed account holds nothing.
      catch { return 0; }
    },
  };
}

/** One source for a trail that can move from network to network. */
export function publicSource(): TrailSource {
  const sources = new Map<TrailNetwork, TrailSource>();
  const on = (network: TrailNetwork) => {
    const source = sources.get(network) ?? (network === "solana" ? solanaSource() : evmSource(network));
    sources.set(network, source);
    return source;
  };
  return {
    outflows: from => on(from.network).outflows(from), received: (from, out) => on(from.network).received(from, out), crossed: (from, out) => on(from.network).crossed(from, out),
    balance: from => on(from.network).balance(from), isContract: (network, address) => on(network).isContract(network, address),
  };
}

const MARKETS: Partial<Record<TrailNetwork, [slug: string, wrapped: string]>> = {
  solana: ["solana", WRAPPED_SOL], ethereum: ["ethereum", "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"], base: ["base", "0x4200000000000000000000000000000000000006"],
  optimism: ["optimism", "0x4200000000000000000000000000000000000006"], bsc: ["bsc", "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c"],
  arbitrum: ["arbitrum", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"], polygon: ["polygon", "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270"],
};
/** Only used to pick which of several stolen coins matters most. */
async function coinPrices(network: TrailNetwork, ids: string[]): Promise<Map<string, number>> {
  const market = MARKETS[network], prices = new Map<string, number>();
  if (!market || ids.length < 2) return prices;
  try {
    const wanted = [...new Set(ids.map(id => id || market[1]))].slice(0, 20);
    const response = await fetch(`https://api.dexscreener.com/tokens/v1/${market[0]}/${wanted.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(4_000) });
    const pairs = response.ok ? await response.json() as { baseToken?: { address?: string }; priceUsd?: string; liquidity?: { usd?: number } }[] : [];
    // A coin nobody can sell has no value, whatever its price says.
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      const address = pair.baseToken?.address, id = network === "solana" ? address : address?.toLowerCase(), price = Number(pair.priceUsd);
      if (id && price > 0 && (pair.liquidity?.usd ?? 0) > 5_000 && !prices.has(id)) prices.set(id, price);
    }
    const own = prices.get(market[1]);
    if (own) prices.set("", own);
  } catch { /* The order then falls back to known coins first. */ }
  return prices;
}

/** The wallet that lost something in this transaction, and where that went. */
export async function startOf({ report, names }: { report: IncidentReport; names: ReadonlyMap<string, string> }, source: Pick<TrailSource, "isContract"> = publicSource()) {
  const prices = await coinPrices(report.network as TrailNetwork, [...new Set(leavers(report, names).map(item => item.coin.id ?? ""))]);
  return findStart(report, names, prices, source.isContract);
}

/** Follows the money of one transaction as far as public records allow. */
export async function* traceMoney(id: string, deadline: number, source: TrailSource = publicSource()): AsyncGenerator<TrailEvent> {
  const loaded = await loadReport(id);
  if (!loaded) return yield { type: "none", reason: "missing" };
  const start = await startOf(loaded, source);
  if (!start) return yield { type: "none", reason: "nothing" };
  yield* followMoney(start, source, deadline);
}
