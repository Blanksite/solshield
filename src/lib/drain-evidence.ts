import { receiptRpc } from "./evm-incident";
import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { parseEip7702Code } from "./eip7702-inspector";
import { asRecord, evmAddress } from "./incident-bridge-evidence";
import { historyChainIds } from "./incident-investigation";
import { leavers, type TrailStart } from "./money-trail";
import { getJson, HOUR, programsOf, solanaRpc, startOf } from "./money-trail-sources";
import { loadReport } from "./read-transaction";
import { analyzeIncident, loadIncidentTransaction } from "./solana-incident";
import type { CauseEvidence, Way } from "./terminal-cause";
import type { IncidentReport } from "./wallet-incident";

/* What public records show about how money was taken: who signed, what else left, and where it went. */

/** One transaction in the history of the wallet, in the shape both kinds of networks can fill. */
export interface HistoryRow {
  id: string;
  time: number;
  network: string;
  /** The wallet signed it. */
  own: boolean;
  /** Coins that left without anything coming back. */
  lost: { coin: string; to: string }[];
  /** Addresses this wallet paid or was paid by. Known spam is left out. */
  met: string[];
  approved: { spender: string; coin: string } | null;
}

const BEFORE = 2 * HOUR, AFTER = 6 * HOUR;
/** After this, a payment to a new wallet is just as often the owner saving what is left. */
const AT_ONCE = HOUR / 2;

