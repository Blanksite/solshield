import type { Amount } from "./terminal-transaction";
import { count, label, one, record, type Line, type Verdict } from "./terminal-text";

/* What the terminal knows after it followed money. Safe to use in the browser and on the server. */

export type PlaceKind = "exchange" | "mixer" | "bridge" | "app" | "reported";
/** What public lists say about an address. */
export interface Place { kind: PlaceKind; name: string }

export type TrailStepKind = "start" | "move" | "swap" | "bridge";
export interface TrailStep extends Amount {
  kind: TrailStepKind;
  network: string;
  /** Milliseconds. */
  time: number | null;
  /** What came back when the money was changed into another coin. */
  got: Amount | null;
  /** Where the money is after this step. */
  place: Place | null;
  /** The network a bridge brought it to. */
  toNetwork: string | null;
  /** Smaller parts that went somewhere else around the same time. */
  others: number;
  /** More left than arrived, so other money was in that wallet too. */
  mixed: boolean;
}
/** The addresses behind a step. They are shown to the person and never sent to the AI. */
export interface TrailProof { from: string; to: string; hash: string; url: string;
  /** The other side of a bridge. */
  arrived?: { hash: string; url: string } }

export type TrailEndReason = "exchange" | "mixer" | "bridge" | "app" | "still" | "busy" | "lost" | "limit";
export interface TrailEnd { reason: TrailEndReason; name: string | null; balance: Amount | null }

export interface TrailFacts { kind: "trail"; steps: TrailStep[]; end: TrailEnd }

export type TrailEvent =
  | { type: "step"; step: TrailStep; proof: TrailProof }
  | { type: "end"; end: TrailEnd }
  /** There was nothing to follow, or the transaction could not be read. */
  | { type: "none"; reason: "missing" | "nothing" }
  | { type: "error" };

export const MAX_TRAIL_STEPS = 12;

/** How long after the step before it. */
export function gap(from: number | null, to: number | null): Line | null {
  if (from === null || to === null || to < from) return null;
  const minutes = Math.round((to - from) / 60_000);
  if (minutes < 1) return ["seconds later"];
  if (minutes < 120) return one(minutes, "1 minute later", "{0} minutes later");
  return minutes < 2880 ? ["{0} hours later", Math.round(minutes / 60)] : ["{0} days later", Math.round(minutes / 1440)];
}

const money = (item: Amount) => `${item.amount} ${item.token}`;

/** One line per step, for the screen. */
export function stepLine(step: TrailStep): Line {
  if (step.kind === "swap") return step.got ? ["Changed {0} into {1}", money(step), money(step.got)] : ["Changed {0} into another coin", money(step)];
  if (step.kind === "bridge" && step.toNetwork && step.got) return ["Moved {0} to {1} as {2}", money(step), step.toNetwork, money(step.got)];
  if (step.kind === "bridge") return step.toNetwork ? ["Moved {0} to {1}", money(step), step.toNetwork] : ["Sent {0} to another network", money(step)];
  if (step.place && step.place.kind !== "reported") return ["Sent {0} to {1}", money(step), step.place.name];
  return [step.kind === "start" ? "{0} left the first wallet" : "Sent {0} to a new wallet", money(step)];
}

export function trailVerdict(facts: TrailFacts): Verdict {
  const { steps, end } = facts, name = end.name ?? "", last = steps.at(-1);
  const points: Line[] = [];
  const proof: Line = ["Only they can freeze it. Send them the report below, today if you can, and tell the police too."];
  const swaps = steps.filter(step => step.kind === "swap").length, networks = new Set(steps.flatMap(step => [step.network, ...(step.toNetwork ? [step.toNetwork] : [])]));
  const about: Line[] = [
    ...(networks.size > 1 ? [["It crossed to another network: {0}.", [...networks].join(", ")] as Line] : []),
    ...(swaps ? [one(swaps, "It was changed into another coin once.", "It was changed into other coins {0} times.")] : []),
    ...(steps.some(step => step.place?.kind === "reported") ? [["One of these wallets is on a public list of reported thefts and scams."] as Line] : []),
    ...(steps.some(step => step.mixed) ? [["Other money was mixed in along the way, so from there on not all of it is this money."] as Line] : []),
    ...(steps.some(step => step.others > 0) ? [["It was split up. We followed the largest part."] as Line] : []),
  ];
  const unsure: Line = ["This shows where the money went, not who took it."];
  if (end.reason === "exchange") return { level: "look", title: ["The money went to {0}", name], points: [["{0} is an exchange. It knows who owns the account that received this money.", name], proof, ...about, unsure] };
  if (end.reason === "still") return { level: "look", title: ["The money hasn’t moved on yet"], points: [
    end.balance ? ["The last wallet still holds {0}.", money(end.balance)] : ["We saw no money leave the last wallet."], ["Check again later. Once it reaches an exchange, that exchange can sometimes freeze it."], ...about, unsure] };
  if (end.reason === "mixer") return { level: "info", title: ["The trail ends at a mixer"], points: [["{0} mixes money from many people, so nobody can see on the blockchain which part comes out where.", name], ["Give the police the report below. They can still match amounts and times."], ...about, unsure] };
  if (end.reason === "bridge") return { level: "info", title: name ? ["It left through {0}", name] : ["It left for another network"], points: [last?.kind === "bridge" && last.toNetwork ? ["It came out on {0}. We can’t follow it there yet.", last.toNetwork] : ["This service moves money to other networks. We couldn’t match the other side yet."], ["Their support can look up the transfer when you send them the report below."], ...about, unsure] };
  if (end.reason === "app") return { level: "info", title: name ? ["The money went into {0}", name] : ["The money went into an app"], points: [["Money of many people sits together there, so we can’t follow this part any further."], ...about, unsure] };
  if (end.reason === "busy") return { level: "info", title: ["It went into a very busy wallet"], points: [["So much money goes through this wallet that we can’t tell which part is this money. It’s often an exchange or a service."], ["Send the report below to the exchanges you know and ask if this wallet is theirs."], ...about, unsure] };
  if (end.reason === "limit") return { level: "info", title: ["The trail goes on"], points: [["We stopped after {0} steps. Paste the last transaction here to go on from there.", steps.length], ...about, unsure] };
  return { level: "info", title: ["We lost the trail"], points: [[last && steps.length > 1 ? "We followed it this far, but couldn’t read what happened next." : "We couldn’t read what happened after the first step."], ["Try again in a few minutes."], ...about, unsure] };
}

