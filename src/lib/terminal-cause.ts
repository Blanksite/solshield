import { count, label, one, type Line, type Verdict } from "./terminal-text";

/*
 * How did they get in? The blockchain shows who signed and what left the wallet. It can't show what happened on
 * someone's computer, so the page asks for that. Fixed rules turn both into the most likely cause.
 */

/** How the money left, as far as the transaction shows. */
export const WAYS = ["permission", "message", "attached", "signed", "sent", "unread"] as const;
export type Way = typeof WAYS[number];

export const SELF = ["yes", "no", "unsure"] as const;
export const WALLETS = ["different", "same", "one", "unsure"] as const;
export const HAPPENED = ["installed", "command", "typed", "stored", "shared", "none"] as const;
export type Self = typeof SELF[number];
export type Wallets = typeof WALLETS[number];
export type Happened = typeof HAPPENED[number];

export interface CauseEvidence {
  network: string;
  way: Way;
  /** The address looks like one this wallet used before. */
  lookalike: boolean;
  /** What left within hours for wallets this one never paid before: how many coins, in how many transactions, on how many networks. */
  coins: number;
  times: number;
  networks: number;
  minutes: number | null;
  /** How long before the theft the permission was given. */
  permissionDays: number | null;
  /** False when only this one transaction could be read. */
  history: boolean;
  /** Other wallets that lost money to the same one in the same way, among those we read. Null when we didn't look. */
  others: number | null;
}
export interface CauseAnswers { self: Self | null; wallets: Wallets | null; happened: Happened[] | null }
export interface CauseFacts extends CauseEvidence, CauseAnswers { kind: "cause" }

export type CauseQuestion = keyof CauseAnswers;
export const NO_ANSWERS: CauseAnswers = { self: null, wallets: null, happened: null };

export const QUESTIONS: Record<CauseQuestion, { text: Line; many?: boolean; options: { value: string; label: Line }[] }> = {
  self: { text: ["Did you confirm this in your wallet yourself?"], options: [
    { value: "yes", label: ["Yes, I did"] }, { value: "no", label: ["No, I didn’t touch it"] }, { value: "unsure", label: ["I’m not sure"] },
  ] },
  wallets: { text: ["Were other wallets of yours emptied too?"], options: [
    { value: "different", label: ["Yes, also one with a different recovery phrase"] }, { value: "same", label: ["Yes, but all with the same phrase"] },
    { value: "one", label: ["No, only this one"] }, { value: "unsure", label: ["I’m not sure"] },
  ] },
  happened: { text: ["Did any of this happen in the weeks before?"], many: true, options: [
    { value: "installed", label: ["I installed an app, game or update from a link"] },
    { value: "command", label: ["I pasted a command to fix something or prove I’m human"] },
    { value: "typed", label: ["I typed my recovery phrase on a website or in an app"] },
    { value: "stored", label: ["I kept the phrase as a photo, note or file"] },
    { value: "shared", label: ["I showed my screen or phrase to someone, like support"] },
    { value: "none", label: ["None of these"] },
  ] },
};

/**
 * Several networks, or one transaction after the other: whoever did this could sign for the whole wallet.
 * Many coins in one transaction don't count. A bad website can do that with one confirmation.
 */
export const swept = (facts: CauseEvidence) => facts.way !== "permission" && facts.way !== "message" && (facts.networks > 1 || facts.times > 3);
const hadKey = (facts: CauseEvidence & CauseAnswers) => facts.way === "attached" || (swept(facts) && facts.self !== "yes") || facts.self === "no" || facts.self === "unsure";

/** What only the owner knows. Null when there is enough to answer. */
export function nextQuestion(facts: CauseEvidence & CauseAnswers): CauseQuestion | null {
  // These two show in the transaction itself.
  if (facts.way === "permission" || facts.way === "message" || (facts.lookalike && !swept(facts))) return null;
  if (facts.self === null && facts.way !== "attached" && !swept(facts)) return "self";
  if (!hadKey(facts)) return null;
  return facts.wallets === null ? "wallets" : facts.happened === null ? "happened" : null;
}

export type Cause = "permission" | "message" | "lookalike" | "site" | "tricked" | "device" | "phrase" | "key" | "unclear";

