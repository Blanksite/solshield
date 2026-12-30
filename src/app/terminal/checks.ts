import type { Eip7702MultiChainReport } from "@/lib/eip7702-inspector";
import type { EvmDetoxReport } from "@/lib/evm-detox";
import type { CoinFacts } from "@/lib/terminal-token";
import type { TrailEvent } from "@/lib/terminal-trail";
import type { WalletDetoxReport } from "@/lib/wallet-detox";
import { addEvmReport, emptyWalletFacts, planEvmCheck, solanaFacts, type Line, type NetworkToCheck, type WalletFacts } from "@/lib/wallet-terminal";

/* The checks themselves. The page shows every step of them, Perisai only what came out. */

export type StepState = "run" | "ok" | "warn" | "fail";
export interface Step { id: string; label: Line; state: StepState; note?: Line }
export interface Progress { set: (step: Step) => void; clear: () => void }

/** Too many requests. `limit` says whose daily number ran out, if that is the reason. */
export class Busy extends Error { constructor(readonly limit?: "yours" | "everyone") { super("Busy"); } }

export async function post<T>(url: string, body: unknown, signal: AbortSignal, seconds: number): Promise<T> {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)]),
  });
  const data = await response.json().catch(() => null);
  if (response.status === 429) throw new Busy(data?.limit);
  if (!response.ok || !data || data.ok === false) throw new Error("Unavailable");
  return data as T;
}

/** One JSON object per line, as they arrive. */
export async function* trailEvents(id: string, signal: AbortSignal): AsyncGenerator<TrailEvent> {
  const response = await fetch("/api/terminal/trail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }), signal: AbortSignal.any([signal, AbortSignal.timeout(70_000)]) });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    if (response.status === 429) throw new Busy(data?.limit);
    throw new Error("Unavailable");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ""; ;) {
    const { value, done } = await reader.read();
    const lines = (rest + (value ?? "")).split("\n");
    rest = done ? "" : lines.pop() ?? "";
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as TrailEvent;
    if (done) return;
  }
}

/** Null when it isn't a token, or when that can't be looked up right now. The wallet check then goes on as usual. */
const findToken = (address: string, family: "evm" | "solana", signal: AbortSignal) =>
  post<{ facts: CoinFacts | null }>("/api/terminal/token", { address, family }, signal, 30).then(result => result.facts, () => null);
const stopped = (signal: AbortSignal) => { if (signal.aborted) throw new Error("Stopped"); };

async function loadEvm(address: string, networks: NetworkToCheck[], signal: AbortSignal, { set }: Progress): Promise<WalletFacts | CoinFacts> {
  const attached: Line = ["Contracts attached to this wallet"], kind: Line = ["What this address is"];
  set({ id: "attached", label: attached, state: "run" });
  const report = await post<Eip7702MultiChainReport>("/api/eip7702", { address }, signal, 30).catch(() => null);
  stopped(signal);
  const plan = planEvmCheck(Array.isArray(report?.statuses) ? report : null, networks);
  let found = plan.facts;
  set({
    id: "attached", label: attached, state: !found.attachedChecked ? "fail" : found.attachedUnknown.length ? "warn" : "ok",
    note: !found.attachedChecked ? ["not available"] : found.attachedUnknown.length ? ["unknown contract"] : found.attachedKnown.length ? ["{0}", found.attachedKnown.join(", ")] : ["none"],
  });
  if (found.contract) {
    set({ id: "kind", label: kind, state: "run" });
    const coin = await findToken(address, "evm", signal);
    stopped(signal);
    set({ id: "kind", label: kind, state: "ok", note: [coin ? "a token" : "a contract"] });
    if (coin) return coin;
  }
  for (const { key, name } of plan.networks) set({ id: key, label: ["Permissions on {0}", name], state: "run" });
  await Promise.all(plan.networks.map(async network => {
    const { key, name } = network;
    const result = await post<{ report: EvmDetoxReport }>("/api/wallet-detox", { address, chain: key, localSummary: true }, signal, 60).catch(() => null);
    if (signal.aborted) return;
    const before = found;
    found = addEvmReport(before, network, result?.report ?? null);
    const total = found.permissions - before.permissions, risky = found.unlimited - before.unlimited + found.exploited - before.exploited + found.personal - before.personal;
    set({
      id: key, label: ["Permissions on {0}", name], state: !result?.report ? "fail" : risky ? "warn" : found.incomplete.includes(name) ? "fail" : "ok",
      note: !result?.report ? ["not available"] : total ? ["found: {0}", total] : found.incomplete.includes(name) ? ["not complete"] : ["none"],
    });
  }));
  return found;
}

async function loadSolana(address: string, signal: AbortSignal, { set, clear }: Progress): Promise<WalletFacts | CoinFacts> {
  const kind: Line = ["What this address is"], label: Line = ["Permissions on {0}", "Solana"], tokens: Line = ["Tokens in this wallet"];
  set({ id: "kind", label: kind, state: "run" });
  const coin = await findToken(address, "solana", signal);
  stopped(signal);
  if (coin) {
    set({ id: "kind", label: kind, state: "ok", note: ["a token"] });
    return coin;
  }
  clear();
  set({ id: "solana", label, state: "run" });
  set({ id: "tokens", label: tokens, state: "run" });
  const result = await post<{ report: WalletDetoxReport }>("/api/wallet-detox", { address, localSummary: true }, signal, 60).catch(() => null);
  stopped(signal);
  if (!result?.report) {
    set({ id: "solana", label, state: "fail", note: ["not available"] });
    set({ id: "tokens", label: tokens, state: "fail", note: ["not available"] });
    return { ...emptyWalletFacts("solana"), incomplete: ["Solana"] };
  }
  const found = solanaFacts(result.report);
  set({ id: "solana", label, state: found.permissions ? "warn" : "ok", note: found.permissions ? ["found: {0}", found.permissions] : ["none"] });
  set({
    id: "tokens", label: tokens, state: found.tokens.length ? "warn" : found.incomplete.length ? "fail" : "ok",
    note: found.tokens.length ? ["to look at: {0}", found.tokens.length] : found.incomplete.length ? ["not complete"] : ["checked: {0}", result.report.totalTokenAccounts],
  });
  return found;
}

export const loadAddress = (address: string, networks: NetworkToCheck[], signal: AbortSignal, progress: Progress = { set: () => undefined, clear: () => undefined }) =>
  address.startsWith("0x") ? loadEvm(address, networks, signal, progress) : loadSolana(address, signal, progress);