const AMOUNT = /^(?:<?[\d,]{1,24}(?:\.\d{1,8})?|some)$/;
function amount(value: unknown): Amount | null {
  const row = record(value);
  return typeof row.amount === "string" && AMOUNT.test(row.amount) ? { amount: row.amount, token: label(row.token, 14) ?? "unnamed token" } : null;
}
const PLACES = ["exchange", "mixer", "bridge", "app", "reported"] as const;
const REASONS = ["exchange", "mixer", "bridge", "app", "still", "busy", "lost", "limit"] as const;

export function cleanTrail(raw: Record<string, unknown>): TrailFacts | null {
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).slice(0, MAX_TRAIL_STEPS).flatMap((item): TrailStep[] => {
    const row = record(item), moved = amount(row), kind = (["start", "move", "swap", "bridge"] as const).find(value => value === row.kind);
    const place = record(row.place), where = PLACES.find(value => value === place.kind), name = label(place.name);
    return moved && kind ? [{
      ...moved, kind, network: label(row.network, 48) ?? "unknown network", time: typeof row.time === "number" && Number.isSafeInteger(row.time) && row.time > 0 ? row.time : null,
      got: amount(row.got), place: where && name ? { kind: where, name } : null, toNetwork: label(row.toNetwork, 48), others: count(row.others), mixed: row.mixed === true,
    }] : [];
  });
  const end = record(raw.end), reason = REASONS.find(value => value === end.reason);
  return steps.length && reason ? { kind: "trail", steps, end: { reason, name: label(end.name), balance: amount(end.balance) } } : null;
}

/** Plain text with every address and transaction, for an exchange or the police. In English, because that's what they read. */
export function trailReport(facts: TrailFacts, proofs: TrailProof[], now = new Date()): string {
  const utc = (time: number) => new Date(time).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const fill = ([text, ...values]: Line) => text.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
  const what = (step: TrailStep) => step.kind === "swap" ? `Changed ${money(step)} into ${step.got ? money(step.got) : "another coin"}`
    : step.kind === "bridge" ? `Moved ${money(step)} to ${step.toNetwork ?? "another network"}${step.got ? ` as ${money(step.got)}` : ""}` : `Transfer of ${money(step)}`;
  return [
    "MONEY TRAIL", `Made with SolShield on ${utc(now.getTime())}, from public blockchain records.`, "",
    `Result: ${fill(trailVerdict(facts).title)}.`, "",
    ...facts.steps.flatMap((step, index) => {
      const proof = proofs[index];
      return [
        `${index + 1}. ${what(step)} on ${step.network}`, ...(step.time ? [`   Time: ${utc(step.time)}`] : []),
        ...(proof ? [`   From: ${proof.from}`, `   To: ${proof.to}${step.place ? ` (${step.place.name})` : ""}`, `   Transaction: ${proof.hash}`, `   ${proof.url}`, ...(proof.arrived ? [`   Arrived with: ${proof.arrived.hash}`, `   ${proof.arrived.url}`] : [])] : []),
        ...(step.others ? ["   Smaller parts went to other addresses. This is the largest part."] : []), ...(step.mixed ? ["   More left this wallet than arrived, so other money was mixed in."] : []), "",
      ];
    }),
    "Names of exchanges and services come from public lists. This shows where money went, not who controls an address.", "https://sol-shield.xyz/terminal",
  ].join("\n");
}
