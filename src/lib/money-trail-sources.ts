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
import { knownPlace, placeFromProject, placeFromTags, SOLANA_BRIDGES, type AddressTag } from "./known-places";
import { findStart, followMoney, keeper, leavers, type Arrival, type Coin, type Holding, type Outflow, type TrailNetwork, type TrailSource } from "./money-trail";
import { loadReport, solanaNames } from "./read-transaction";
import { finalizedMainnetRpc } from "./rings-receipt";
import { analyzeIncident, loadIncidentTransaction } from "./solana-incident";
import type { Place, TrailEvent } from "./terminal-trail";
import type { IncidentReport } from "./wallet-incident";

/* Public records the trail is read from. Each source answers the same few questions. */

const HOUR = 3600;
/** Look close to the arrival first. Stolen money usually moves within hours. */
const SPANS = [6 * HOUR, 48 * HOUR, 14 * 24 * HOUR, 90 * 24 * HOUR];
const wait = (time: number) => new Promise(resolve => setTimeout(resolve, time));

async function getJson(url: string): Promise<Record<string, unknown>> {
  for (let attempt = 0; ; attempt++) {
    const response = await incidentPublicFetch(url, { cache: "no-store", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
    if (response.ok) return asRecord(await response.json());
    if (response.status !== 429 || attempt) throw new Error("Public index unavailable: " + response.status);
    await wait(1_500);
  }
}
const units = (value: unknown, decimals: unknown) => {
  const digits = Number(decimals ?? 18);
  return typeof value === "string" && /^\d{1,78}$/.test(value) && Number.isInteger(digits) && digits >= 0 && digits <= 36 ? Number(value) / 10 ** digits : 0;
};

/* Pages that run from new to old */

export interface Page<T> { items: T[]; more: boolean }
type Dated = { block: number; time: number | null; amount: number };

/** Everything after a moment, oldest first, from an index that only reads backwards. */
export async function scanAfter<T extends Dated>(
  load: (before: { block: number; time: number } | null, last?: T) => Promise<Page<T>>, after: { block: number; time: number | null; amount: number },
): Promise<{ list: T[]; busy: boolean }> {
  const start = after.time ?? 0;
  const isAfter = (item: T) => item.block > after.block || (item.block === after.block && after.block > 0 ? false : (item.time ?? 0) > start);
  const reached = (page: Page<T>) => !page.more || !page.items.length || !isAfter(page.items.at(-1)!);
  const order = (items: T[]) => items.filter(isAfter).sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.block - b.block);
  const newest = await load(null);
  if (reached(newest)) return { list: order(newest.items), busy: false };
  const top = newest.items[0], pace = Math.max(0.05, ((top.time ?? start) - start) / Math.max(1, top.block - after.block));
  for (const span of SPANS) {
    const before = { block: after.block + Math.ceil(span / pace), time: start + span };
    if (before.time >= (newest.items.at(-1)!.time ?? 0)) break;
    let page = await load(before);
    const items = [...page.items];
    for (let extra = 0; extra < 2 && !reached(page); extra++) {
      page = await load(before, page.items.at(-1));
      items.push(...page.items);
    }
    if (!reached(page)) return { list: order(items), busy: true };
    const list = order(items);
    if (list.some(item => item.amount >= after.amount * 0.01)) return { list, busy: false };
  }
  return { list: [], busy: true };
}

/* Blockscout: tells us who an address belongs to as well */

const SCOUT: Partial<Record<EvmChainKey, string>> = {
  ethereum: "https://eth.blockscout.com", base: "https://base.blockscout.com", arbitrum: "https://arbitrum.blockscout.com",
  optimism: "https://explorer.optimism.io", polygon: "https://polygon.blockscout.com", robinhood: "https://robinhoodchain.blockscout.com",
};
type ScoutItem = Outflow & { index: number; method: string };

function scoutParty(value: unknown): { address: string; contract: boolean; place: Place | null } | null {
  const row = asRecord(value), address = evmAddress(row.hash);
  if (!address) return null;
  // A normal wallet with a helper contract attached (EIP-7702) is still a wallet.
  const contract = row.is_contract === true && row.proxy_type !== "eip7702";
  const tags = Array.isArray(asRecord(row.metadata).tags) ? (asRecord(row.metadata).tags as unknown[]).map(asRecord).filter(tag => typeof tag.slug === "string" && typeof tag.name === "string") as unknown as AddressTag[] : [];
  const name = typeof row.name === "string" ? row.name : "";
  return { address, contract, place: knownPlace(address) ?? placeFromTags(tags, contract ? name : null) };
}
const seconds = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? Math.floor(Date.parse(value) / 1000) : null;

async function scoutPage(host: string, from: Holding, before: { block: number } | null, last?: ScoutItem): Promise<Page<ScoutItem>> {
  const { id } = from.coin;
  const query = new URLSearchParams(id ? { type: "ERC-20", filter: "from", token: id } : { filter: "from" });
  const cursor = last ? { block_number: String(last.block), index: String(last.index) } : before ? { block_number: String(before.block), index: "0" } : null;
  if (cursor) for (const [key, value] of Object.entries({ ...cursor, items_count: "50" })) query.set(key, value);
  const data = await getJson(`${host}/api/v2/addresses/${from.wallet}/${id ? "token-transfers" : "transactions"}?${query}`);
  const items = (Array.isArray(data.items) ? data.items : []).flatMap((entry): ScoutItem[] => {
    const row = asRecord(entry), to = scoutParty(row.to), hash = id ? row.transaction_hash : row.hash;
    const total = asRecord(row.total), block = Number(row.block_number), index = Number(id ? row.log_index : row.position ?? 0);
    if (typeof hash !== "string" || !to || !Number.isSafeInteger(block)) return [];
    const failed = !id && (row.status !== "ok" || (row.result !== undefined && row.result !== "success"));
    return [{
      hash: hash.toLowerCase(), block, index: Number.isSafeInteger(index) ? index : 0, time: seconds(row.timestamp), to: to.address, place: to.place, contract: to.contract,
      amount: failed ? 0 : units(id ? total.value : row.value, id ? total.decimals : 18), method: typeof row.method === "string" ? row.method : "",
    }];
  });
  return { items, more: !!data.next_page_params };
}

async function scoutReceived(host: string, from: Holding, out: Outflow, native: string) {
  const data = await getJson(`${host}/api/v2/transactions/${out.hash}/token-transfers?type=ERC-20`);
  const got = new Map<string, { coin: Coin; amount: number; value: number }>();
  for (const entry of Array.isArray(data.items) ? data.items : []) {
    const row = asRecord(entry), token = asRecord(row.token), id = evmAddress(token.address_hash ?? token.address), total = asRecord(row.total);
    if (evmAddress(asRecord(row.to).hash) !== from.wallet || !id || id === from.coin.id) continue;
    const amount = units(total.value, total.decimals), before = got.get(id);
    if (amount > 0) got.set(id, { coin: { id, symbol: typeof token.symbol === "string" ? token.symbol : "unnamed token" }, amount: amount + (before?.amount ?? 0), value: (amount + (before?.amount ?? 0)) * Number(token.exchange_rate ?? 0) });
  }
  const best = [...got.values()].sort((a, b) => b.value - a.value || b.amount - a.amount)[0];
  if (best || !from.coin.id) return best ? { coin: best.coin, amount: best.amount } : null;
  const inside = await getJson(`${host}/api/v2/transactions/${out.hash}/internal-transactions`);
  const amount = (Array.isArray(inside.items) ? inside.items : []).map(asRecord)
    .filter(row => row.success !== false && evmAddress(asRecord(row.to).hash) === from.wallet).reduce((sum, row) => sum + units(row.value, 18), 0);
  return amount > 0.0005 ? { coin: { id: null, symbol: native }, amount } : null;
}

/* Rabby: covers BNB Chain too, and what a wallet got back is in the same row */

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
    if (!main?.other) return [{ ...base, to: "", amount: 0, place: null, contract: false, method: "", back: null }];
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

/* Everything we need to know about the EVM networks */

function evmSource(network: EvmChainKey): TrailSource {
  const chain = EVM_CHAINS[network], host = SCOUT[network], rabby = historyChainIds[network];
  const rows = new Map<string, RabbyItem>();
  const code = new Map<string, Promise<boolean>>();
  const isContract = (_: TrailNetwork, address: string) => {
    const known = code.get(address) ?? receiptRpc<string>(chain.rpcUrls, "eth_getCode", [address, "latest"], { timeoutMs: 4_000 })
      .then(value => typeof value === "string" && value.length > 2 && !value.toLowerCase().startsWith("0xef0100"), () => false);
    code.set(address, known);
    return known;
  };
  return {
    isContract,
    async outflows(from) {
      if (host) {
        try { return await scanAfter<ScoutItem>((before, last) => scoutPage(host, from, before, last), from); }
        catch { /* The other index can still know. */ }
      }
      const { list, busy } = await scanAfter<RabbyItem>(async (before, last) => {
        const until = last?.time ?? before?.time;
        const url = "https://api.rabby.io/v1/user/history_list?" + new URLSearchParams({ id: from.wallet, chain_id: rabby, page_count: "20", ...(until ? { start_time: String(until + (last ? 0 : 1)) } : {}) });
        const items = rabbyRows(await getJson(url), from, rabby, chain.nativeSymbol);
        for (const item of items) rows.set(item.hash, item);
        return { items, more: items.length >= 12 };
      }, { ...from, block: 0 });
      return { list: await Promise.all(list.filter(item => item.to).map(async item => ({ ...item, contract: item.contract || (!item.place && item.method !== "" && item.method !== "transfer" && await isContract(network, item.to)) }))), busy };
    },
    async received(from, out) {
      const row = rows.get(out.hash);
      if (row) return row.back;
      // Plain transfers never give anything back.
      if (!host || (!out.contract && (out as Partial<ScoutItem>).method === "transfer")) return null;
      return scoutReceived(host, from, out, chain.nativeSymbol);
    },
    crossed: (from, out) => crossedEvm(network, from, out),
    async balance({ wallet, coin }) {
      const hex = (value: string | null) => value && /^0x[0-9a-f]{1,64}$/i.test(value) ? Number(BigInt(value)) : null;
      if (!coin.id) {
        const raw = hex(await receiptRpc<string>(chain.rpcUrls, "eth_getBalance", [wallet, "latest"]));
        return raw === null ? null : raw / 1e18;
      }
      const call = (data: string) => receiptRpc<string>(chain.rpcUrls, "eth_call", [{ to: coin.id, data }, "latest"]).then(hex);
      const [raw, decimals] = await Promise.all([call("0x70a08231" + wallet.slice(2).padStart(64, "0")), call("0x313ce567")]);
      return raw === null || decimals === null || decimals > 36 ? null : raw / 10 ** decimals;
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
async function solanaRpc(method: string, params: unknown[]): Promise<unknown> {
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

const programsOf = (transaction: ParsedTransactionWithMeta) => transaction.transaction.message.instructions.map(item => item.programId.toBase58());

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
    crossed: async () => null,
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
/** Only used to pick which of several stolen coins to follow. */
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

/** Follows the money of one transaction as far as public records allow. */
export async function* traceMoney(id: string, deadline: number, source: TrailSource = publicSource()): AsyncGenerator<TrailEvent> {
  const loaded = await loadReport(id);
  if (!loaded) return yield { type: "none", reason: "missing" };
  const { report, names } = loaded, network = report.network as TrailNetwork;
  const prices = await coinPrices(network, [...new Set(leavers(report, names).map(item => item.coin.id ?? ""))]);
  const start = await findStart(report, names, prices, source.isContract);
  if (!start) return yield { type: "none", reason: "nothing" };
  yield* followMoney(start, source, deadline);
}