export function causeOf(facts: CauseEvidence & CauseAnswers): { cause: Cause; also: "device" | "phrase" | null } {
  if (facts.way === "permission" || facts.way === "message") return { cause: facts.way, also: null };
  if (facts.lookalike && !swept(facts)) return { cause: "lookalike", also: null };
  if (!hadKey(facts)) return { cause: facts.way === "sent" ? "tricked" : "site", also: null };
  const did = new Set(facts.happened ?? []), has = (...items: Happened[]) => items.some(item => did.has(item));
  // Two phrases that leak on the same day usually had one thing in common: the device.
  const device = (has("installed") ? 2 : 0) + (has("command") ? 3 : 0) + (facts.wallets === "different" ? 2 : 0);
  const phrase = (has("typed") ? 3 : 0) + (has("shared") ? 2 : 0) + (has("stored") ? 1 : 0) + (facts.wallets === "same" ? 1 : 0);
  if (device >= 2 && device >= phrase) return { cause: "device", also: phrase >= 2 ? "phrase" : null };
  if (has("typed", "shared", "stored")) return { cause: "phrase", also: device >= 2 ? "device" : null };
  return { cause: facts.self === "unsure" && facts.way !== "attached" && !swept(facts) ? "unclear" : "key", also: null };
}

const TITLES: Record<Cause, Line> = {
  permission: ["They used a permission you gave"], message: ["You signed a message that gave it away"], lookalike: ["It went to a lookalike address"],
  site: ["A website got you to confirm it"], tricked: ["You were most likely tricked into sending it"], device: ["Your computer or phone was most likely hacked"],
  phrase: ["Your recovery phrase most likely leaked"], key: ["Someone has the key to this wallet"], unclear: ["Act as if someone has your key"],
};

const span = (minutes: number): Line => minutes < 2 ? ["This happened within a minute or two."] : minutes < 120 ? ["This happened within {0} minutes.", minutes] : ["This happened within {0} hours.", Math.round(minutes / 60)];

/** Why we think so. First what the blockchain shows, then what the person told us. */
export function causeVerdict(facts: CauseFacts): Verdict {
  const { cause, also } = causeOf(facts), did = new Set(facts.happened ?? []), points: Line[] = [];
  let quick: Line | null = null;
  const keyed = ["device", "phrase", "key", "unclear"].includes(cause);
  if (cause === "permission") {
    points.push(["Another wallet took the money. That only works with a permission from your wallet."]);
    if (facts.permissionDays !== null) points.push(facts.permissionDays < 1 ? ["You gave that permission less than a day before."] : one(facts.permissionDays, "You gave that permission a day before.", "You gave that permission {0} days before."));
  } else if (cause === "message") {
    points.push(["Your wallet didn’t send this. Someone used a message you signed, and that message was a permission."], ["Signing a message is free and looks harmless. Fake sites use that."]);
  } else if (cause === "lookalike") {
    points.push(["This address starts and ends like one you used before, but it’s a different one."], ["Scammers put lookalikes in your history and wait until you copy the wrong one."]);
  } else if (facts.way === "attached") points.push(["A contract we don’t recognize is attached to this wallet. Only you or someone with your key can do that."]);
  else if (facts.way !== "unread") points.push([keyed ? "Your own wallet signed this. If that wasn’t you, someone has the key." : "Your own wallet signed this, and you say that was you."]);
  if (keyed && swept(facts)) {
    points.push(facts.networks > 1 ? ["{0} coins left on {1} networks, right after each other.", facts.coins, facts.networks] : ["Money left this wallet {0} times, right after each other.", facts.times]);
    if (facts.minutes !== null) points.push(quick = span(facts.minutes));
  }
  if (facts.others) points.push(one(facts.others, "The same wallet took money from another wallet in the same way.", "The same wallet took money from at least {0} other wallets in the same way."));
  if (keyed && facts.wallets === "different") points.push(["Wallets with different phrases were emptied too. What they share is your device."]);
  if (keyed && facts.wallets === "same") points.push(["Only wallets with the same phrase were emptied."]);
  if (cause !== "device" && cause !== "phrase") did.clear();
  if (did.has("command")) points.push(["A command you paste can install a program that steals wallets. Real checks never ask for that."]);
  else if (did.has("installed")) points.push(["Fake apps, games and updates are a common way to steal wallets."]);
  if (did.has("typed")) points.push(["No real site or app asks for your phrase, except when you set up a wallet again."]);
  if (did.has("shared")) points.push(["Real support never asks to see your phrase or your screen."]);
  if (did.has("stored")) points.push(["A photo, note or file can be read by anyone who gets into your phone or cloud account."]);
  if (also) points.push([also === "phrase" ? "Your phrase may have leaked too. The steps below cover both." : "Your device may be infected too. The steps below cover both."]);
  if (cause === "key") points.push(["We can’t tell how they got it. It could be your phrase or your device, so treat both as unsafe."]);
  if (cause === "permission" || cause === "message") points.push(["Nothing here shows that your recovery phrase leaked."]);
  if (cause === "tricked") points.push(["Your wallet itself wasn’t broken into."]);
  if (!facts.history && facts.way !== "unread") points.push(["We could only read this one transaction, so we may be missing something."]);
  if (cause === "permission" || cause === "message") points.push(["Do you know the app that took it? Then this can be normal."]);
  else if (cause !== "lookalike") points.push(["The blockchain can’t show what happened on your device. This is the most likely cause, not proof."]);
  // A long list doesn't get read. How fast it went is what people can miss best.
  return { level: keyed ? "danger" : "look", title: TITLES[cause], points: points.length > 9 ? points.filter(point => point !== quick) : points };
}

