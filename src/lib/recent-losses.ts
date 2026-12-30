import { evmAddress, asRecord } from "./incident-bridge-evidence";
import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { historyChainIds } from "./incident-investigation";
import { emptiedBy, leavers } from "./money-trail";
import { getJson, solanaRpc } from "./money-trail-sources";
import { readable } from "./readable";
import { solanaCoins } from "./read-transaction";
import { analyzeIncident, loadIncidentTransaction } from "./solana-incident";
import { label } from "./terminal-text";
import { getVerifiedCanonicalAsset } from "./token-scanner";

/* Which recent payments could be the one the owner didn't make? Rules put the strange ones first, the owner decides. */

export interface Loss {
  id: string; network: string; time: number; amount: string; token: string;
  /** The ends of the address that got it. */
  to: string;
  /** Someone else sent it, with a permission. */
  taken: boolean;
  /** This wallet never dealt with that address before, as far as we read. */
  stranger: boolean;
  /** Other payments to the same address around it. */
  more: number;
}
export interface Candidate extends Omit<Loss, "more" | "to"> { to: string; usd: number | null; known: boolean; paidFee: boolean }

const MAX_SHOWN = 4;
const ends = (address: string) => address.slice(0, address.startsWith("0x") ? 6 : 4) + "…" + address.slice(-4);

/** The strangest first, one for each address that got money, then in the order it happened. */
export function rankLosses(list: Candidate[]): Loss[] {
  const score = (item: Candidate) => (item.taken ? 5 : 0) + (item.paidFee ? 5 : 0) + (item.stranger ? 2 : 0) + (item.known ? 3 : 0) + (item.usd === null ? 0 : item.usd >= 100 ? 2 : item.usd >= 5 ? 1 : -1);
  const groups = new Map<string, Candidate[]>();
  for (const item of [...list].sort((a, b) => score(b) - score(a) || (b.usd ?? 0) - (a.usd ?? 0) || b.time - a.time)) groups.set(item.to, [...groups.get(item.to) ?? [], item]);
  // A thief takes one coin after the other, often on several networks. Nobody pays a stranger like that.
  const sweep = ([main, ...rest]: Candidate[]) => { const near = rest.filter(item => Math.abs(item.time - main.time) <= 3600); return Math.min(4, near.length) + (near.some(item => item.network !== main.network) ? 2 : 0); };
  return [...groups.values()].map(group => ({ group, weight: score(group[0]) + sweep(group) })).sort((a, b) => b.weight - a.weight).slice(0, MAX_SHOWN).map(({ group }) => group).map(([{ id, network, time, amount, token, to, taken, stranger }, ...rest]): Loss => ({ id, network, time, amount, token, to: ends(to), taken, stranger, more: rest.length }))
    .sort((a, b) => b.time - a.time);
}

export function indexLosses(data: Record<string, unknown>, wallet: string): { losses: Omit<Candidate, "stranger">[]; met: { time: number; address: string }[]; rows: number; real: number; oldest: number | null } {
  const tokens = asRecord(data.token_dict), list = (Array.isArray(data.history_list) ? data.history_list : []).map(asRecord);
  const losses: Omit<Candidate, "stranger">[] = [], met: { time: number; address: string }[] = [];
  let real = 0;
  for (const row of list) {
    const tx = asRecord(row.tx), network = (Object.keys(historyChainIds) as EvmChainKey[]).find(key => historyChainIds[key] === row.chain);
    if (tx.status === 0 || typeof row.id !== "string" || !/^0x[0-9a-f]{64}$/i.test(row.id) || typeof row.time_at !== "number") continue;
    const time = Math.floor(row.time_at), own = evmAddress(tx.from_addr) === wallet;
    // Fake coins that pretend to move. Something this wallet really sent stays, also when it went to a known scammer.
    if (row.is_scam === true && !own) continue;
    real++;
    const moves = (value: unknown, side: "to_addr" | "from_addr") => (Array.isArray(value) ? value : []).map(asRecord).flatMap(item => { const other = evmAddress(item[side]); return other && typeof item.amount === "number" && item.amount > 0 ? [{ item, other, amount: item.amount }] : []; });
    const sends = moves(row.sends, "to_addr"), receives = moves(row.receives, "from_addr");
    met.push(...[...sends, ...receives].map(({ other }) => ({ time, address: other })));
    // A trade gives something back, and an app keeps what you put in it. Neither is a loss.
    if (!network || !sends.length || receives.length || (own && row.project_id)) continue;
    const worth = sends.map(({ item, other, amount }) => {
      const native = item.token_id === row.chain, token = asRecord(tokens[String(item.token_id)]), price = Number(item.price ?? token.price ?? 0);
      return { other, amount, native, usd: price > 0 ? price * amount : null, symbol: native ? EVM_CHAINS[network].nativeSymbol : label(token.optimized_symbol, 14) ?? label(token.symbol, 14) ?? "unnamed token", verified: native || token.is_verified === true || token.is_core === true };
    }).sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))[0];
    // Worthless coins that move on their own are bait, not a loss.
    if (!worth.native && worth.usd === null && !own) continue;
    losses.push({ id: row.id.toLowerCase(), network: EVM_CHAINS[network].shortName, time, amount: readable(worth.amount), token: worth.symbol, to: worth.other, taken: !own, usd: worth.usd, known: worth.verified, paidFee: false });
  }
  const last = list.at(-1)?.time_at;
  return { losses, met, rows: list.length, real, oldest: typeof last === "number" ? last : null };
}

