import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import type { IncidentReport, IncidentTransfer } from "./wallet-incident";
import { knownPlace } from "./known-places";
import { readable } from "./readable";
import { MAX_TRAIL_STEPS, type Place, type TrailEnd, type TrailEvent, type TrailProof, type TrailStep, type TrailStepKind } from "./terminal-trail";

/* Follows money from one wallet to the next. Fixed rules decide every step, and every step has its own transaction. */

export type TrailNetwork = "solana" | EvmChainKey;
/** `id` is null for the coin of the network itself. `account` is the token account on Solana that holds it. */
export interface Coin { id: string | null; symbol: string; account?: string }

export interface Outflow {
  hash: string;
  block: number;
  time: number | null;
  to: string;
  amount: number;
  place: Place | null;
  /** The money went into a program or contract, not into someone's wallet. */
  contract: boolean;
  /** The token account that received it on Solana. */
  account?: string;
}
export interface Holding { network: TrailNetwork; wallet: string; coin: Coin; amount: number; hash: string; block: number; time: number | null }
export interface Arrival extends Holding { via: string }
/** It came out on a network we can't read. */
export interface Beyond { via: string; beyond: string; to: string; got: { amount: number; symbol: string } | null }

export interface TrailSource {
  /** What left the wallet in this coin after the money arrived, oldest first. `busy` means there is too much to read. */
  outflows(from: Holding): Promise<{ list: Outflow[]; busy: boolean }>;
  /** What the wallet got back in the same transaction, when it traded. */
  received(from: Holding, out: Outflow): Promise<{ coin: Coin; amount: number } | null>;
  /** Where the money came out, when this transaction went through a bridge we can match. */
  crossed(from: Holding, out: Outflow): Promise<Arrival | Beyond | null>;
  balance(from: Holding): Promise<number | null>;
  isContract(network: TrailNetwork, address: string): Promise<boolean>;
}

export interface TrailStart { from: string; holding: Holding; place: Place | null; contract: boolean; others: number }

const networkName = (network: TrailNetwork) => network === "solana" ? "Solana" : EVM_CHAINS[network].shortName;
export const proofUrl = (network: TrailNetwork, hash: string) => network === "solana" ? "https://solscan.io/tx/" + hash : EVM_CHAINS[network].explorerUrl + "/tx/" + hash;
const ms = (time: number | null) => time === null ? null : time * 1000;

/* Where to start */

interface Leaver { owner: string; coin: Coin; amount: number; transfer: IncidentTransfer; signer: boolean; known: boolean }

const sizeOf = (item: IncidentTransfer) => item.tokenId !== undefined ? NaN : Number(item.unit === "base units" ? item.currentTokenAmount ?? NaN : item.amount ?? NaN);
const fromOf = (item: IncidentTransfer) => item.sourceOwner ?? item.source;
const toOf = (item: IncidentTransfer) => item.destinationOwner ?? item.destination;
const ZERO = "0x" + "0".repeat(40);

/** Wallets that lost a coin in this transaction and got nothing back. A trade is not a loss. */
export function leavers(report: IncidentReport, names: ReadonlyMap<string, string>): Leaver[] {
  const solana = report.network === "solana", signers = new Set(report.signers);
  const net = new Map<string, Map<string, number>>();
  const add = (owner: string, coin: string, amount: number) => {
    const coins = net.get(owner) ?? new Map<string, number>();
    coins.set(coin, (coins.get(coin) ?? 0) + amount);
    net.set(owner, coins);
  };
  const moves = report.transfers.filter(item => sizeOf(item) > 0 && fromOf(item) !== toOf(item));
  for (const item of moves) {
    add(fromOf(item), item.mint ?? "", -sizeOf(item));
    add(toOf(item), item.mint ?? "", sizeOf(item));
  }
  return [...net].flatMap(([owner, coins]): Leaver[] => {
    if (owner === ZERO) return [];
    // A small amount of the network's own coin can be rent or a refund.
    const back = [...coins].some(([coin, amount]) => amount > (coin === "" ? 0.003 : 1e-9));
    if (back) return [];
    return [...coins].flatMap(([coin, amount]): Leaver[] => {
      if (amount > -1e-9 || (coin === "" && amount > -0.003)) return [];
      const transfer = moves.filter(item => fromOf(item) === owner && (item.mint ?? "") === coin).sort((a, b) => sizeOf(b) - sizeOf(a))[0];
      const symbol = coin === "" ? report.nativeSymbol : names.get(coin) ?? transfer.tokenSymbol ?? "unnamed token";
      return [{ owner, coin: { id: coin || null, symbol }, amount: -amount, transfer, signer: signers.has(owner), known: coin === "" || (solana ? names.has(coin) : transfer.tokenLabelSource === "registry") }];
    });
  });
}

