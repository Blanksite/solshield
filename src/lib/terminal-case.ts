import { causeOf, causeSteps, type CauseFacts } from "./terminal-cause";
import { one, record, type Line, type Verdict, type VerdictLevel } from "./terminal-text";
import type { CoinFacts } from "./terminal-token";
import type { TrailFacts } from "./terminal-trail";
import type { TxFacts } from "./terminal-transaction";
import type { LinkFacts, TerminalFacts, WalletFacts } from "./wallet-terminal";

/* One answer from several checks. Fixed rules choose what comes first and what to do, like for every single check. */

export const ABOUT = ["lost", "scam", "buy", "wallet", "phrase", "question", "other"] as const;
export type About = typeof ABOUT[number];
export type CasePart = WalletFacts | LinkFacts | CoinFacts | TxFacts | TrailFacts | CauseFacts;
export interface CaseFacts {
  kind: "case"; about: About; parts: CasePart[];
  /** We looked for the payment they didn't make and didn't find it. */
  unfound: boolean;
}

const part = <K extends CasePart["kind"]>(facts: CaseFacts, kind: K) => facts.parts.find((item): item is Extract<CasePart, { kind: K }> => item.kind === kind);
const ORDER: VerdictLevel[] = ["danger", "look", "unfinished", "info", "clear", "unused"];
const open = (wallet: WalletFacts) => wallet.exploited + wallet.personalMajor + wallet.unlimited;

function trailLine({ end, steps }: TrailFacts): Line {
  if (end.reason === "exchange") return ["The money is at {0} now. They can sometimes freeze it.", end.name ?? "an exchange"];
  if (end.reason === "still") return ["The money hasn’t moved on yet. It’s still in the last wallet we saw."];
  if (end.name) return ["We followed the money to {0}, and can’t see any further.", end.name];
  return one(steps.length, "We followed the money for one step, and can’t see any further.", "We followed the money for {0} steps, and can’t see any further.");
}

function walletLines(wallet: WalletFacts): Line[] {
  if (wallet.attachedUnknown.length) return [["A contract we don’t recognize can act for this wallet. Don’t send money there."]];
  if (wallet.exploited || wallet.personalMajor) return [["This wallet still has a permission that can take more. Remove it first."]];
  if (wallet.unlimited) return [one(wallet.unlimited, "1 permission without a limit is still open on this wallet.", "{0} permissions without a limit are still open on this wallet.")];
  return wallet.checked.length && !wallet.incomplete.length ? [["We found no permission that can take more from this wallet."]] : [["We couldn’t read every permission of this wallet. Check it again later."]];
}

const KNOWN_APP = "Do you know the app that took it? Then this can be normal.";
const linkLine = (level: VerdictLevel): Line => level === "danger" ? ["The link you sent is a scam, or looks a lot like one."]
  : level === "look" ? ["The link you sent has warning signs."] : ["We saw no warning signs on the link, but that doesn’t prove it’s fine."];

export function caseVerdict(facts: CaseFacts, verdictOf: (part: TerminalFacts) => Verdict): Verdict {
  const wallet = part(facts, "wallet"), link = part(facts, "link"), trail = part(facts, "trail"), cause = part(facts, "cause");
  if (facts.about === "phrase") return { level: "danger", title: ["Move everything out of that wallet now"], points: [
    ["Whoever has your recovery phrase can open every wallet that comes from it."], ["A new password for your wallet app doesn’t stop them."],
    ...(wallet ? walletLines(wallet).slice(0, open(wallet) ? 1 : 0) : []), ...(link ? [linkLine(verdictOf(link).level)] : []),
  ] };
  // How it happened matters most. Where the money is comes next.
  const lead = cause && cause.way !== "unread" ? cause : trail ?? [...facts.parts].sort((a, b) => ORDER.indexOf(verdictOf(a).level) - ORDER.indexOf(verdictOf(b).level))[0];
  const unfound: Line = ["No payment in the recent history of this wallet stood out."];
  if (!lead && facts.about === "scam") return { level: "look", title: ["Treat it as a scam until you can check it"], points: [
    ["We can’t look up a person. These rules work for almost every scam."], ["Someone who messages you first about crypto is almost always a scammer."],
    ["Nobody can get stolen coins back for a fee."], ["Real support never asks for your recovery phrase, and never asks you to connect your wallet."],
  ] };
  if (!lead) return facts.unfound ? { level: "unfinished", title: ["We didn’t find that payment"], points: [unfound, ["It can be older, on a network we don’t read, or in another wallet."]] }
    : { level: "unfinished", title: ["We need a bit more to help you"], points: [["Without an address, a link or a transaction there is nothing to check."]] };
  const main = verdictOf(lead);
  const rest: Line[] = [
    ...(trail && lead !== trail ? [trailLine(trail)] : []), ...(wallet && lead !== wallet ? walletLines(wallet) : []),
    ...(link && lead !== link ? [linkLine(verdictOf(link).level)] : []), ...(facts.unfound ? [unfound] : []),
  ];
  // Two warnings together weigh as much as the worst one.
  const level = [main.level, ...facts.parts.map(item => verdictOf(item).level)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0];
  // They already told us that they didn't do this.
  const points = facts.about === "lost" ? main.points.filter(([text]) => text !== KNOWN_APP) : main.points;
  return { level, title: main.title, points: [...points.slice(0, Math.max(3, 7 - rest.length)), ...rest] };
}

