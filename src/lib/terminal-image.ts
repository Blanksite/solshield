import { record, siteCopy, label, type Line, type Verdict } from "./terminal-text";

const TRICKS = {
  FAKE_AIRDROP_DRAINER: "It looks like a fake airdrop or giveaway.",
  SEED_PHRASE_PHISHING: "It tries to get someone’s recovery phrase.",
  TYPOSQUAT_DAPP: "It looks like a fake copy of a real site.",
  FAKE_SUPPORT_DM: "It looks like a scammer who pretends to be support.",
  MALICIOUS_SIGN_PROMPT: "It asks you to sign something that can empty your wallet.",
  QR_CODE_PHISHING: "It wants you to scan a code that can lead to a fake site.",
  PROMPT_INJECTION_TRAP: "It holds text that is meant to fool AI checkers.",
} as const;
export type ImageTrick = keyof typeof TRICKS;

export interface ImageFacts {
  kind: "image";
  /** "unread" when no model could read it. That says nothing about the risk. */
  risk: "high" | "some" | "low" | "unread";
  trick: ImageTrick | null;
  /** Who the sender pretends to be. */
  brand: string | null;
  /** The picture shows a recovery phrase or private key. Its text is never kept. */
  secret: boolean;
  links: { host: string; found: "reported" | "copy" | "known" | "unknown"; brand: string | null }[];
  /** What the AI read, for questions afterwards. The sender wrote this and can lie. */
  seen: string;
}

export function imageVerdict(facts: ImageFacts): Verdict {
  if (facts.secret) return {
    level: "danger", title: ["This picture shows a recovery phrase"],
    points: [["Anyone who has it can take everything in that wallet. Never send it to anyone, not even us."], ["If someone else saw it, move everything to a new wallet with a new phrase now."]],
  };
  if (facts.risk === "unread") return { level: "unfinished", title: ["We couldn’t read this picture"], points: [["That says nothing about the risk. Don’t click or sign anything until you know who sent it."]] };
  const points: Line[] = [];
  if (facts.trick) points.push([TRICKS[facts.trick]]);
  if (facts.brand && facts.risk !== "low") points.push(["It uses the name {0}. Check with them through their official site.", facts.brand]);
  for (const { host, found, brand } of facts.links.slice(0, 3)) points.push(found === "reported" ? ["{0} is on a public list of scam sites.", host]
    : found === "copy" ? brand ? ["{0} looks like a copy of {1}.", host, brand] : ["{0} has signs of a scam.", host]
    : found === "known" ? ["{0} is an address we know.", host] : ["We don’t know {0}. Paste the link here to check it.", host]);
  if (facts.risk === "high" || facts.links.some(link => link.found === "reported" || link.found === "copy")) return {
    level: "danger", title: ["This looks like a scam"], points: [...points, ["Don’t click, reply, connect your wallet or sign anything."]],
  };
  if (facts.risk === "some") return { level: "look", title: ["Be careful with this one"], points: [...points, ["Don’t click or sign anything until you’re sure who sent it."]] };
  return { level: "unfinished", title: ["We saw no clear signs of a scam"], points: [...points, ["A picture doesn’t show everything, so this is no guarantee."]] };
}

export function cleanImage(raw: Record<string, unknown>): ImageFacts {
  const secret = raw.secret === true;
  return {
    kind: "image", risk: (["high", "some", "low"] as const).find(item => item === raw.risk) ?? "unread",
    trick: (Object.keys(TRICKS) as ImageTrick[]).find(item => item === raw.trick) ?? null, brand: label(raw.brand), secret,
    links: (Array.isArray(raw.links) ? raw.links : []).slice(0, 5).flatMap(item => {
      const row = record(item), host = typeof row.host === "string" && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(row.host) && row.host.length <= 120 ? row.host.toLowerCase() : null;
      return host ? [{ host, found: (["reported", "copy", "known"] as const).find(value => value === row.found) ?? "unknown", brand: label(row.brand) }] : [];
    }),
    seen: secret ? "" : siteCopy(raw.seen, 900),
  };
}
