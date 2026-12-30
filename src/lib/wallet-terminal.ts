import bs58 from "bs58";
import type { Eip7702MultiChainReport } from "./eip7702-inspector";
import type { EvmDetoxReport } from "./evm-detox";
import { validateRecipientAddress } from "./recipient-check";
import { caseVerdict, cleanCaseFacts, type CaseFacts } from "./terminal-case";
import { cleanImage, imageVerdict, type ImageFacts } from "./terminal-image";
import { count, label, one, record, siteCopy, siteName, type Line, type Verdict } from "./terminal-text";
import { cleanCoin, tokenVerdict, type CoinFacts } from "./terminal-token";
import { causeVerdict, cleanCause, type CauseFacts } from "./terminal-cause";
import { cleanTrail, trailVerdict, type TrailFacts } from "./terminal-trail";
import { cleanTransaction, txVerdict, type TxFacts } from "./terminal-transaction";
import type { WalletDetoxReport } from "./wallet-detox";

export { hideAddresses, type Line, type Verdict, type VerdictLevel } from "./terminal-text";

/* What did the person paste? */

export type TerminalInput =
  | { kind: "empty" }
  | { kind: "secret" }
  | { kind: "transaction"; id: string; question: string }
  | { kind: "name" }
  | { kind: "typo" }
  | { kind: "evm" | "solana"; address: string; question: string }
  | { kind: "link"; url: string; question: string }
  | { kind: "question"; question: string };

/** Everyday words that no recovery phrase can contain, because they are not in the BIP-39 list. */
const NOT_PHRASE_WORDS = new Set(("the and are for not how why who was were has did does from them but its checking wallet tokens " +
  "thanks approval could should would money crypto scam hack hacked site your mine which been being show send sent").split(" "));

/** Errs on the side of refusing: a false alarm costs one retry, a miss sends a recovery phrase away. */
export function looksLikeSecret(text: string): boolean {
  if (/(?:^|[^0-9a-zA-Z])[0-9a-f]{64}(?![0-9a-zA-Z])/i.test(text)) return true;
  if (/\[\s*(?:\d{1,3}\s*,\s*){31,}\d{1,3}\s*\]/.test(text)) return true;
  let run = 0;
  for (const word of text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)) {
    run = /^[a-z]{3,8}$/.test(word) && !NOT_PHRASE_WORDS.has(word) ? run + 1 : 0;
    if (run >= 12) return true;
  }
  return false;
}