/** The wallet that was emptied, when the one who got the money also paid the fee: only someone with the key of both can do that. */
export function emptiedBy(report: IncidentReport, thief: string): string | null {
  if (report.status !== "success" || report.feePayer !== thief) return null;
  return leavers(report, new Map()).find(item => item.signer && item.owner !== thief && (item.transfer.destinationOwner ?? item.transfer.destination) === thief)?.owner ?? null;
}

/** Follows a coin through a router inside one transaction, to the address that kept it. */
export function keeper(report: IncidentReport, first: IncidentTransfer): IncidentTransfer {
  let current = first;
  for (let hop = 0; hop < 6; hop++) {
    const next = report.transfers.filter(item => fromOf(item) === toOf(current) && item.mint === current.mint && sizeOf(item) >= sizeOf(current) * 0.5 && toOf(item) !== ZERO && item !== current)
      .sort((a, b) => sizeOf(b) - sizeOf(a))[0];
    if (!next || toOf(next) === fromOf(first)) break;
    current = next;
  }
  return current;
}

/** The loss worth following: someone who signed first, then the most valuable one. */
export async function findStart(
  report: IncidentReport, names: ReadonlyMap<string, string>, prices: ReadonlyMap<string, number>, isContract: TrailSource["isContract"],
): Promise<TrailStart | null> {
  if (report.status !== "success" || report.slot === null || report.network === "tron") return null;
  const network = report.network, value = (item: Leaver) => item.amount * (prices.get(item.coin.id ?? "") ?? 0);
  const taken = (item: Leaver) => ["delegate", "transfer-from", "other"].includes(item.transfer.authorityType);
  const all = leavers(report, names).sort((a, b) => Number(taken(b)) - Number(taken(a)) || Number(b.signer) - Number(a.signer) || value(b) - value(a) || Number(b.known) - Number(a.known) || b.amount - a.amount);
  for (const item of all.slice(0, 5)) {
    // Pools and vaults pay out all the time. Only a wallet can be robbed.
    if (!item.signer && !taken(item) && await isContract(network, item.owner)) continue;
    const last = keeper(report, item.transfer), wallet = toOf(last), place = knownPlace(wallet);
    if (wallet === item.owner) continue;
    return {
      from: item.owner, place, contract: !place && await isContract(network, wallet), others: new Set(all.filter(other => other.owner === item.owner && other !== item).map(other => other.coin.id)).size,
      holding: { network, wallet, amount: sizeOf(last), coin: { ...item.coin, ...(network === "solana" && item.coin.id ? { account: last.destination } : {}) }, hash: report.signature, block: report.slot, time: report.time },
    };
  }
  return null;
}

/* One step after the other */

const ENOUGH = 0.9;
const TINY = 0.01;

