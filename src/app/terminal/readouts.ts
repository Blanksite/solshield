import { swept } from "@/lib/terminal-cause";
import type { Line, TerminalFacts } from "@/lib/wallet-terminal";

export interface Readout { value: string; label: Line }

const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const age = (days: number): Readout => days < 60 ? { value: String(days), label: [days === 1 ? "day old" : "days old"] }
  : days < 730 ? { value: String(Math.round(days / 30.44)), label: ["months old"] } : { value: String(Math.floor(days / 365.25)), label: ["years old"] };

/** The numbers that matter most, at most three, so a result can be read from across the room. */
export function readouts(facts: TerminalFacts): Readout[] {
  const list: Readout[] = [];
  // The numbers of the check that says most: the money first, then how much was taken.
  if (facts.kind === "case") return facts.parts.filter(part => part.kind !== "link" && part.kind !== "transaction").sort((a, b) => ["trail", "cause", "token", "wallet"].indexOf(a.kind) - ["trail", "cause", "token", "wallet"].indexOf(b.kind)).map(readouts).find(found => found.length) ?? [];
  if (facts.kind === "wallet") {
    if (!facts.checked.length) return [];
    list.push({ value: String(facts.permissions), label: ["permissions"] });
    if (facts.permissions) list.push({ value: String(facts.unlimited), label: ["without a limit"] });
    if (facts.family === "evm") list.push({ value: String(facts.checked.length), label: ["networks read"] });
    else if (facts.tokens.length) list.push({ value: String(facts.tokens.length), label: ["tokens to look at"] });
  } else if (facts.kind === "link") {
    if (facts.ageDays !== null) list.push(age(facts.ageDays));
  } else if (facts.kind === "token") {
    if (facts.liquidityUsd !== null) list.push({ value: "$" + short.format(facts.liquidityUsd), label: ["to trade against"] });
    if (facts.marketDays !== null) list.push(age(facts.marketDays));
    if (facts.topPct !== null) list.push({ value: Math.round(facts.topPct) + "%", label: ["held by five wallets"] });
  } else if (facts.kind === "trail") {
    const [first] = facts.steps, last = facts.steps.at(-1)!;
    list.push({ value: `${first.amount} ${first.token}`, label: ["followed"] }, { value: String(facts.steps.length), label: [facts.steps.length === 1 ? "step" : "steps"] });
    if (first.time !== null && last.time !== null && last.time > first.time) {
      const minutes = Math.round((last.time - first.time) / 60_000);
      list.push(minutes < 120 ? { value: String(Math.max(1, minutes)), label: [minutes < 2 ? "minute on the way" : "minutes on the way"] } : minutes < 2880 ? { value: String(Math.round(minutes / 60)), label: ["hours on the way"] } : { value: String(Math.round(minutes / 1440)), label: ["days on the way"] });
    }
  } else if (facts.kind === "cause") {
    if (!swept(facts)) return [];
    list.push({ value: String(facts.coins), label: [facts.coins === 1 ? "coin taken" : "coins taken"] }, { value: String(facts.networks), label: [facts.networks === 1 ? "network" : "networks"] });
    if (facts.minutes !== null) list.push(facts.minutes < 120 ? { value: String(Math.max(1, facts.minutes)), label: [facts.minutes < 2 ? "minute" : "minutes"] } : { value: String(Math.round(facts.minutes / 60)), label: ["hours"] });
  } else if (facts.kind === "transaction") {
    const main = facts.taken[0] ? { from: facts.taken[0], label: "taken" } : facts.sent[0] ? { from: facts.sent[0], label: "sent" } : facts.got[0] ? { from: facts.got[0], label: "received" } : null;
    if (main) list.push({ value: `${main.from.amount} ${main.from.token}`, label: [main.label] });
    if (facts.hoursAgo !== null) list.push(facts.hoursAgo < 48 ? { value: String(facts.hoursAgo), label: ["hours ago"] } : { value: String(Math.round(facts.hoursAgo / 24)), label: ["days ago"] });
    if (facts.fee) list.push({ value: facts.fee, label: ["network fee"] });
  }
  return list.slice(0, 3);
}

/** Lines that only repeat a number shown above them. */
export const SHOWN_AS_NUMBER = new Set(["The network fee was {0}.", "This happened about {0} hours ago.", "This happened about {0} days ago.", "This address is about {0} months old.", "This address is about {0} years old.", "This address is about a month old.",
  "This happened within a minute or two.", "This happened within {0} minutes.", "This happened within {0} hours."]);