const EXPLORERS = /(?:^|\.)(?:etherscan\.io|basescan\.org|arbiscan\.io|bscscan\.com|polygonscan\.com|blockscan\.com|debank\.com|solscan\.io|explorer\.solana\.com|solana\.fm)$/i;
const LINK = /(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d+)?(?:[/?#]\S*)?/i;
const withoutMatch = (text: string, match: string) => text.replace(match, " ").replace(/\s+/g, " ").trim();
const isSolana = (value: string) => validateRecipientAddress("solana", value).ok;

function findAddress(text: string): { kind: "evm" | "solana"; address: string; raw: string } | "typo" | null {
  const evm = text.match(/(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/)?.[0];
  if (evm) {
    const result = validateRecipientAddress("evm", evm);
    return result.ok ? { kind: "evm", address: result.address, raw: evm } : "typo";
  }
  for (const raw of text.match(/(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![0-9a-zA-Z])/g) ?? []) {
    if (isSolana(raw)) return { kind: "solana", address: raw, raw };
  }
  return /(?<![0-9a-zA-Z])0x[0-9a-zA-Z]{30,60}(?![0-9a-zA-Z])/.test(text) ? "typo" : null;
}

/**
 * A Solana transaction ID has the same shape as an exported private key: 64 bytes. The page tells them apart
 * with `isSolanaPrivateKey` before anything leaves the browser.
 */
function findTransaction(text: string): string | null {
  return text.match(/(?<![0-9a-zA-Z])0x[0-9a-fA-F]{64}(?![0-9a-zA-Z])/)?.[0].toLowerCase() ??
    (text.match(/(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{85,90}(?![0-9a-zA-Z])/g) ?? []).find(value => bs58.decodeUnsafe(value)?.length === 64) ?? null;
}

/** The second half of a private key is the public key that belongs to the first half. A transaction ID never fits. */
export async function isSolanaPrivateKey(value: string): Promise<boolean> {
  const bytes = bs58.decodeUnsafe(value);
  if (bytes?.length !== 64) return false;
  const { ed25519 } = await import("@noble/curves/ed25519");
  const owner = ed25519.getPublicKey(bytes.slice(0, 32));
  return owner.every((byte, i) => byte === bytes[32 + i]);
}

export function readTerminalInput(raw: string): TerminalInput {
  const text = raw.trim().slice(0, 2000);
  if (!text) return { kind: "empty" };
  // A transaction ID with 0x in front is public. The same 64 characters without it are how private keys are exported.
  if (looksLikeSecret(text)) return { kind: "secret" };
  const id = findTransaction(text);
  if (id) return { kind: "transaction", id, question: withoutMatch(text, text.split(/\s+/).find(part => part.toLowerCase().includes(id.toLowerCase())) ?? id) };

  const link = text.match(LINK)?.[0].replace(/[.,!?)\]]+$/, "");
  if (link && /\.(?:eth|sol)$/i.test(link)) return { kind: "name" };
  let host = "";
  if (link) try { host = new URL(/^https?:/i.test(link) ? link : "https://" + link).hostname; } catch { /* not a link */ }
  if (link && host && !EXPLORERS.test(host)) {
    return { kind: "link", url: /^https?:/i.test(link) ? link : "https://" + link, question: withoutMatch(text, link) };
  }

  const found = findAddress(text);
  if (found === "typo") return { kind: "typo" };
  if (found) return { kind: found.kind, address: found.address, question: withoutMatch(text, host && link ? link : found.raw) };
  return { kind: "question", question: text };
}

/** Everything in a longer message that can be checked, in the order it was written. */
export function findPasted(text: string): { kind: "wallet" | "link" | "payment"; value: string; raw: string; host?: string }[] {
  const found: ReturnType<typeof findPasted> = [];
  for (const part of text.slice(0, 2000).split(/[\s,;"'“”()<>]+/)) {
    const raw = part.replace(/^[.:!?]+|[.:!?]+$/g, "");
    if (!raw || found.some(item => item.raw === raw) || found.length >= 6) continue;
    const id = findTransaction(raw), address = id ? null : findAddress(raw);
    if (id) { found.push({ kind: "payment", value: id, raw }); continue; }
    const read = readTerminalInput(raw);
    if (read.kind === "link") found.push({ kind: "link", value: read.url, raw, host: new URL(read.url).hostname });
    else if (address && address !== "typo") found.push({ kind: "wallet", value: address.address, raw });
  }
  return found;
}

/* What did the checks find? Only this summary reaches the AI, never an address. */

export interface PermissionFact {
  token: string;
  spender: string | null;
  network: string;
  /** A major token. Scam tokens often come with fake permissions of their own, which put nothing of value at risk. */
  major: boolean;
  unlimited: boolean;
  exploited: boolean;
  /** The permission goes to a personal wallet instead of an app. */
  personal: boolean;
}

export type TokenIssue = "maker" | "code" | "fee" | "frozen";
/** `name` is the token's own name, or the ends of its address when it has none. */
export interface TokenFact { name: string; issues: TokenIssue[] }

export interface WalletFacts {
  kind: "wallet";
  family: "evm" | "solana";
  contract: boolean;
  transactions: number | null;
  attachedChecked: boolean;
  /** Networks where a contract we don't recognize can act for this wallet. */
  attachedUnknown: string[];
  attachedKnown: string[];
  checked: string[];
  incomplete: string[];
  /** Networks where a few permissions can be missing: no index of older ones, or a node that refused a long search. */
  gaps: string[];
  unsupported: string[];
  /** Networks skipped because this wallet never sent a transaction there. */
  unused: string[];
  permissions: number;
  unlimited: number;
  exploited: number;
  personal: number;
  /** Permissions on a major token that go to a personal wallet. Few honest apps ask for this. */
  personalMajor: number;
  top: PermissionFact[];
  /** Tokens this wallet still holds that have a rule of their own. */
  tokens: TokenFact[];
}

export type SiteAsk = "phrase" | "wallet" | "claim";

export interface LinkFacts {
  kind: "link";
  host: string;
  status: "VERIFIED" | "SUSPICIOUS" | "TYPOSQUAT_CRITICAL" | "UNVERIFIED";
  brand: string | null;
  /** Where the link really ends up, when that is another domain. */
  movedTo: string | null;
  /** A platform where anyone can put a page, such as a free website builder. */
  sharedHost: string | null;
  ageDays: number | null;
  /** On a public list of reported scams. Null when no list could be read. */
  reported: boolean | null;
  /** A well-known name in the address of a site that isn't theirs. */
  usesName: string | null;
  read: "page" | "some" | "none";
  asks: SiteAsk[];
  /** What the site says about itself. Its owner wrote this and can lie. */
  page: { title: string; about: string; text: string } | null;
}

export type TerminalFacts = WalletFacts | LinkFacts | CoinFacts | TxFacts | ImageFacts | TrailFacts | CauseFacts | CaseFacts;

const MAX_TOP = 6;
export function emptyWalletFacts(family: "evm" | "solana"): WalletFacts {
  return {
    kind: "wallet", family, contract: false, transactions: null, attachedChecked: false, attachedUnknown: [], attachedKnown: [],
    checked: [], incomplete: [], gaps: [], unsupported: [], unused: [], permissions: 0, unlimited: 0, exploited: 0, personal: 0, personalMajor: 0, top: [],
    tokens: [],
  };
}

export interface NetworkToCheck { key: string; name: string; tokens: string[] }

/** Networks this wallet has used, plus everything the first check says about the wallet itself. */
export function planEvmCheck(
  report: Pick<Eip7702MultiChainReport, "statuses"> | null, supported: NetworkToCheck[],
): { facts: WalletFacts; networks: NetworkToCheck[] } {
  const facts = emptyWalletFacts("evm");
  if (!report) return { facts, networks: supported };
  const reachable = report.statuses.filter(status => status.reachable);
  facts.attachedChecked = reachable.length > 0;
  facts.contract = reachable.some(status => status.parsed.isContractAccount);
  facts.transactions = reachable.reduce((sum, status) => sum + (status.nonce ?? 0), 0);
  for (const { parsed, chainName } of reachable) {
    if (!parsed.isDelegated) continue;
    if (parsed.knownDelegate && parsed.riskLevel !== "CRITICAL") facts.attachedKnown.push(parsed.knownDelegate.name);
    else facts.attachedUnknown.push(chainName);
  }
  facts.attachedKnown = [...new Set(facts.attachedKnown)];
  const used = (key: string) => {
    const status = report.statuses.find(item => item.chainKey === key);
    return !status || !status.reachable || status.nonce !== 0 || status.parsed.isDelegated || status.parsed.isContractAccount;
  };
  facts.unsupported = reachable
    .filter(status => (status.nonce ?? 0) > 0 && !supported.some(item => item.key === status.chainKey)).map(status => status.chainName);
  facts.unused = supported.filter(item => !used(item.key)).map(item => item.name);
  return { facts, networks: supported.filter(item => used(item.key)) };
}

const byDanger = (a: PermissionFact, b: PermissionFact) =>
  Number(b.exploited) - Number(a.exploited) || Number(b.major) - Number(a.major) ||
  Number(b.personal) - Number(a.personal) || Number(b.unlimited) - Number(a.unlimited);

export function addEvmReport(facts: WalletFacts, { name, tokens }: NetworkToCheck, report: EvmDetoxReport | null): WalletFacts {
  if (!report) return { ...facts, incomplete: [...facts.incomplete, name] };
  // GoPlus keeps the full list. Without it a scan only sees recent and well-known permissions.
  const list = report.approvalIndex?.status;
  const complete = list === "complete" || list === "unsupported";
  const top = report.findings.map((item): PermissionFact => ({
    token: label(item.tokenSymbol, 14) ?? "unnamed token",
    spender: label(item.spenderLabel),
    network: name,
    major: tokens.includes(item.tokenAddress),
    unlimited: item.isUnlimited,
    exploited: Boolean(item.exploited),
    personal: item.spenderIsContract === false,
  }));
  return {
    ...facts,
    checked: [...facts.checked, name],
    incomplete: complete ? facts.incomplete : [...facts.incomplete, name],
    gaps: complete && (list === "unsupported" || !report.scanComplete) ? [...facts.gaps, name] : facts.gaps,
    permissions: facts.permissions + report.activeApprovalCount,
    unlimited: facts.unlimited + report.unlimitedApprovalCount,
    exploited: facts.exploited + report.exploitedSpenderCount,
    personal: facts.personal + report.eoaSpenderCount,
    personalMajor: facts.personalMajor + top.filter(item => item.personal && item.major).length,
    top: [...facts.top, ...top].sort(byDanger).slice(0, MAX_TOP),
  };
}

const TOKEN_ISSUES = [
  ["TOKEN_2022_PERMANENT_DELEGATE", "maker"], ["TOKEN_2022_UNVERIFIED_TRANSFER_HOOK", "code"],
  ["TOKEN_2022_TRANSFER_FEE", "fee"], ["FROZEN_TOKEN_ACCOUNT", "frozen"],
] as const satisfies readonly (readonly [WalletDetoxReport["findings"][number]["flags"][number], TokenIssue])[];
const MAX_TOKENS = 40;
const SHORT_MINT = /^[1-9A-HJ-NP-Za-km-z]{4}…[1-9A-HJ-NP-Za-km-z]{4}$/;
const shortMint = (mint: string) => mint.slice(0, 4) + "…" + mint.slice(-4);

export function solanaFacts(report: WalletDetoxReport): WalletFacts {
  const delegated = report.findings.filter(item => item.delegate);
  // An empty token account has nothing to lose, so it isn't worth anyone's attention.
  const tokens = report.findings.filter(item => item.balanceUi > 0).flatMap((item): TokenFact[] => {
    const issues = TOKEN_ISSUES.filter(([flag]) => item.flags.includes(flag)).map(([, issue]) => issue);
    return issues.length ? [{ name: label(item.name) ?? label(item.symbol, 14) ?? shortMint(item.mint), issues }] : [];
  });
  return {
    ...emptyWalletFacts("solana"),
    checked: ["Solana"],
    incomplete: report.scanComplete ? [] : ["Solana"],
    permissions: report.activeDelegateCount,
    unlimited: report.unlimitedDelegateCount,
    top: delegated.map((item): PermissionFact => ({
      token: label(item.symbol, 14) ?? "unnamed token", spender: null, network: "Solana", major: item.isCanonicalAsset,
      unlimited: item.isUnlimitedAllowance, exploited: false, personal: false,
    })).sort(byDanger).slice(0, MAX_TOP),
    tokens: tokens.slice(0, MAX_TOKENS),
  };
}

/* The verdict is decided by rules, not by the AI. */

/** A line that names its tokens: the first three, then how many more there are. */
function aboutTokens(facts: WalletFacts, issue: TokenIssue, single: string, many: string): Line[] {
  const names = facts.tokens.filter(item => item.issues.includes(issue)).map(item => item.name);
  const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
  return !names.length ? [] : names.length === 1 ? [[single, shown]] : [[many, names.length, shown]];
}

export function walletVerdict(facts: WalletFacts): Verdict {
  const points: Line[] = [];
  if (facts.attachedUnknown.length) points.push(["A contract we don’t recognize can act for this wallet on {0}. Don’t send money here.", facts.attachedUnknown.join(", ")]);
  if (facts.exploited) points.push(one(facts.exploited, "1 permission goes to an app with a known hack or flaw. Remove it first.", "{0} permissions go to apps with a known hack or flaw. Remove them first."));
  if (facts.personalMajor) points.push(one(facts.personalMajor, "1 permission lets a personal wallet, not an app, take your tokens.", "{0} permissions let personal wallets, not apps, take your tokens."));
  if (facts.unlimited) points.push(one(facts.unlimited, "1 permission has no limit. That app can take all of that token, even later.", "{0} permissions have no limit. Those apps can take all of those tokens, even later."));
  const limited = facts.permissions - facts.unlimited;
  if (limited > 0) points.push(one(limited, "1 permission is limited to a set amount.", "{0} permissions are limited to a set amount."));
  const small = facts.personal - facts.personalMajor;
  if (small > 0) points.push(one(small, "1 permission on a small or unknown token goes to a personal wallet. Scam tokens often set this up themselves.", "{0} permissions on small or unknown tokens go to personal wallets. Scam tokens often set this up themselves."));
  const makers = aboutTokens(facts, "maker", "The maker of {0} can take that token back.", "The makers of {0} tokens can take them back: {1}.");
  points.push(...makers);
  if (makers.length) points.push(["Tokenized stocks often work this way. If you don’t know the token, don’t buy more of it."]);
  points.push(...aboutTokens(facts, "code", "{0} runs extra code when you move it. Don’t trade it unless you know it.", "{0} tokens run extra code when you move them: {1}. Don’t trade them unless you know them."));
  points.push(...aboutTokens(facts, "fee", "{0} takes a big cut every time it moves.", "{0} tokens take a big cut every time they move: {1}."));
  points.push(...aboutTokens(facts, "frozen", "{0} is frozen, so you can’t move it.", "{0} tokens are frozen, so you can’t move them: {1}."));

  const found = points.length;
  const danger = facts.attachedUnknown.length + facts.exploited + facts.personalMajor > 0;
  if (facts.attachedKnown.length) points.push(["A wallet feature is attached: {0}. That’s normal if you turned it on yourself.", facts.attachedKnown.join(", ")]);
  if (!facts.permissions && facts.checked.length) points.push(["We found no permissions on {0}.", facts.checked.join(", ")]);
  const unattached = facts.family === "evm" && !facts.attachedChecked;
  if (facts.incomplete.length) points.push(["We couldn’t read everything on {0}. Try again in a few minutes.", facts.incomplete.join(", ")]);
  if (facts.gaps.length) points.push(["We may have missed a few permissions on {0}.", facts.gaps.join(", ")]);
  if (unattached) points.push(["We couldn’t check for contracts attached to this wallet."]);
  if (facts.unsupported.length) points.push(["We can’t read permissions on {0} yet.", facts.unsupported.join(", ")]);
  if (facts.contract) points.push(["This address is a contract, not a normal wallet. If you meant a token, use the token check."]);

  if (danger) return { level: "danger", title: ["This wallet needs your attention now"], points };
  if (found) return { level: "look", points, title: facts.permissions
    ? one(facts.permissions, "1 permission is worth a look", "{0} permissions are worth a look")
    : one(facts.tokens.length, "1 token is worth a look", "{0} tokens are worth a look") };
  if (!facts.checked.length && !facts.incomplete.length) {
    return { level: "unused", title: ["This wallet hasn’t been used on the networks we check"], points };
  }
  if (facts.incomplete.length || unattached || !facts.checked.length) return { level: "unfinished", title: ["We couldn’t finish this check"], points };
  return { level: "clear", title: ["We found no risky permissions"], points };
}

/** Scam sites are often only a few days or weeks old. */
const NEW_SITE_DAYS = 30;

function ageLine({ ageDays, sharedHost }: LinkFacts): Line[] {
  if (sharedHost) return [["Anyone can put a page on {0}, so check who made this one.", sharedHost]];
  if (ageDays === null) return [];
  if (ageDays < NEW_SITE_DAYS) return [ageDays < 2 ? ["This address was registered in the last two days. Scam sites are often new."]
    : ["This address is only {0} days old. Scam sites are often new.", ageDays]];
  const months = Math.round(ageDays / 30.44);
  if (months < 2) return [["This address is about a month old."]];
  return [months < 24 ? ["This address is about {0} months old.", months] : ["This address is about {0} years old.", Math.floor(ageDays / 365.25)]];
}

export function linkVerdict(facts: LinkFacts): Verdict {
  const asks = (ask: SiteAsk) => facts.asks.includes(ask);
  const moved: Line[] = facts.movedTo ? [["It sends you to {0}.", facts.movedTo]] : [];
  const usesName: Line[] = facts.usesName ? [["It uses the name {0}, but this isn’t an address we know from {0}.", facts.usesName]] : [];
  if (facts.reported) return {
    level: "danger", title: ["This is a reported scam"],
    points: [...moved, ["This link is on a public list of scam sites."], ...usesName, ["Don’t open it and don’t connect your wallet there."]],
  };
  if (facts.status === "TYPOSQUAT_CRITICAL") return {
    level: "danger", title: ["Don’t open this link"],
    points: [...moved, facts.brand ? ["It looks like a copy of {0}.", facts.brand] : ["The address has signs of a scam."], ["Don’t connect your wallet there."]],
  };
  if (facts.status === "VERIFIED") return {
    level: "clear", title: ["This is an address we know"],
    points: [...moved, ...(facts.brand ? [["It belongs to {0}.", facts.brand] as Line] : []), ["Still read what your wallet shows before you sign."]],
  };
  if (asks("phrase")) return {
    level: "danger", title: ["Don’t open this link"],
    points: [...moved, ["This page seems to ask for a recovery phrase. No honest site needs yours."], ["If you typed it there, move everything to a new wallet with a new phrase now."]],
  };

  const name = siteName(facts.page?.title ?? "");
  const about: Line[] = [...(name ? [["The page calls itself “{0}”.", name] as Line] : []), ...moved];
  if (asks("claim") && asks("wallet") && facts.ageDays !== null && facts.ageDays < NEW_SITE_DAYS) return {
    level: "danger", title: ["Don’t open this link"],
    points: [...about, ["It offers free tokens or rewards. Scammers often do that."], ["It wants you to connect a wallet or claim something. That’s how most fake sites work."], ...ageLine(facts), ["Don’t connect your wallet there."]],
  };
  if (usesName.length && facts.asks.length) return {
    level: "danger", title: ["Don’t open this link"], points: [...about, ...usesName, ["It wants you to connect a wallet or claim something. That’s how most fake sites work."], ["Don’t connect your wallet there."]],
  };
  const wallet: Line[] = asks("wallet") ? [["It asks you to connect a wallet. Only do that if you’re sure who made it."]] : [];
  const claim: Line[] = asks("claim") ? [["It offers free tokens or rewards. Scammers often do that."]] : [];
  const isNew = facts.ageDays !== null && facts.ageDays < NEW_SITE_DAYS;
  const partly: Line[] = facts.read === "page" ? [] : [facts.read === "some" ? ["We could only read a little of this page."] : ["We couldn’t read this page, so we can’t say what’s on it."]];
  if (facts.status === "SUSPICIOUS" || claim.length || usesName.length || (wallet.length && isNew)) return {
    level: "look", title: ["Be careful with this link"],
    points: [...about, ...(facts.status === "SUSPICIOUS" ? [["The address has signs we often see in scams."] as Line] : []), ...usesName, ...claim, ...wallet, ...ageLine(facts), ...partly,
      ["Open the project’s site from its official profile instead."]],
  };
  const unlisted: Line[] = facts.reported === false ? [["It isn’t on the lists of reported scams we check."]] : facts.reported === null ? [["We couldn’t check the lists of reported scams."]] : [];
  // Only a page we could really read gets a calm answer, and even then never the word "safe".
  if (facts.read === "page" && !wallet.length) return {
    level: facts.reported === false && !facts.sharedHost && (facts.ageDays ?? 0) >= 90 ? "clear" : "unfinished", title: ["We saw no warning signs on this page"],
    points: [...about, ...unlisted, ["It doesn’t ask for a wallet or a recovery phrase."], ...ageLine(facts), ["We only read this one page. That doesn’t make the whole site safe."]],
  };
  return {
    level: "unfinished", title: ["We don’t know this site"],
    points: [...about, ...unlisted, ...wallet, ...ageLine(facts), ...partly, ["It isn’t a copy of a project we know, but that doesn’t make it safe."],
      ...(wallet.length ? [] : [["Don’t connect your wallet unless you trust who sent it."] as Line])],
  };
}

export function verdictFor(facts: TerminalFacts): Verdict {
  if (facts.kind === "wallet") return walletVerdict(facts);
  if (facts.kind === "link") return linkVerdict(facts);
  if (facts.kind === "trail") return trailVerdict(facts);
  if (facts.kind === "cause") return causeVerdict(facts);
  if (facts.kind === "case") return caseVerdict(facts, verdictFor);
  return facts.kind === "token" ? tokenVerdict(facts) : facts.kind === "transaction" ? txVerdict(facts) : imageVerdict(facts);
}

/* The server accepts only this shape from the browser. */

const labels = (value: unknown) => (Array.isArray(value) ? value : []).slice(0, 12).map(item => label(item, 48)).filter((item): item is string => !!item);

export function cleanFacts(value: unknown): TerminalFacts | null {
  const raw = record(value);
  if (raw.kind === "token") return cleanCoin(raw);
  if (raw.kind === "transaction") return cleanTransaction(raw);
  if (raw.kind === "image") return cleanImage(raw);
  if (raw.kind === "trail") return cleanTrail(raw);
  if (raw.kind === "cause") return cleanCause(raw);
  if (raw.kind === "case") return cleanCaseFacts(raw, cleanFacts);
  if (raw.kind === "link") {
    const host = typeof raw.host === "string" && /^[a-z0-9.-]{3,120}$/i.test(raw.host) ? raw.host.toLowerCase() : null;
    const status = (["VERIFIED", "SUSPICIOUS", "TYPOSQUAT_CRITICAL", "UNVERIFIED"] as const).find(item => item === raw.status);
    if (!host || !status) return null;
    const hostname = (value: unknown) => typeof value === "string" && /^[a-z0-9.-]{3,120}$/i.test(value) ? value.toLowerCase() : null;
    const page = record(raw.page), copy = { title: siteCopy(page.title, 120), about: siteCopy(page.about, 300), text: siteCopy(page.text, 1200) };
    return {
      kind: "link", host, status, brand: label(raw.brand), movedTo: hostname(raw.movedTo), sharedHost: hostname(raw.sharedHost),
      ageDays: typeof raw.ageDays === "number" ? count(raw.ageDays) : null, usesName: label(raw.usesName),
      reported: typeof raw.reported === "boolean" ? raw.reported : null, read: raw.read === "page" || raw.read === "some" ? raw.read : "none",
      asks: (["phrase", "wallet", "claim"] as const).filter(ask => Array.isArray(raw.asks) && raw.asks.includes(ask)),
      page: copy.title || copy.about || copy.text ? copy : null,
    };
  }
  if (raw.kind !== "wallet" || (raw.family !== "evm" && raw.family !== "solana")) return null;
  return {
    kind: "wallet", family: raw.family, contract: raw.contract === true,
    transactions: typeof raw.transactions === "number" ? count(raw.transactions) : null,
    attachedChecked: raw.attachedChecked === true, attachedUnknown: labels(raw.attachedUnknown), attachedKnown: labels(raw.attachedKnown),
    checked: labels(raw.checked), incomplete: labels(raw.incomplete), gaps: labels(raw.gaps),
    unsupported: labels(raw.unsupported), unused: labels(raw.unused),
    permissions: count(raw.permissions), unlimited: count(raw.unlimited), exploited: count(raw.exploited), personal: count(raw.personal), personalMajor: count(raw.personalMajor),
    top: (Array.isArray(raw.top) ? raw.top : []).slice(0, MAX_TOP).map(item => {
      const row = record(item);
      return {
        token: label(row.token, 14) ?? "unnamed token", spender: label(row.spender), network: label(row.network, 48) ?? "unknown network",
        major: row.major === true, unlimited: row.unlimited === true, exploited: row.exploited === true, personal: row.personal === true,
      };
    }),
    tokens: (Array.isArray(raw.tokens) ? raw.tokens : []).slice(0, MAX_TOKENS).flatMap((item): TokenFact[] => {
      const row = record(item), name = typeof row.name === "string" && SHORT_MINT.test(row.name) ? row.name : label(row.name);
      const issues = TOKEN_ISSUES.map(([, issue]) => issue).filter(issue => Array.isArray(row.issues) && row.issues.includes(issue));
      return issues.length ? [{ name: name ?? "unnamed token", issues }] : [];
    }),
  };
}