/** Two addresses that look the same at a glance: people compare the start and the end. */
export function looksLike(a: string, b: string): boolean {
  if (a === b) return false;
  const evm = a.startsWith("0x") && b.startsWith("0x"), [x, y] = evm ? [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()] : [a, b];
  if (x === y) return false;
  let start = 0, end = 0;
  while (start < 12 && x[start] === y[start]) start++;
  while (end < 12 && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  // Seven hexadecimal characters don't match by accident in a list of a few dozen addresses.
  return start >= 3 && end >= 3 && start + end >= (evm ? 7 : 6);
}

/** What else left for the same place within hours, or for other wallets this one never paid before within minutes. */
export function aroundTheft(rows: HistoryRow[], theft: { id: string; time: number; to: string[] }) {
  const near = (row: HistoryRow) => row.time >= theft.time - BEFORE && row.time <= theft.time + AFTER, atOnce = (row: HistoryRow) => Math.abs(row.time - theft.time) <= AT_ONCE;
  const earlier = rows.filter(row => row.time < theft.time - BEFORE), known = new Set(earlier.flatMap(row => row.met));
  const taken = rows.filter(row => row.id !== theft.id && near(row) && row.own).flatMap(row => {
    const lost = row.lost.filter(item => theft.to.includes(item.to) || (atOnce(row) && !known.has(item.to)));
    return lost.length ? [{ ...row, lost }] : [];
  });
  const times = [theft.time, ...taken.map(row => row.time)];
  return {
    coins: new Set(taken.flatMap(row => row.lost.map(item => row.network + item.coin))), networks: new Set(taken.map(row => row.network)),
    times: new Set(taken.map(row => row.id)), minutes: Math.ceil((Math.max(...times) - Math.min(...times)) / 60),
    lookalike: rows.some(row => row.id !== theft.id && row.time < theft.time && row.met.some(address => theft.to.some(to => looksLike(address, to)))),
  };
}

/* Ethereum and the networks like it */

/** The names wallets show for a plain payment. Everything else went through an app. */
const PAYMENT = /^0x(?:$|a9059cbb|23b872dd|42842e0e|b88d4fde|f242432a)/i;
/** Ways to use a permission that was only signed as a message, also when they are wrapped in another call. */
const MESSAGES = ["d505accf", "8fcbaf0c", "2b67b570", "2a2d80d1", "30f28b7a", "edd9444b", "137c29fe", "fe8ec1a7", "e3ee160e", "ef55bec6", "cf092995"];

/** `attached`: a contract we don't know can act for this wallet. That says nothing when the wallet simply sent the money itself. */
export function evmWay(report: IncidentReport, wallet: string, input: string, attached: boolean): Way {
  if (report.attachedContract) return "attached";
  if (report.feePayer === wallet) return PAYMENT.test(input) ? "sent" : "signed";
  if (attached) return "attached";
  const data = input.toLowerCase(), order = (instruction: string) => Number(instruction.replace(/\D/g, ""));
  const first = Math.min(...report.transfers.filter(item => item.source === wallet).map(item => order(item.instruction)));
  // Some tokens also log what is left of a permission, but only after the transfer.
  const inside = report.approvals.some(item => item.owner === wallet && (item.action === "allowance" || item.action === "operator-approved") && order(item.instruction) < first);
  return inside || (data.includes(wallet.slice(2)) && MESSAGES.some(selector => data.includes(selector))) ? "message" : "permission";
}

/** Rows of the public index. One question covers every network. */
export function indexRows(data: Record<string, unknown>, wallet: string): HistoryRow[] {
  const moves = (value: unknown, side: "to_addr" | "from_addr") => (Array.isArray(value) ? value : []).map(asRecord)
    .flatMap(row => { const other = evmAddress(row[side]); return other && Number(row.amount) > 0 ? [{ coin: String(row.token_id), to: other }] : []; });
  return (Array.isArray(data.history_list) ? data.history_list : []).flatMap((entry): HistoryRow[] => {
    const row = asRecord(entry), tx = asRecord(row.tx), approval = asRecord(row.token_approve), spender = evmAddress(approval.spender);
    if (row.is_scam === true || tx.status === 0 || typeof row.id !== "string" || typeof row.time_at !== "number" || typeof row.chain !== "string") return [];
    const sends = moves(row.sends, "to_addr"), receives = moves(row.receives, "from_addr");
    return [{
      id: row.id.toLowerCase(), time: Math.floor(row.time_at), network: row.chain, own: evmAddress(tx.from_addr) === wallet,
      lost: receives.length || row.project_id ? [] : sends, met: [...sends, ...receives].map(item => item.to),
      approved: spender && Number(approval.value ?? 0) > 0 ? { spender, coin: String(approval.token_id).toLowerCase() } : null,
    }];
  });
}

async function evmHistory(wallet: string, theft: number, pages: number, older: boolean, chain?: string): Promise<HistoryRow[]> {
  const rows: HistoryRow[] = [];
  let until = theft + AFTER;
  for (let page = 0; page < pages; page++) {
    const data = await getJson("https://api.rabby.io/v1/user/history_list?" + new URLSearchParams({ id: wallet, page_count: "20", start_time: String(until), ...(chain ? { chain_id: chain } : {}) }));
    const all = Array.isArray(data.history_list) ? data.history_list : [], oldest = asRecord(all.at(-1)).time_at;
    rows.push(...indexRows(data, wallet));
    if (all.length < 20 || typeof oldest !== "number") break;
    until = Math.floor(oldest);
    // Older payments only matter to find a lookalike or the permission. The index is shared, so ask no more than needed.
    if (!older && until < theft - BEFORE) break;
  }
  return rows;
}

async function evmEvidence(report: IncidentReport, start: TrailStart, network: EvmChainKey): Promise<CauseEvidence> {
  const wallet = start.from, chain = EVM_CHAINS[network], time = report.time ?? Math.floor(Date.now() / 1000);
  const [tx, code] = await Promise.all([
    receiptRpc<{ input?: string; to?: string }>(chain.rpcUrls, "eth_getTransactionByHash", [report.signature], { timeoutMs: 6_000 }).catch(() => null),
    receiptRpc<string>(chain.rpcUrls, "eth_getCode", [wallet, "latest"], { timeoutMs: 6_000 }).catch(() => null),
  ]);
  const delegate = parseEip7702Code(code), attached = delegate.isDelegated && (!delegate.knownDelegate || delegate.knownDelegate.tier === "suspicious");
  const way = evmWay(report, wallet, tx?.input ?? "0x", attached), used = way === "permission";
  const to = [...new Set([start.holding.wallet, ...report.transfers.filter(item => item.source === wallet).map(item => item.destination)])];
  const rows = await evmHistory(wallet, time, 3, used || way === "sent", used ? historyChainIds[network] : undefined).catch(() => null);
  const around = aroundTheft(rows ?? [], { id: report.signature, time, to });
  const coin = start.holding.coin.id, spenders = [evmAddress(tx?.to), report.feePayer, ...report.transfers.filter(item => item.source === wallet).map(item => item.destination)];
  const given = used ? (rows ?? []).filter(row => row.time < time && row.approved && row.approved.coin === coin && spenders.includes(row.approved.spender)).sort((a, b) => b.time - a.time)[0] : undefined;
  const own = historyChainIds[network];
  return {
    network: chain.shortName, way, lookalike: way === "sent" && around.lookalike, history: !!rows,
    coins: new Set([...around.coins, own + (coin ?? own)]).size, times: around.times.size + 1, networks: new Set([...around.networks, own]).size,
    minutes: rows ? around.minutes : null, permissionDays: given ? Math.floor((time - given.time) / 86_400) : null, others: null,
  };
}

/* Solana */

const SIMPLE = new Set(["11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "ComputeBudget111111111111111111111111111111", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo"]);

export function solanaWay(report: IncidentReport, programs: string[], wallet: string): Way {
  if (!report.signers.includes(wallet) || report.transfers.some(item => (item.sourceOwner ?? item.source) === wallet && item.authorityType === "delegate")) return "permission";
  const coins = new Set(report.transfers.filter(item => (item.sourceOwner ?? item.source) === wallet).map(item => item.mint));
  // Several coins in one go is how a script takes them, not how people pay.
  return coins.size > 2 || report.approvals.some(item => item.action !== "revoke") || programs.some(program => !SIMPLE.has(program)) ? "signed" : "sent";
}

const solanaRow = (id: string, report: IncidentReport, wallet: string): HistoryRow => {
  const party = (item: IncidentReport["transfers"][number]) => ({ from: item.sourceOwner ?? item.source, to: item.destinationOwner ?? item.destination });
  return {
    id, time: report.time ?? 0, network: "sol", own: report.signers.includes(wallet), approved: null,
    lost: leavers(report, new Map()).filter(item => item.owner === wallet).map(item => ({ coin: item.coin.id ?? "", to: party(item.transfer).to })),
    met: report.transfers.map(party).flatMap(({ from, to }) => from === wallet ? [to] : to === wallet ? [from] : []),
  };
};

async function solanaHistory(id: string, wallet: string, time: number): Promise<HistoryRow[]> {
  const list = async (params: Record<string, unknown>) => {
    const result = await solanaRpc("getSignaturesForAddress", [wallet, { commitment: "finalized", ...params }]);
    return (Array.isArray(result) ? result : []).map(asRecord).filter(row => row.err === null && typeof row.signature === "string" && typeof row.blockTime === "number")
      .map(row => ({ id: String(row.signature), time: Number(row.blockTime) }));
  };
  const [older, newer] = await Promise.all([list({ before: id, limit: 25 }), list({ until: id, limit: 1000 })]);
  // With more than a thousand newer ones, the last of the list isn't the first one after the theft.
  const next = newer.length >= 1000 ? [] : newer.reverse().filter(row => row.time <= time + AFTER).slice(0, 10), rows: HistoryRow[] = [];
  const wanted = [...next, ...older.slice(0, 14)];
  for (let i = 0; i < wanted.length; i += 6) {
    const batch = await Promise.all(wanted.slice(i, i + 6).map(async row => {
      const transaction = await loadIncidentTransaction(row.id).catch(() => null);
      return transaction ? solanaRow(row.id, analyzeIncident(row.id, transaction, wallet), wallet) : null;
    }));
    rows.push(...batch.filter((row): row is HistoryRow => !!row));
  }
  return rows;
}

/** The wallet that was emptied, when the one who got the money also paid the fee: only someone with the key of both can do that. */
export function emptiedBy(report: IncidentReport, thief: string): string | null {
  if (report.status !== "success" || report.feePayer !== thief) return null;
  return leavers(report, new Map()).find(item => item.signer && item.owner !== thief && (item.transfer.destinationOwner ?? item.transfer.destination) === thief)?.owner ?? null;
}

const OTHERS_TIME = 10_000, OTHERS_READ = 56;
/** The closest ones first, from both sides. When one side is short, the other gets its place. */
export function nearest(before: string[], after: string[], size: number): string[] {
  const list: string[] = [];
  for (let i = 0; i < Math.max(before.length, after.length) && list.length < size; i++) for (const item of [after[i], before[i]]) if (item && list.length < size) list.push(item);
  return list;
}
/** Reads what the same wallet did right before and after. We don't read all of it, so the number is a minimum. */
async function solanaOthers(id: string, wallet: string, thief: string): Promise<number | null> {
  const deadline = Date.now() + OTHERS_TIME;
  const list = async (params: Record<string, unknown>) => {
    const result = await solanaRpc("getSignaturesForAddress", [thief, { commitment: "finalized", limit: 1000, ...params }]);
    return (Array.isArray(result) ? result : []).map(asRecord).filter(row => row.err === null && typeof row.signature === "string").map(row => String(row.signature));
  };
  const [older, newer] = await Promise.all([list({ before: id }), list({ until: id })]);
  // With a thousand newer ones, the last of the list isn't the first one after the theft.
  const wanted = nearest(older, newer.length >= 1000 ? [] : newer.reverse(), OTHERS_READ);
  const found = new Set<string>();
  let read = 0;
  for (let i = 0; i < wanted.length && Date.now() < deadline; i += 7) {
    await Promise.all(wanted.slice(i, i + 7).map(async signature => {
      const transaction = await loadIncidentTransaction(signature).catch(() => null);
      if (!transaction) return;
      read++;
      const owner = emptiedBy(analyzeIncident(signature, transaction, thief), thief);
      if (owner && owner !== wallet) found.add(owner);
    }));
  }
  return read || !wanted.length ? found.size : null;
}

async function solanaEvidence(report: IncidentReport, start: TrailStart): Promise<CauseEvidence> {
  const wallet = start.from, time = report.time ?? Math.floor(Date.now() / 1000);
  const transaction = await loadIncidentTransaction(report.signature);
  const way = solanaWay(report, transaction ? programsOf(transaction) : [], wallet), lost = leavers(report, new Map()).filter(item => item.owner === wallet);
  const to = [...new Set([start.holding.wallet, ...lost.map(item => item.transfer.destinationOwner ?? item.transfer.destination)])];
  const rows = way === "permission" ? null : await solanaHistory(report.signature, wallet, time).catch(() => null);
  const around = aroundTheft(rows ?? [], { id: report.signature, time, to }), thief = start.holding.wallet;
  // An exchange also collects deposits this way, so not for a known place.
  const others = way !== "permission" && !start.place && emptiedBy(report, thief) === wallet ? await solanaOthers(report.signature, wallet, thief).catch(() => null) : null;
  return {
    network: "Solana", others, way, lookalike: way === "sent" && around.lookalike, history: !!rows, coins: new Set([...around.coins, ...lost.map(item => "sol" + (item.coin.id ?? ""))]).size,
    times: around.times.size + 1, networks: 1, minutes: rows ? around.minutes : null, permissionDays: null,
  };
}

/** Null when no network we read has the transaction, "nothing" when nobody lost anything in it. */
export async function readEvidence(id: string): Promise<CauseEvidence | "nothing" | null> {
  const loaded = await loadReport(id);
  if (!loaded) return null;
  const start = await startOf(loaded);
  if (!start) return "nothing";
  const { report } = loaded;
  return report.network === "solana" ? solanaEvidence(report, start) : evmEvidence(report, start, report.network as EvmChainKey);
}
