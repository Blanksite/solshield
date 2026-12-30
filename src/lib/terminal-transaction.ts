import { count, label, record, type Line, type Verdict } from "./terminal-text";

/** An amount that is ready to read, such as "5,000" and "USDC". */
export interface Amount { amount: string; token: string }

export interface TxFacts {
  kind: "transaction";
  network: string;
  status: "success" | "failed" | "pending" | "unknown";
  hoursAgo: number | null;
  fee: string | null;
  /** What the wallet that signed it gave and got. */
  sent: Amount[];
  got: Amount[];
  /** Taken out of someone else's wallet with a permission. */
  taken: Amount[];
  /** Moved between others, when the signer had no part in it. */
  other: Amount[];
  given: { token: string; unlimited: boolean; collection: boolean }[];
  removed: number;
  handedOver: boolean;
  attached: boolean;
  exploited: boolean;
  /** The wallet that got everything also paid the fee for the one that lost it. */
  receiverPaid: boolean;
  /** Transfers of nothing. They exist to put a lookalike address in someone's history. */
  empty: boolean;
  /** Coins that use a well-known name without being the real one. */
  fake: string[];
  /** Coins paid out inside the transaction that this check can't see. */
  partial: boolean;
}

const list = (amounts: Amount[]) => amounts.slice(0, 3).map(item => `${item.amount} ${item.token}`).join(", ") + (amounts.length > 3 ? ` +${amounts.length - 3}` : "");

function when(hours: number | null): Line[] {
  if (hours === null) return [];
  if (hours < 2) return [["This happened less than two hours ago."]];
  return [hours < 48 ? ["This happened about {0} hours ago.", hours] : ["This happened about {0} days ago.", Math.round(hours / 24)]];
}

export function txVerdict(facts: TxFacts): Verdict {
  const fee: Line[] = facts.fee ? [["The network fee was {0}.", facts.fee]] : [];
  const time = when(facts.hoursAgo);
  if (facts.status === "pending") return { level: "info", title: ["This transaction isn’t finished yet"], points: [["Nothing has moved so far. Check again in a few minutes."]] };
  if (facts.status === "failed") return { level: "info", title: ["This transaction failed"], points: [["Nothing moved. Only the network fee was paid."], ...fee, ...time] };
  if (facts.status === "unknown") return { level: "unfinished", title: ["We couldn’t finish this check"], points: [["We found this transaction, but couldn’t read what it did."]] };

  const points: Line[] = [];
  if (facts.attached) points.push(["It attached a contract we don’t recognize to a wallet. That contract can act for the whole wallet."]);
  if (facts.taken.length) points.push(["Someone used a permission to take {0} out of another wallet.", list(facts.taken)]);
  if (facts.handedOver) points.push(["It handed control of a token account to someone else."]);
  if (facts.exploited) points.push(["It used an app with a known hack or flaw."]);
  const danger = points.length > 0;
  for (const coin of facts.fake.slice(0, 2)) points.push(["The {0} in it isn’t the real {0}.", coin]);
  if (facts.empty) points.push(["It moved nothing at all. Scammers do this to put a lookalike address in your history. Never copy an address from there."]);
  const trick = !danger && points.length > 0, odd = facts.receiverPaid;
  if (facts.sent.length) points.push(["The wallet that signed it sent {0}.", list(facts.sent)]);
  if (facts.got.length) points.push([facts.sent.length ? "It got back {0}." : "The wallet that signed it received {0}.", list(facts.got)]);
  if (odd) points.push(["The wallet that got it also paid the network fee. Thieves with a stolen key do that. Exchanges do it too, but only with their own addresses."]);
  if (facts.other.length) points.push(["It moved {0} between other wallets.", list(facts.other)]);
  const wide = facts.given.filter(item => item.unlimited || item.collection);
  for (const item of facts.given.slice(0, 3)) points.push(item.collection ? ["It gave an app control over every NFT in a collection."]
    : [item.unlimited ? "It gave an app a permission without a limit on {0}." : "It gave an app a limited permission on {0}.", item.token]);
  if (facts.removed) points.push(["It removed a permission, which is a good thing."]);
  if (!points.length) points.push(["We saw no tokens move and no permissions change."]);
  if (facts.partial) points.push(["Coins paid out inside the transaction don’t show up here."]);
  points.push(...fee, ...time);
  return danger ? { level: "danger", title: ["This transaction needs your attention"], points }
    : trick ? { level: "look", title: ["This looks like a trick"], points }
    : odd ? { level: "look", title: ["This isn’t a normal payment"], points }
    : wide.length ? { level: "look", title: ["This transaction gave a permission"], points }
    : { level: "info", title: ["Here’s what this transaction did"], points };
}

function amounts(value: unknown): Amount[] {
  return (Array.isArray(value) ? value : []).slice(0, 8).flatMap(item => {
    const row = record(item), amount = typeof row.amount === "string" && /^(?:<?[\d,]{1,24}(?:\.\d{1,8})?[KMBT]?|some)$/.test(row.amount) ? row.amount : null;
    return amount ? [{ amount, token: label(row.token, 14) ?? "unnamed token" }] : [];
  });
}

export function cleanTransaction(raw: Record<string, unknown>): TxFacts {
  const status = (["success", "failed", "pending"] as const).find(item => item === raw.status) ?? "unknown";
  return {
    kind: "transaction", network: label(raw.network, 48) ?? "unknown network", status, hoursAgo: typeof raw.hoursAgo === "number" ? count(raw.hoursAgo) : null,
    fee: typeof raw.fee === "string" && /^<?[\d.,]{1,16} [A-Za-z]{2,8}$/.test(raw.fee) ? raw.fee : null,
    sent: amounts(raw.sent), got: amounts(raw.got), taken: amounts(raw.taken), other: amounts(raw.other),
    given: (Array.isArray(raw.given) ? raw.given : []).slice(0, 6).map(item => {
      const row = record(item);
      return { token: label(row.token, 14) ?? "unnamed token", unlimited: row.unlimited === true, collection: row.collection === true };
    }),
    removed: count(raw.removed), handedOver: raw.handedOver === true, attached: raw.attached === true, exploited: raw.exploited === true, receiverPaid: raw.receiverPaid === true, empty: raw.empty === true,
    fake: (Array.isArray(raw.fake) ? raw.fake : []).slice(0, 4).map(item => label(item, 14)).filter((item): item is string => !!item), partial: raw.partial === true,
  };
}