const withStrangers = (losses: Omit<Candidate, "stranger">[], met: { time: number; address: string }[]): Candidate[] =>
  losses.map(item => ({ ...item, stranger: !met.some(old => old.address === item.to && old.time < item.time - 3600) }));

async function evmLosses(wallet: string): Promise<Loss[] | null> {
  const losses: Omit<Candidate, "stranger">[] = [], met: { time: number; address: string }[] = [];
  // After a theft, wallets get flooded with fake transfers. So this counts the real ones, and reads on until there are enough.
  const deadline = Date.now() + 15_000;
  let until: number | null = null, real = 0;
  for (let page = 0; page < 16 && real < 45 && Date.now() < deadline; page++) {
    const data = await getJson("https://api.rabby.io/v1/user/history_list?" + new URLSearchParams({ id: wallet, page_count: "20", ...(until ? { start_time: String(until) } : {}) })).catch(() => null);
    if (!data) { if (!page) return null; break; }
    const read = indexLosses(data, wallet);
    losses.push(...read.losses); met.push(...read.met); real += read.real;
    if (read.rows < 20 || read.oldest === null) break;
    until = Math.floor(read.oldest);
  }
  return rankLosses(withStrangers(losses, met));
}

const READ = 70, TIME = 25_000, SOL = "So11111111111111111111111111111111111111112";

async function solanaLosses(wallet: string): Promise<Loss[] | null> {
  const deadline = Date.now() + TIME;
  const result = await solanaRpc("getSignaturesForAddress", [wallet, { commitment: "finalized", limit: 100 }]).catch(() => null);
  if (!Array.isArray(result)) return null;
  const rows = result.map(asRecord).filter(row => row.err === null && typeof row.signature === "string").slice(0, READ).map(row => String(row.signature));
  const found: { mint: string | null; size: number; loss: Omit<Candidate, "stranger"> }[] = [], met: { time: number; address: string }[] = [];
  let read = 0;
  for (let i = 0; i < rows.length && Date.now() < deadline; i += 10) {
    await Promise.all(rows.slice(i, i + 10).map(async id => {
      const transaction = await loadIncidentTransaction(id).catch(() => null);
      if (!transaction) return;
      read++;
      const report = analyzeIncident(id, transaction, wallet), time = report.time ?? 0;
      for (const item of report.transfers) {
        const from = item.sourceOwner ?? item.source, to = item.destinationOwner ?? item.destination;
        if (from === wallet || to === wallet) met.push({ time, address: from === wallet ? to : from });
      }
      const lost = leavers(report, new Map()).filter(item => item.owner === wallet).sort((a, b) => Number(b.known) - Number(a.known) || b.amount - a.amount);
      if (report.status !== "success" || !lost.length) return;
      const [main] = lost, to = main.transfer.destinationOwner ?? main.transfer.destination;
      found.push({ mint: main.coin.id, size: main.amount, loss: { id, network: "Solana", time, amount: readable(main.amount), token: main.coin.symbol, to, taken: !report.signers.includes(wallet), usd: null, known: main.known, paidFee: emptiedBy(report, to) === wallet } });
    }));
  }
  if (!read && rows.length) return null;
  const coins = await solanaCoins([...new Set(found.map(item => item.mint ?? SOL))]);
  return rankLosses(withStrangers(found.map(({ mint, size, loss }) => {
    const coin = coins.get(mint ?? SOL), own = mint && getVerifiedCanonicalAsset(mint), usd = coin?.usd ? coin.usd * size : null;
    return { ...loss, usd, ...(own ? { token: own.symbol, known: true } : mint && coin ? { token: label(coin.symbol, 14) ?? loss.token, known: coin.usd !== null } : {}) };
  }), met));
}

/** Null when the history can't be read right now. An empty list means that nothing left without something coming back. */
export const recentLosses = (family: "evm" | "solana", wallet: string): Promise<Loss[] | null> => family === "evm" ? evmLosses(wallet.toLowerCase()) : solanaLosses(wallet);