export async function* followMoney(start: TrailStart, source: TrailSource, deadline: number): AsyncGenerator<TrailEvent> {
  let at = start.holding, place = start.place, contract = start.contract, steps = 0;
  const seen = new Map<string, number>();
  const step = (kind: TrailStepKind, from: string, to: string, holding: Pick<Holding, "network" | "hash" | "time">, moved: { amount: number; token: string }, extra: Partial<TrailStep> = {}, arrived?: Holding): TrailEvent => {
    steps++;
    const proof: TrailProof = { from, to, hash: holding.hash, url: proofUrl(holding.network, holding.hash), ...(arrived ? { arrived: { hash: arrived.hash, url: proofUrl(arrived.network, arrived.hash) } } : {}) };
    return { type: "step", proof, step: {
      kind, network: networkName(holding.network), time: ms(holding.time), amount: readable(moved.amount), token: moved.token, got: null, place: null, toNetwork: null, others: 0, mixed: false, ...extra,
    } };
  };
  const across = (sent: string, arrived: Arrival): Partial<TrailStep> => ({
    toNetwork: networkName(arrived.network), place: { kind: "bridge", name: arrived.via }, got: arrived.coin.symbol === sent ? null : { amount: readable(arrived.amount), token: arrived.coin.symbol },
  });
  const left = (from: string, to: string, holding: Pick<Holding, "network" | "hash" | "time">, moved: { amount: number; token: string }, found: Beyond, extra: Partial<TrailStep> = {}) => step("bridge", from, to, holding, moved, {
    toNetwork: found.beyond, place: { kind: "bridge", name: found.via }, got: found.got ? { amount: readable(found.got.amount), token: found.got.symbol } : null, ...extra,
  });
  const end = (reason: TrailEnd["reason"], name: string | null = null, balance: TrailEnd["balance"] = null): TrailEvent => ({ type: "end", end: { reason, name, balance } });

  yield step("start", start.from, at.wallet, at, { amount: at.amount, token: at.coin.symbol }, { place, others: start.others });
  // The first transfer can go straight into a bridge.
  let crossing: Arrival | Beyond | null = null;
  // Some bridges on Solana take money in with an ordinary address.
  if (contract || place?.kind === "bridge" || (at.network === "solana" && !place)) {
    crossing = await source.crossed({ ...at, wallet: start.from }, { hash: at.hash, block: at.block, time: at.time, to: at.wallet, amount: at.amount, place, contract }).catch(() => null);
  }

  for (;;) {
    if (crossing && "beyond" in crossing) {
      yield left(start.from, at.wallet, at, { amount: at.amount, token: at.coin.symbol }, crossing);
      return yield end("bridge", crossing.via);
    }
    if (crossing) {
      yield step("bridge", start.from, crossing.wallet, at, { amount: at.amount, token: at.coin.symbol }, across(at.coin.symbol, crossing), crossing);
      at = crossing; place = knownPlace(at.wallet); contract = false; crossing = null;
    }
    if (place && place.kind !== "reported") return yield end(place.kind, place.name);
    if (steps >= MAX_TRAIL_STEPS || Date.now() > deadline) return yield end("limit");

    let flow: Awaited<ReturnType<TrailSource["outflows"]>>;
    try { flow = await source.outflows(at); } catch { return yield end("lost"); }
    if (flow.busy) return yield end("busy");
    const list = flow.list.filter(item => item.amount >= at.amount * TINY && item.to !== at.wallet);
    if (!list.length) {
      if (contract) return yield end("app");
      const left = await source.balance(at).catch(() => null);
      return yield left !== null && left < at.amount * 0.5 ? end("lost") : end("still", null, left === null ? null : { amount: readable(left), token: at.coin.symbol });
    }
    // Dozens of payments in a day: money of many people passes through here.
    if (at.time !== null && list.filter(item => item.time !== null && item.time < at.time! + 86_400).length >= 40) return yield end("busy");
    // Enough transfers to explain what arrived, then the largest of those.
    let sum = 0;
    const part = list.slice(0, 8).filter(item => { const wanted = sum < at.amount * ENOUGH; if (wanted) sum += item.amount; return wanted; });
    const out = part.reduce((best, item) => item.amount > best.amount ? item : best);
    // Most of it can still be there while small amounts leave. If it isn't, a small part must not pass for the whole.
    if (list.reduce((total, item) => total + item.amount, 0) < at.amount * 0.5) {
      const left = await source.balance(at).catch(() => null);
      return yield left !== null && left >= at.amount * 0.5 ? end("still", null, { amount: readable(left), token: at.coin.symbol }) : end("lost");
    }
    // This money is a drop in what this wallet sends on, so the next step would say little about it.
    if (out.amount > at.amount * 50) return yield end("busy");
    const others = part.length - 1, mixed = out.amount > at.amount * 1.02;

    const key = [at.network, at.wallet, at.coin.id].join();
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key)! > 2) return yield end("limit");

    const here = { network: at.network, hash: out.hash, time: out.time }, moved = { amount: out.amount, token: at.coin.symbol };
    const back = await source.received(at, out).catch(() => null);
    if (back) {
      yield step("swap", at.wallet, out.to, here, moved, { got: { amount: readable(back.amount), token: back.coin.symbol }, place: out.place, others, mixed });
      at = { ...at, coin: back.coin, amount: back.amount, hash: out.hash, block: out.block, time: out.time };
      place = null; contract = false;
      continue;
    }
    crossing = await source.crossed(at, out).catch(() => null);
    if (crossing && "beyond" in crossing) {
      yield left(at.wallet, out.to, here, moved, crossing, { others, mixed });
      return yield end("bridge", crossing.via);
    }
    if (crossing) {
      yield step("bridge", at.wallet, crossing.wallet, here, moved, { ...across(at.coin.symbol, crossing), others, mixed }, crossing);
      at = crossing; place = knownPlace(at.wallet); contract = false; crossing = null;
      continue;
    }
    yield step("move", at.wallet, out.to, here, moved, { place: out.place, others, mixed });
    at = { network: at.network, wallet: out.to, coin: { ...at.coin, account: out.account }, amount: out.amount, hash: out.hash, block: out.block, time: out.time };
    place = out.place; contract = out.contract && !out.place;
  }
}