/** What to do, in this order. */
export function causeSteps(facts: CauseFacts): Line[] {
  const { cause, also } = causeOf(facts);
  const report: Line = ["Follow the money and send the report to the exchange and the police."];
  const fresh: Line = ["Make a new wallet with a new phrase. Write it on paper, not in a photo or a file."];
  if (cause === "device" || cause === "key" || cause === "unclear" || also === "device") return [
    ["Turn off the internet on that device. Do the rest on another one that you trust."], fresh,
    ["Move what’s left from every wallet that was on that device or uses this phrase. Start with the most valuable."],
    ["Change your passwords, starting with your email, and log out everywhere."],
    ["Reset the device completely before you use it for crypto again. A virus scan can miss things."],
    ["Don’t send new money to the old wallet. It can be gone within seconds."], report,
  ];
  if (cause === "phrase") return [
    fresh, ["Move what’s left from every wallet with the old phrase. Start with the most valuable."],
    ["Never use the old phrase again. A new password doesn’t help, because they have the phrase."],
    ["Don’t send new money to the old wallet. It can be gone within seconds."],
    ...(facts.happened?.includes("stored") ? [["Delete the photo, note or file, and change the password of that account."] as Line] : []), report,
  ];
  if (cause === "permission" || cause === "message") return [
    ["Remove the permission now, or they can come back for more of the same token."],
    ["Paste your wallet address here and check the other permissions."],
    ["Did other coins leave too? Then move the rest to a new wallet with a new phrase."], report,
  ];
  if (cause === "site") return [
    ["Close that website and don’t confirm anything else on it."], ["Paste your wallet address here and remove the permissions you don’t know."],
    ["Did you also type your phrase there? Then move everything to a new wallet with a new phrase."], report,
  ];
  if (cause === "lookalike") return [
    ["Don’t copy addresses from your history. Copy them from the person or app you want to pay."], ["Compare the whole address before you send, not only the start and end."], report,
  ];
  return [
    ["Don’t send more, not even a fee to get it back. That’s part of the scam."], ["Save the chat, the profile and the website as proof. Then block them."], report,
  ];
}

const oneOf = <T extends string>(list: readonly T[], value: unknown) => list.find(item => item === value) ?? null;

export function cleanEvidence(raw: Record<string, unknown>): CauseEvidence {
  const maybe = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? count(value) : null;
  return {
    network: label(raw.network, 48) ?? "unknown network", way: oneOf(WAYS, raw.way) ?? "unread", lookalike: raw.lookalike === true,
    coins: count(raw.coins), times: count(raw.times), networks: count(raw.networks), minutes: maybe(raw.minutes), permissionDays: maybe(raw.permissionDays), history: raw.history === true, others: maybe(raw.others),
  };
}

export function cleanCause(raw: Record<string, unknown>): CauseFacts {
  return {
    kind: "cause", ...cleanEvidence(raw), self: oneOf(SELF, raw.self), wallets: oneOf(WALLETS, raw.wallets),
    happened: Array.isArray(raw.happened) ? HAPPENED.filter(item => (raw.happened as unknown[]).includes(item)) : null,
  };
}