const REPORT = "Follow the money and send the report to the exchange and the police.", OTHERS = "Paste your wallet address here and check the other permissions.";
const CLEAN: Line = ["Remove the permissions you don’t need in Wallet Detox."];

/** What to do, in this order. */
export function caseStepsFor(facts: CaseFacts, verdictOf: (part: TerminalFacts) => Verdict): Line[] {
  const wallet = part(facts, "wallet"), link = part(facts, "link"), trail = part(facts, "trail"), cause = part(facts, "cause"), coin = part(facts, "token");
  const report: Line[] = !trail ? [] : trail.end.reason === "exchange" ? [["Copy the report and send it to {0} today. Then go to the police with it.", trail.end.name ?? "the exchange"]]
    : [["Copy the report and go to the police with it."]];
  if (facts.about === "phrase") return [
    ["Make a new wallet with a new phrase. Write it on paper, not in a photo or a file."], ["Move what’s left from every wallet with the old phrase. Start with the most valuable."],
    ["Never use the old phrase again. A new password doesn’t help, because they have the phrase."], ["Don’t send new money to the old wallet. It can be gone within seconds."], ...report,
  ];
  if (facts.about === "scam" && !facts.parts.length) return [["Don’t pay, don’t connect your wallet and don’t sign anything."], ["Add a screenshot of the chat here and I’ll look at it."], ["Did they send you a link? Paste it here before you open it."]];
  if (cause && cause.way !== "unread") {
    const permission = ["permission", "message"].includes(causeOf(cause).cause);
    return causeSteps(cause).flatMap(line => line[0] === REPORT ? trail ? report : [line]
      : line[0] === OTHERS && wallet ? wallet.permissions > 1 ? [CLEAN] : [] : [line]).concat(!permission && wallet && open(wallet) && causeOf(cause).cause === "site" ? [CLEAN] : []);
  }
  const bad = link && ["danger", "look"].includes(verdictOf(link).level);
  const steps: Line[] = [
    ...(bad ? [["Don’t connect your wallet there, and don’t sign anything."], ["Did you already connect or sign? Remove the permission in Wallet Detox."], ["Did you type your recovery phrase there? Move everything to a new wallet with a new phrase."]] as Line[] : []),
    ...(wallet?.permissions && !bad ? [CLEAN] : []), ...(coin && ["danger", "look"].includes(verdictOf(coin).level) ? [["Don’t buy it until you can explain every point above."]] as Line[] : []), ...report,
  ];
  if (facts.unfound || (facts.about === "lost" && !steps.length)) steps.push(["Open the activity in your wallet and tap the payment you didn’t make."], ["Copy its transaction link and paste it here. I’ll go on from there."]);
  return steps;
}

/** `clean` is the cleaner for one check, so this file doesn't have to know them all. */
export function cleanCaseFacts(raw: Record<string, unknown>, clean: (value: unknown) => TerminalFacts | null): CaseFacts {
  return {
    kind: "case", about: ABOUT.find(item => item === raw.about) ?? "wallet", unfound: raw.unfound === true,
    parts: (Array.isArray(raw.parts) ? raw.parts : []).slice(0, 6).flatMap(item => {
      const kind = record(item).kind, facts = kind === "case" || kind === "image" ? null : clean(item);
      return facts ? [facts as CasePart] : [];
    }),
  };
}
