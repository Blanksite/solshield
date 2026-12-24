import crypto from "node:crypto";
import bs58 from "bs58";
import type { ContractOrigin } from "../src/lib/buildcheck/types";
import { launchPageMint, venueForInput } from "../src/lib/buildcheck/launch-links";
import { summarizeXReport } from "./x-report-summary";
import { caSource, holderReceipt, tokenRiskText } from "../src/lib/buildcheck/report-presentation";
import { summarizeBuildCheckEvidence } from "../src/lib/buildcheck/evidence";
import {
  extractEntitiesFromText,
} from "../src/lib/buildcheck/input-parser";
import {
  buildProofDispatch,
  buildReportPermalinkUrl,
  formatDispatchTokenIdentity,
  formatSolShieldDispatchText,
  formatSolShieldThreadReplies,
  maskDispatchAddresses,
} from "../src/lib/buildcheck/proof-dispatch";
import { isValidBuildCheckReportId } from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import { normalizeHostname, VERIFIED_SOLANA_DAPPS } from "../src/lib/domain-guard";
import { isBlockedHostname, readPublicBody, requestPublicHttp } from "../src/lib/buildcheck/url-safety";

export interface XBotAuthConfig {
  botHandle: string;
  bearerToken?: string;
  oauth2UserToken?: string;
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  accessSecret?: string;
  appPublicUrl: string;
  includeReplyUrl?: boolean;
}

export interface XApiTransportOptions {
  fetchImpl?: typeof fetch;
  fetchProjectHomepage?: (url: string, init: RequestInit) => Promise<Response>;
  sleepImpl?: (ms: number) => Promise<void>;
  maxRateLimitRetries?: number;
}

export class XApiError extends Error {
  readonly status: number;
  readonly retryAfterSec?: number;

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message);
    this.name = "XApiError";
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }

  get isRateLimit(): boolean {
    return this.status === 429;
  }

  get isCreditsExhausted(): boolean {
    return this.status === 402;
  }

  get isPermanentRejection(): boolean {
    return (
      this.status === 400 ||
      this.status === 403 ||
      this.status === 404 ||
      this.status === 422
    );
  }
}

export interface XReferencedTweetContext {
  type: "replied_to" | "quoted" | "retweeted";
  id: string;
  authorId?: string;
  authorUsername?: string;
  authorProfileImageUrl?: string;
  authorBio?: string;
  authorUrls?: string[];
  text?: string;
  expandedUrls?: string[];
}

export interface XMentionItem {
  id: string;
  text: string;
  // Undefined preserves the narrow legacy grammar when X omits display metadata.
  visibleReply?: { text: string; addressedBotId?: string } | null;
  authorId?: string;
  authorUsername?: string;
  inReplyToUserId?: string;
  conversationId?: string;
  createdAt?: string;
  expandedUrls: string[];
  referencedTweets: XReferencedTweetContext[];
}

/**
 * RFC 5849 strict percent encoding required for OAuth 1.0a signature base strings.
 */
export function oauthPercentEncode(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Signs an X API HTTP request using OAuth 1.0a HMAC-SHA1 without external dependencies.
 */
export function signOAuth1Header(params: {
  method: "GET" | "POST";
  url: string;
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessSecret: string;
  timestampSec?: string;
  nonce?: string;
}): string {
  const parsedUrl = new URL(params.url);
  const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: params.apiKey,
    oauth_nonce: params.nonce || crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: params.timestampSec || Math.floor(Date.now() / 1000).toString(),
    oauth_token: params.accessToken,
    oauth_version: "1.0",
  };

  const allEntries: Array<[string, string]> = [];
  parsedUrl.searchParams.forEach((v, k) => {
    allEntries.push([k, v]);
  });
  for (const [k, v] of Object.entries(oauthParams)) {
    allEntries.push([k, v]);
  }

  allEntries.sort(([ak, av], [bk, bv]) =>
    ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk)
  );

  const paramString = allEntries
    .map(([k, v]) => `${oauthPercentEncode(k)}=${oauthPercentEncode(v)}`)
    .join("&");

  const signatureBaseString = [
    params.method.toUpperCase(),
    oauthPercentEncode(baseUrl),
    oauthPercentEncode(paramString),
  ].join("&");

  const signingKey = `${oauthPercentEncode(params.apiSecret)}&${oauthPercentEncode(
    params.accessSecret
  )}`;

  const signature = crypto
    .createHmac("sha1", signingKey)
    .update(signatureBaseString)
    .digest("base64");

  const headerFields: Array<[string, string]> = [
    ...Object.entries(oauthParams),
    ["oauth_signature", signature],
  ];

  return (
    "OAuth " +
    headerFields
      .map(([k, v]) => `${oauthPercentEncode(k)}="${oauthPercentEncode(v)}"`)
      .join(", ")
  );
}

// Only a request addressed to the configured bot can start an investigation.
// Replace links/addresses before parsing so a keyword or handle inside a URL is inert.
function scanRequest(text: string, botHandle: string): { suppliedTarget: boolean } | null {
  const bot = "@" + botHandle.replace(/^@/, "").toLowerCase();
  // X includes inherited reply handles in the API text even when the composer hides them.
  // Normalize "CA @bot scan" to "@bot scan CA" before applying the same opt-in grammar.
  const requestText = text.trim().replace(
    /^((?:@[a-zA-Z0-9_]+[\s,:]+)*)(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})\s+(@[a-zA-Z0-9_]+)(?=[\s,:]|$)([\s\S]*)$/,
    (original, inherited, address, handle, rest) =>
      handle.toLowerCase() === bot ? `${inherited}${handle}${rest} ${address}` : original,
  );
  const targetMarker = "\u0001";
  const normalized = requestText.toLowerCase().replace(/\u0001/g, " ")
    .replace(/(?<![\w@.-])(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)/gi, targetMarker)
    .replace(/\b(?:0x[\da-f]{40}|[a-z\d]{32,44})\b/gi, targetMarker);
  const prefix = normalized.match(/^(?:@[a-z0-9_]+[\s,:]*)+/)?.[0] || "";
  let command: string;
  if (prefix.match(/@[a-z0-9_]+/g)?.at(-1) === bot) {
    command = normalized.slice(prefix.length);
  } else {
    const tail = normalized.match(/(?:^|\s)(@[a-z0-9_]+)[?!.]*$/);
    if (!tail || tail[1] !== bot) return null;
    command = normalized.slice(0, tail.index);
  }
  const request = command.trim().match(/^(?:(?:hey|hi|please|pls|plz|tolong|mohon|coba|can you|could you|would you|bisa bantu)\s+)*(?:scan|audit|check|buildcheck|inspect|verify|cek|periksa|tolong cek)\b(.*)$/is);
  if (!request) return null;
  const words = request[1].replace(/[?!.,:;()[\]\s]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const allowed = new Set(["this","that","the","project","contract","address","ca","mint","token","coin","repo","github","website","link","post","please","pls","plz","thanks","for","me","ini","itu","dong","ya","tolong","proyek","vs",targetMarker]);
  if (words.some(word => !allowed.has(word))) return null;
  return { suppliedTarget: words.includes(targetMarker) };
}

const X_HOSTNAMES = new Set([
  "x.com",
  "twitter.com",
  "mobile.twitter.com",
  "fxtwitter.com",
  "vxtwitter.com",
]);

const SOLSHIELD_OWN_HOSTS = new Set([
  "sol-shield.xyz",
  "www.sol-shield.xyz",
  "app.sol-shield.xyz",
  "solshield-web-production.up.railway.app",
]);

const X_MEDIA_SUFFIX_REGEX = /^\/(?:[^/]+\/status\/\d+|i\/(?:web\/)?status\/\d+)\/(?:photo|video|analytics|likes|retweets|quotes)(?:\/|$)/i;

/**
 * Filters X auto-generated media/self-status links (`/photo/1`, `/video/1`, `pic.x.com`)
 * so attached screenshots/videos are never mistaken for an external audit target.
 */
export function isXMediaOrInternalUrl(rawUrl: string, ownTweetId?: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("https://twitter.com/i/web")) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (
      host === "pic.x.com" ||
      host === "pic.twitter.com" ||
      host.endsWith(".twimg.com")
    ) {
      return true;
    }
    if (X_HOSTNAMES.has(host)) {
      if (ownTweetId && parsed.pathname.includes(`/status/${ownTweetId}`)) {
        return true;
      }
      if (X_MEDIA_SUFFIX_REGEX.test(parsed.pathname)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function isSolShieldOwnWebsiteUrl(rawUrl: string): boolean {
  const host = normalizeHostname(rawUrl);
  return Boolean(host && SOLSHIELD_OWN_HOSTS.has(host));
}

// Strip social references before extracting entities: an X username or a URL path
// can itself look like a mint. Only evidence in the supplied post is a target.
function projectText(text: string): string {
  const withoutSocialLinks = text.replace(
    /(?<![\w@.-])(?:https?:\/\/[^\s]+|(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/gi,
    raw => {
      const host = normalizeHostname(raw.replace(/[.,!?]+$/, ""));
      const social = host && (X_HOSTNAMES.has(host) || host === "t.co" ||
        host.endsWith(".x.com") || host.endsWith(".twitter.com") ||
        host === "twimg.com" || host.endsWith(".twimg.com"));
      return social ? " " : raw;
    }
  );
  return withoutSocialLinks.replace(/@[a-z0-9_]+/gi, " ").trim();
}



function projectFromPost(text: string, expandedUrls: string[]) {
  const extraText = projectText([text, ...expandedUrls].join("\n")).replace(
    /(?:https?:\/\/|\b(?:www\.)?(?:pump\.fun|raydium\.io|ponsfamily\.com)\/)[^\s<>"']+/gi, raw => {
      try { return launchPageMint(new URL(/^https?:/i.test(raw) ? raw : "https://" + raw)) ?? raw; }
      catch { return raw; }
    });
  const entities = extractEntitiesFromText(extraText);
  const repo = entities.githubRepos[0];
  const website = entities.websiteUrls.find(url => !isSolShieldOwnWebsiteUrl(url));
  const target = entities.solanaAddresses[0] || entities.evmAddresses[0] ||
    (repo ? "https://github.com/" + repo : website);
  return target ? { target, extraText } : null;
}

function planMentionScan(mention: XMentionItem, botHandle: string, botUserId?: string) {
  if (mention.referencedTweets.some(ref => ref.type === "retweeted")) return null;
  const request = scanRequest(mention.text, botHandle);
  if (!request) return null;
  const direct = projectFromPost(mention.text, mention.expandedUrls);
  if (direct) return { scan: direct };
  if (request.suppliedTarget) return null;

  const authors = new Set<string>();
  for (const ref of mention.referencedTweets) {
    if (ref.type !== "quoted" && ref.type !== "replied_to") continue;
    if (botUserId && (ref.authorId === botUserId ||
        (ref.type === "replied_to" && mention.inReplyToUserId === botUserId))) continue;
    if (ref.type === "replied_to" && ref.authorId && ref.authorId === mention.authorId) continue;
    const project = projectFromPost(ref.text || "", ref.expandedUrls || []);
    if (project) return { scan: project };
    if (mention.authorId && ref.authorId && ref.authorId !== mention.authorId && ref.text &&
        (ref.type !== "replied_to" || !mention.inReplyToUserId || mention.inReplyToUserId === ref.authorId)) {
      authors.add(ref.authorId);
    }
  }
  return authors.size === 1 ? { authorId: [...authors][0] } : null;
}

export function resolveMentionScan(mention: XMentionItem, botHandle = "SolShieldScan", botUserId?: string) {
  return planMentionScan(mention, botHandle, botUserId)?.scan ?? null;
}

export function resolveMentionTarget(mention: XMentionItem, botHandle = "SolShieldScan", botUserId?: string) {
  return resolveMentionScan(mention, botHandle, botUserId)?.target ?? null;
}

/**
 * Returns true when X rejected a tweet specifically because it exceeded the account's
 * character limit. Other rejections must not trigger another write.
 */
export function isXLengthRestrictionError(err: unknown): boolean {
  if (!(err instanceof XApiError)) return false;
  if (![400, 403, 422].includes(err.status)) return false;
  if (/crypto address/i.test(err.message)) return false;
  return /(?:tweet|post|text) (?:is |was )?too long|\b280\s*(?:characters?|chars)\b|(?:exceed\w*|over) (?:the |your )?(?:maximum |allowed )?(?:character|length) limit|(?:tweet|post|text).{0,35}(?:maximum length|character limit)|length between \d+ and 280\b|(?:^|\s)186: (?:tweet|post) is too long/i.test(err.message);
}

/**
 * Extracts a compact `Name ($SYMBOL)` label from BuildCheck on-chain/DEX metadata.
 */
export function formatTokenIdentityLabel(
  report: BuildCheckReport,
  maxNameLen = 28
): string | null {
  return formatDispatchTokenIdentity(report, maxNameLen);
}

/**
 * Masks un-abbreviated Solana or EVM addresses in reply prose so full CAs stay
 * on the attached Evidence Card PNG instead of triggering X anti-crypto-address filters.
 */
export function maskCryptoAddresses(text: string): string {
  return maskDispatchAddresses(text);
}

/**
 * Formats a concise <= 280 character X reply for SolShield BuildCheck evidence card replies.
 * Set `options.includeUrl = false` to omit external links when optimizing Pay-Per-Use costs
 * (the public URL remains rendered inside the attached Evidence Card PNG).
 */
export function formatBuildCheckReplyTweet(
  report: BuildCheckReport,
  appPublicUrl = "https://sol-shield.xyz",
  options: { includeUrl?: boolean } = {}
): string {
  return formatSolShieldThreadReplies(report, appPublicUrl, { ...options, sourceLine: formatXContractSource(report) }).primary;
}

/**
 * Formats a multi-section SolShield Proof Dispatch long-form X reply (for X Premium accounts),
 * with Solana/EVM addresses masked safely.
 */
export function formatBuildCheckStoryTweet(
  report: BuildCheckReport,
  appPublicUrl = "https://sol-shield.xyz",
  options: { includeUrl?: boolean } = {}
): string {
  return formatSolShieldDispatchText(report, {
    appPublicUrl,
    maskAddresses: true,
    includeUrl: options.includeUrl,
  });
}

/**
 * Formats a crisp 2-tweet Proof Dispatch thread (<=280 chars per tweet) so standard X accounts
 * deliver both the scorecard permalink and Confirmed Evidence / Open Gaps narrative cleanly.
 */
export function formatBuildCheckStoryThread(
  report: BuildCheckReport,
  appPublicUrl = "https://sol-shield.xyz",
  options: { includeUrl?: boolean } = {}
): { primary: string; followup: string } {
  return formatSolShieldThreadReplies(report, appPublicUrl, { ...options, sourceLine: formatXContractSource(report) });
}

export type XReportReplyMode = "auto" | "long" | "thread" | "compact" | "card-link";

// Only the report permalink should be clickable or notify another account.
function evidenceText(text: string): string {
  const cleaned = maskDispatchAddresses(text.normalize("NFC")).replace(/https?:\/\/\S+/gi, "")
    .replace(/@([a-z0-9_]+)/gi, "$1")
    .replace(/\b([a-z0-9-]+)\.(?=[a-z][a-z0-9-]{1,62}\b)/gi, "$1[.]")
    .replace(/\s+/g, " ").trim();
  if (cleaned.length <= 520) return cleaned;
  const excerpt = Array.from(cleaned).slice(0, 519).join("");
  return excerpt.replace(/\s+\S*$/, "") + "…";
}

function reportPoints(items: string[], fallback: string[], limit: number): string[] {
  const points = [...new Set(items.map(evidenceText).filter(Boolean))];
  return (points.length ? points : fallback.map(evidenceText).filter(Boolean)).slice(0, limit);
}

export function formatXContractSource(report: BuildCheckReport): string {
  return evidenceText(caSource(report) ?? "");
}

export function prepareXReportReply(
  report: BuildCheckReport, config: XBotAuthConfig, mode: XReportReplyMode
): { shortText: string; longText?: string } {
  if (mode === "card-link") {
    if (!isValidBuildCheckReportId(report.id)) throw new Error("The X card needs a valid report ID.");
    const { ticker, score, explanation } = summarizeXReport(report);
    const link = buildReportPermalinkUrl(report.id, config.appPublicUrl);
    const scope = report.target.kind === "website" && !report.chain?.mintAddress ? " · Website only" : "";
    const header = `${ticker ? ticker + " · " : ""}${score === null ? "Not enough evidence to score the build" : `Build integrity ${score}/100`}${scope}`;
    const footer = "\n\nFull report: " + link;
    const dispatch = buildProofDispatch(report, { maskAddresses: true, appPublicUrl: config.appPublicUrl });
    const evidence = summarizeBuildCheckEvidence(report);
    const coverage = `Evidence coverage: ${evidence.observed}/4 (${evidence.browserLabel})`;
    const risk = evidence.tokenRiskLabel === "N/A" ? "" : "Token risk: " + tokenRiskText(evidence);
    const clean = evidenceText(explanation);
    const claims = report.claimsVsProof ?? [];
    const confirmed = reportPoints([...(report.verifiedSignals ?? []),
      ...claims.filter(row => row.status === "VERIFIED").map(row => row.claim + " — " + row.evidence),
    ], dispatch.confirmedPoints, 4);
    const gaps = reportPoints([...(report.keyRedFlags ?? []),
      ...claims.filter(row => row.status !== "VERIFIED").map(row => row.claim + " (" + row.status.toLowerCase() + ") — " + row.evidence),
    ], dispatch.openGaps, 3);
    const holder = evidenceText(holderReceipt(report) ?? "");
    const source = formatXContractSource(report);
    const callout = evidenceText(report.contradictionCallout || dispatch.contradictionCallout || "");
    const takeaway = evidenceText(report.executiveSummary || report.headline || "");
    const paragraphs = [
      header, [coverage, risk].filter(Boolean).join(" · "), clean,
      callout && callout !== clean && "Claim vs. evidence\n" + callout,
      confirmed.length && "Confirmed evidence\n" + confirmed.map(s => "• " + s).join("\n"),
      gaps.length && "Open questions & risks\n" + gaps.map(s => "• " + s).join("\n"),
      [source, holder].filter(Boolean).join("\n"),
      takeaway && takeaway !== clean && takeaway !== callout && "Assessment\n" + takeaway,
    ];
    const longText = paragraphs.filter(Boolean).join("\n\n") + footer;
    const details = [gaps[0] && "Watch: " + gaps[0], holder, coverage, risk, ...confirmed].filter(Boolean);
    // Keep the report URL and whole evidence labels in the free-account reply.
    // Non-ASCII text can cost two X characters; our outbound URL costs 23.
    const weight = (text: string) => Array.from(text).reduce((n, c) => n + (c.codePointAt(0)! > 0x10ff ? 2 : 1), 0);
    const budget = 280 - weight(header + "\n\nFull report: ") - 23;
    const sourceLine = source ? "\n" + source : "";
    const summaryBudget = budget - weight(sourceLine);
    let summary = clean;
    if (weight(summary) + 2 > summaryBudget) {
      const words = clean.split(" ");
      while (words.length && weight(words.join(" ") + "…") + 2 > summaryBudget) words.pop();
      summary = words.join(" ") + "…";
    }
    let body = "\n\n" + summary + sourceLine;
    for (const detail of details) {
      if (body.toLowerCase().includes(detail.toLowerCase())) continue;
      if (weight(body + "\n" + detail) <= budget) body += "\n" + detail;
      else if (detail === holder) {
        const short = detail.split(" · ").slice(0, detail.includes("% excluded") ? 2 : 1).join(" · ");
        if (weight(body + "\n" + short) <= budget) body += "\n" + short;
      }
    }
    return { shortText: header + body + footer, longText };
  }
  const options = { includeUrl: config.includeReplyUrl };
  const source = formatXContractSource(report);
  const shortText = formatBuildCheckStoryThread(report, config.appPublicUrl, options).primary;
  if (mode === "long" || mode === "auto") {
    return { shortText, longText: [formatBuildCheckStoryTweet(report, config.appPublicUrl, options), source].filter(Boolean).join("\n\n") };
  }
  return { shortText };
}

function hasOAuth1Credentials(config: XBotAuthConfig): boolean {
  return Boolean(
    config.apiKey &&
      config.apiSecret &&
      config.accessToken &&
      config.accessSecret
  );
}

export function getReadAuthHeader(
  config: XBotAuthConfig,
  method: "GET" | "POST",
  url: string
): string {
  if (config.bearerToken) {
    return `Bearer ${config.bearerToken}`;
  }
  if (config.oauth2UserToken) {
    return `Bearer ${config.oauth2UserToken}`;
  }
  if (hasOAuth1Credentials(config)) {
    return signOAuth1Header({
      method,
      url,
      apiKey: config.apiKey!,
      apiSecret: config.apiSecret!,
      accessToken: config.accessToken!,
      accessSecret: config.accessSecret!,
    });
  }
  throw new Error(
    "Missing X API read credentials (need X_BEARER_TOKEN, X_OAUTH2_ACCESS_TOKEN, or X OAuth 1.0a keys)."
  );
}

export function getWriteAuthHeader(
  config: XBotAuthConfig,
  method: "GET" | "POST",
  url: string
): string {
  if (hasOAuth1Credentials(config)) {
    return signOAuth1Header({
      method,
      url,
      apiKey: config.apiKey!,
      apiSecret: config.apiSecret!,
      accessToken: config.accessToken!,
      accessSecret: config.accessSecret!,
    });
  }
  if (config.oauth2UserToken) {
    return `Bearer ${config.oauth2UserToken}`;
  }
  throw new Error(
    "Missing X API write credentials (need X OAuth 1.0a keys or X_OAUTH2_ACCESS_TOKEN with tweet.write & media.write)."
  );
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function parseRetryAfterSeconds(headers: Headers): number | undefined {
  const retryAfterRaw = headers.get("retry-after");
  if (retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.ceil(secs);
    }
  }
  const resetRaw = headers.get("x-rate-limit-reset");
  if (resetRaw) {
    const resetEpochSec = Number(resetRaw);
    if (Number.isFinite(resetEpochSec) && resetEpochSec > 0) {
      const delta = Math.ceil(resetEpochSec - Date.now() / 1000);
      return Math.max(1, delta);
    }
  }
  return undefined;
}

async function fetchWithXRetry(
  url: string,
  buildInit: () => RequestInit,
  errorPrefix: string,
  transport: XApiTransportOptions = {}
): Promise<Response> {
  const fetchFn = transport.fetchImpl || fetch;
  const sleepFn = transport.sleepImpl || defaultSleep;
  const maxRetries = Math.max(0, transport.maxRateLimitRetries ?? 2);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetchFn(url, buildInit());
    if (res.ok) return res;

    const retryAfterSec = parseRetryAfterSeconds(res.headers);
    const body = await res.text().catch(() => "");
    const isTransient = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;

    if (isTransient && attempt < maxRetries) {
      const backoffMs =
        retryAfterSec !== undefined
          ? Math.min(30_000, Math.max(500, retryAfterSec * 1000))
          : Math.min(16_000, 1000 * 2 ** attempt);
      await sleepFn(backoffMs);
      continue;
    }

    let detail = body;
    if (url === "https://api.x.com/2/tweets") {
      // Validation errors can echo the entire input before giving the reason.
      try {
        const problem = JSON.parse(body);
        const reasons = (Array.isArray(problem.errors) ? problem.errors : [])
          .map((e: { message?: string }) => e?.message).filter((m: unknown) => typeof m === "string");
        detail = [...reasons, problem.detail, problem.title].filter(s => typeof s === "string").join(" · ") || "X rejected the post";
      } catch { /* Plain-text responses already contain the reason. */ }
    }
    throw new XApiError(
      `${errorPrefix} (${res.status}): ${detail.slice(0, 240)}`,
      res.status,
      retryAfterSec
    );
  }

  throw new XApiError(`${errorPrefix}: exhausted retry attempts`, 503);
}

export async function fetchBotUserId(
  config: XBotAuthConfig,
  transport?: XApiTransportOptions
): Promise<string> {
  const cleanHandle = config.botHandle.replace(/^@/, "");

  // A public lookup cannot prove who owns the credential used to post replies.
  if (hasOAuth1Credentials(config) || config.oauth2UserToken) {
    const meUrl = "https://api.x.com/2/users/me";
    const meRes = await fetchWithXRetry(meUrl, () => ({
      headers: { Authorization: getWriteAuthHeader(config, "GET", meUrl) },
    }), "X self-user lookup failed", transport);
    const me = (await meRes.json()).data;
    if (!me?.id || me.username?.toLowerCase() !== cleanHandle.toLowerCase()) {
      throw new Error(`X user authorization does not match @${cleanHandle}.`);
    }
    return me.id;
  }

  const url = `https://api.x.com/2/users/by/username/${encodeURIComponent(cleanHandle)}`;
  const res = await fetchWithXRetry(
    url,
    () => ({
      headers: {
        Authorization: getReadAuthHeader(config, "GET", url),
      },
    }),
    "X user lookup failed",
    transport
  );
  const data = (await res.json()) as { data?: { id?: string } };
  if (!data?.data?.id) {
    throw new Error(`Unable to resolve X user ID for @${cleanHandle}`);
  }
  return data.data.id;
}

interface RawXUrlEntity {
  expanded_url?: string;
  unwound_url?: string;
  url?: string;
  start?: number;
  end?: number;
}

interface RawXTweet {
  id: string;
  text: string;
  author_id?: string;
  in_reply_to_user_id?: string;
  conversation_id?: string;
  created_at?: string;
  display_text_range?: [number, number];
  note_tweet?: {
    text?: string;
    entities?: {
      urls?: RawXUrlEntity[];
    };
  };
  entities?: {
    urls?: RawXUrlEntity[];
    mentions?: Array<{ start: number; end: number; username: string; id?: string }>;
  };
  referenced_tweets?: Array<{
    type: "replied_to" | "quoted" | "retweeted";
    id: string;
  }>;
}

interface RawXUser {
  id: string;
  username: string;
  name?: string;
  profile_image_url?: string;
  pinned_tweet_id?: string;
  protected?: boolean;
  description?: string;
  url?: string;
  entities?: {
    url?: { urls?: RawXUrlEntity[] };
    description?: { urls?: RawXUrlEntity[] };
  };
}

// A profile's token evidence is limited to its bio and its author's original posts.
type ProfileSource = "bio" | "pinned post" | "recent original post";
type ProfileAddress = { address: string; source: ProfileSource; labeled: boolean; venue?: ContractOrigin["venue"]; postId?: string };

const EVM_EXPLORERS = new Set(["etherscan.io", "basescan.org", "arbiscan.io", "bscscan.com",
  "polygonscan.com", "robin.etherscan.io", "robinhoodchain.blockscout.com"]);

function tokenLink(url: URL): Pick<ProfileAddress, "address" | "venue"> | null {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const mint = launchPageMint(url);
  if (mint !== undefined) return mint ? { address: mint, venue: venueForInput(url.href, mint) } : null;
  const host = url.hostname.replace(/^www\./, "");
  const address = url.pathname.match(/^\/token\/([a-z\d]+)\/?$/i)?.[1];
  if (!address) return null;
  if (host === "solscan.io" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) && bs58.decode(address).length === 32) {
    return { address, venue: "token explorer" };
  }
  return EVM_EXPLORERS.has(host) && /^0x[\da-f]{40}$/i.test(address)
    ? { address: address.toLowerCase(), venue: "token explorer" } : null;
}

function publishedUrls(text: string, urls: RawXUrlEntity[]): string[] {
  const links = [...text.matchAll(/https?:\/\/[^\s<>"']+/gi)].map(match => match[0]);
  for (const entity of urls) links.push(entity.unwound_url || entity.expanded_url || "");
  return links;
}

function profileAddresses(text: string, urls: RawXUrlEntity[], source: ProfileSource): ProfileAddress[] {
  const results: ProfileAddress[] = [];
  for (const link of publishedUrls(text, urls)) {
    try {
      const token = tokenLink(new URL(link));
      if (token) results.push({ ...token, source, labeled: true });
    } catch { /* Incomplete URL entities carry no token evidence. */ }
  }
  const plain = text.replace(/(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}\/\S+|@[\w]+)/gi, " ");
  for (const match of plain.matchAll(/(?<![\w])(?:0x[\da-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})(?![\w])/g)) {
    const before = plain.slice(0, match.index).trimEnd();
    const labeled = /(?:\b(?:ca|contract(?:\s+address)?|mint(?:\s+address)?|token\s+address)|\$[\w]{1,20})[\s:：=|·–—-]*$/i.test(before);
    if (!labeled && /\b(?:wallet|donations?|tips?|treasury)\b[^\n]{0,40}$/i.test(before)) continue;
    const address = match[0];
    if (/^0x[\da-f]{40}$/i.test(address)) results.push({ address: address.toLowerCase(), source, labeled });
    else if (bs58.decode(address).length === 32) results.push({ address, source, labeled });
  }
  return results;
}

function addressesInPost(post: RawXTweet, source: ProfileSource) {
  return profileAddresses(post.note_tweet?.text || post.text, [
    ...(post.entities?.urls || []), ...(post.note_tweet?.entities?.urls || []),
  ], source).map(candidate => ({ ...candidate, postId: post.id }));
}

// Only consider a dedicated HTTPS homepage. Shared profiles, marketplaces and
// shorteners are poor evidence of which project published an explorer link.
const SHARED_HOMEPAGE_HOSTS = new Set([
  ...X_HOSTNAMES, ...SOLSHIELD_OWN_HOSTS, ...EVM_EXPLORERS, ...VERIFIED_SOLANA_DAPPS.map(entry => entry.domain),
  "t.co", "t.me", "telegram.org", "discord.gg", "discord.com", "linktr.ee", "linktree.com", "beacons.ai",
  "linkin.bio", "lnk.bio", "bio.link", "campsite.bio", "bit.ly", "tinyurl.com", "ow.ly", "is.gd", "buff.ly",
  "shorturl.at", "tiny.cc", "cutt.ly", "rebrand.ly", "goo.gl", "lnkd.in", "github.com", "github.io", "gitlab.com",
  "youtube.com", "youtu.be", "reddit.com", "linkedin.com", "instagram.com", "facebook.com", "tiktok.com",
  "medium.com", "notion.so", "notion.site", "substack.com", "ponsfamily.com", "dextools.io", "geckoterminal.com",
  "coingecko.com", "coinmarketcap.com", "dexview.com", "axiom.trade", "gmgn.ai", "photon-sol.tinyastro.io",
  "vercel.app", "netlify.app", "pages.dev", "railway.app", "carrd.co", "webflow.io", "wixsite.com",
]);

function projectHome(raw: string, upgradeHttp = false): string | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");
    if ((url.protocol !== "https:" && !(upgradeHttp && url.protocol === "http:")) ||
        url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash ||
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z]{2,63}$/.test(host) ||
        isBlockedHostname(host) || SHARED_HOMEPAGE_HOSTS.has(host)) return null;
    url.protocol = "https:";
    return url.href;
  } catch { return null; }
}

function profileHomepage(user: RawXUser, upgradeHttp = false): string | null {
  const profileEntities = [...(user.entities?.url?.urls || []), ...(user.entities?.description?.urls || [])];
  // A website-only scan uses the address the author published, never a redirect destination.
  const entities = upgradeHttp ? profileEntities.map(({ expanded_url }) => ({ expanded_url })) : profileEntities;
  const profileLinks = publishedUrls([user.url || "", user.description || ""].join("\n"), entities);
  const sites = new Set(profileLinks.map(link => projectHome(link, upgradeHttp)).filter((site): site is string => !!site));
  return sites.size === 1 ? [...sites][0] : null;
}

function corroboratedHomepage(user: RawXUser, posts: RawXTweet[]): string | null {
  const site = profileHomepage(user);
  if (!site) return null;
  return posts.some(post => publishedUrls(post.note_tweet?.text || post.text, [
    ...(post.entities?.urls || []), ...(post.note_tweet?.entities?.urls || []),
  ]).some(link => {
    if (!URL.canParse(link)) return false;
    const url = new URL(link);
    // An original may advertise a product page on its own site. Only the
    // canonical profile homepage is fetched, never a path from a post.
    return url.origin + "/" === site && !url.username && !url.password && !url.search && !url.hash &&
      /^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\/?)?$/i.test(url.pathname) &&
      !/^\/(?:go|r|out|away|redirect|external|url|link)(?:\/|$)/i.test(url.pathname);
  })) ? site : null;
}

function quotePublishesHomepage(post: RawXTweet, authorId: string, site: string): boolean {
  if (post.author_id !== authorId || post.in_reply_to_user_id || post.referenced_tweets?.length !== 1 ||
      post.referenced_tweets[0].type !== "quoted") return false;
  const visible = displayedText(post);
  if (!visible) return false;
  if (publishedUrls(visible.text, []).some(link => projectHome(link) === site)) return true;

  // X places the automatic quoted-post attachment outside the author's display range.
  // Only expand a t.co token that occupies its exact span in the author's own text.
  return (post.entities?.urls ?? []).some(entity => {
    const { start, end, url, expanded_url, unwound_url } = entity;
    return typeof start === "number" && typeof end === "number" && Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
      start >= visible.start && end <= visible.end && start < end && !!url && /^https:\/\/t\.co\/[a-z0-9]+$/i.test(url) &&
      visible.points.slice(start, end).join("") === url && !!expanded_url && projectHome(expanded_url) === site &&
      (!unwound_url || projectHome(unwound_url) === site);
  });
}

type ProjectPageReader = NonNullable<XApiTransportOptions["fetchProjectHomepage"]>;

async function readProjectPage(page: string, read: ProjectPageReader, signal: AbortSignal) {
    // requestPublicHttp pins its socket to validated public DNS and never follows a redirect.
    const response = await read(page, { method: "GET", redirect: "manual", signal, headers: { Accept: "text/html" } });
    if (response.status !== 200 || response.redirected || (response.url && response.url !== page) ||
        !/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type") || "")) {
      await response.body?.cancel();
      return null;
    }
    const html = (await readPublicBody(response, 128 * 1024)).toString("utf8");
    // Next's bundled HTML parser never executes page scripts or requests assets.
    const parser: { parse(source: string): Pick<Element, "querySelector" | "querySelectorAll"> } =
      require("next/dist/compiled/node-html-parser");
    const document = parser.parse(html);
    const anchors = Array.from(document.querySelectorAll("a[href]"));
    if (anchors.length > 256) return null;
    return { anchors: anchors.filter(anchor => !anchor.closest(
      'template,script,style,noscript,textarea,title,iframe,svg,xmp,plaintext,noembed,noframes,[hidden],[aria-hidden="true"]'
    )), hasBase: !!document.querySelector("base[href]") };
}

function hasMintLabel(anchor: Element): boolean {
  const row = anchor.parentNode as Element | null;
  if (!row || !["P", "LI", "DIV", "DD", "TD"].includes(row.tagName) || row.querySelectorAll("a[href]").length !== 1) return false;
  let label = "";
  for (const node of Array.from(row.childNodes)) {
    if (node === anchor) break;
    if (node.nodeType === 3) label += node.textContent ?? "";
    else if (node.nodeType !== 8) return false;
  }
  return /^(?:\$[\w]{1,20}\s+)?(?:mint(?:\s+address)?|ca|contract\s+address)\s*[:：=]?$/i.test(label.trim());
}

function matchesDisplayedMint(anchor: Element, address: string): boolean {
  let text = (anchor.textContent ?? "").trim();
  if (address.startsWith("0x")) text = text.toLowerCase();
  const abbreviated = /^([a-z\d]{3,})(?:…|\.{3})([a-z\d]{3,})$/i.exec(text);
  if (abbreviated) return address.startsWith(abbreviated[1]) && address.endsWith(abbreviated[2]);
  if (/^(?:0x[\da-f]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/i.test(text)) return text === address;
  return /^(?:view(?: on (?:explorer|solscan))?|explorer|solscan)$/i.test(text);
}

async function capturedProjectToken(home: string, username: string, read: ProjectPageReader) {
  try {
    const signal = AbortSignal.timeout(5000);
    const homepage = await readProjectPage(home, read, signal);
    if (!homepage) return null;
    const tokens = new Map<string, NonNullable<ReturnType<typeof tokenLink>>>();
    const accounts = new Set<string>();
    const details = new Set<string>();
    for (const anchor of homepage.anchors) {
      const href = anchor.getAttribute("href");
      if (!homepage.hasBase && href) {
        const path = href.startsWith(home) ? href.slice(home.length - 1) : href;
        if (/^\/(?:flywheel|tokenomics)\/?$/.test(path)) details.add(new URL(path, home).href);
      }
      if (!href || !URL.canParse(href)) continue;
      const url = new URL(href);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) continue;
      const host = url.hostname.replace(/^www\./, "");
      if (host === "x.com" || host === "twitter.com") {
        const name = /^\/([a-z0-9_]{1,15})\/?$/i.exec(url.pathname)?.[1];
        if (name && !url.search) accounts.add(name.toLowerCase());
      }
      if (url.search && !(host === "raydium.io" && [...url.searchParams].length === 1 && url.searchParams.has("mint"))) continue;
      const token = tokenLink(url);
      if (token) {
        // Identical 0x addresses on different explorer networks may be different contracts.
        const network = token.address.startsWith("0x") ? host : "solana";
        tokens.set(network + ":" + token.address, token);
      }
    }
    if (accounts.size !== 1 || !accounts.has(username.toLowerCase()) || tokens.size > 1) return null;
    let sourcePage = home;
    if (!tokens.size) {
      if (details.size !== 1) return null;
      [sourcePage] = details;
      const detail = await readProjectPage(sourcePage, read, signal);
      if (!detail || detail.hasBase) return null;
      let hasLabeledToken = false;
      for (const anchor of detail.anchors) {
        const href = anchor.getAttribute("href") || "";
        const url = URL.canParse(href) ? new URL(href) : null;
        const token = url && !url.search && !url.hash ? tokenLink(url) : null;
        if (hasMintLabel(anchor)) {
          if (token?.venue !== "token explorer" || !matchesDisplayedMint(anchor, token.address)) return null;
          hasLabeledToken = true;
        }
        if (url && token) {
          const network = token.address.startsWith("0x") ? url.hostname.replace(/^www\./, "") : "solana";
          tokens.set(network + ":" + token.address, token);
        }
      }
      if (!hasLabeledToken || tokens.size !== 1) return null;
    }
    const [token] = tokens.values();
    return { target: token.address, source: "captured page" as const,
      contractOrigin: { ...token, location: "captured page" as const, handle: username },
      extraText: "The project website linked by @" + username + " lists " + token.address + " on " + sourcePage + "." };
  } catch { return null; }
}

async function dexLinksAuthor(address: string, username: string, fetchImpl: typeof fetch) {
  const response = await fetchImpl("https://api.dexscreener.com/latest/dex/tokens/" + address, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Token profile lookup returned HTTP " + response.status);
  const { pairs } = await response.json() as { pairs?: Array<{
    baseToken?: { address?: string }; info?: { socials?: Array<{ url?: string }> };
  }> | null };
  return pairs?.some(pair => {
    const base = pair.baseToken?.address;
    if ((address.startsWith("0x") ? base?.toLowerCase() : base) !== address) return false;
    return pair.info?.socials?.some(social => {
      try {
        const url = new URL(social.url || "");
        return /^(?:www\.)?(?:x|twitter)\.com$/i.test(url.hostname) &&
          url.pathname.replace(/\/$/, "").toLowerCase() === "/" + username.toLowerCase();
      } catch { return false; }
    });
  }) ?? false;
}

function parseSingleAddress(address: string): string | null {
  if (/^0x[\da-f]{40}$/i.test(address)) return address.toLowerCase();
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) && bs58.decode(address).length === 32 ? address : null;
}

function parseSingleGithubRepoUrl(raw: string): string | null {
  const cleaned = raw.trim().replace(/[),.!?;:]+$/, "");
  if (!cleaned) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : "https://" + cleaned);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) {
      return null;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "github.com") return null;
    const match = /^\/([a-z0-9](?:[a-z0-9-]{0,38}))\/([a-z0-9._-]{1,100})(?:\.git)?\/?$/i.exec(url.pathname);
    if (!match) return null;
    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, "");
    if (!repo || repo === "." || repo === "..") return null;
    return `https://github.com/${owner}/${repo}`;
  } catch {
    return null;
  }
}

function resolveSingleGithubTarget(rawArg: string, expandedUrls: string[]): string | null {
  const direct = parseSingleGithubRepoUrl(rawArg);
  if (direct) return direct;
  if (/^https?:\/\/t\.co\/[a-z0-9]+$/i.test(rawArg) && expandedUrls.length === 1) {
    return parseSingleGithubRepoUrl(expandedUrls[0]);
  }
  return null;
}

const DIRECT_SCAN_VERBS = "(?:scan|audit|check|verify|cek)";

// X can prepend the recipient's handle to an address-only reply. Bind this
// shortcut to the actual parent account, independently of the visible text.
export function mainAccountScanTarget(mention: XMentionItem, botUserId: string): string | null {
  if (mention.authorId === botUserId || mention.referencedTweets.some(ref => ref.type === "retweeted")) return null;
  const text = mention.text.trim();
  const command = new RegExp(
    `^(?:@[a-z0-9_]{1,15}[\\s,:]+)*@usesolshield[\\s,:]+${DIRECT_SCAN_VERBS}\\s+(?:(?:ca|repo|github)[\\s:]+)?(\\S+)$`,
    "i"
  ).exec(text);
  let targetArg = command?.[1];
  if (targetArg) {
    const addr = parseSingleAddress(targetArg);
    if (addr) return addr;
    return resolveSingleGithubTarget(targetArg, mention.expandedUrls);
  }
  const [parent] = mention.referencedTweets;
  if (!mention.authorId || mention.inReplyToUserId !== botUserId ||
      mention.referencedTweets.length !== 1 || parent?.type !== "replied_to" ||
      (parent.authorId && parent.authorId !== botUserId) || mention.expandedUrls.length) return null;
  targetArg = text.replace(/^@usesolshield\s+/i, "");
  return parseSingleAddress(targetArg);
}

type ScanTarget = { target: string; extraText: string };
type RequestedPlan = { scan?: ScanTarget; fallbackSite?: ScanTarget; authorId?: string; username?: string; checkHomepage?: true; ambiguity?: ContractAmbiguity };

export type ContractAmbiguity = {
  kind: "ambiguous";
  candidates: { address: string; source: "project post" | ProfileSource }[];
  more: boolean;
};

type ResolvedScan = { target: string; extraText: string; source?: ProfileSource | "captured page" | "project website"; contractOrigin?: ContractOrigin };

function contractAmbiguity(candidates: ProfileAddress[], source?: "project post"): ContractAmbiguity | undefined {
  const distinct = new Map<string, ContractAmbiguity["candidates"][number]>();
  for (const candidate of candidates) {
    if (candidate.labeled && !distinct.has(candidate.address)) {
      distinct.set(candidate.address, { address: candidate.address, source: source ?? candidate.source });
    }
  }
  if (distinct.size >= 2) return { kind: "ambiguous", candidates: [...distinct.values()].slice(0, 2), more: distinct.size > 2 };
}

const BUILDCHECK_X_ACCOUNTS: Record<string, string> = {
  usesolshield: "2120976003053023232",
  solshieldscan: "2124709065653923840",
};

// The WHOAPED report is shown inside the launch video, so X supplies no report URL.
const BABY_LAUNCH_DEMO = { postId: "2126641504525373602", reportId: "bc_35714bd87b" };

export type BabyRequest =
  | { kind: "scan"; mention: XMentionItem }
  | { kind: "report"; reportId: string }
  | { kind: "needs-target" };

function isProjectTarget(username: string, requester?: string): boolean {
  const name = username.toLowerCase();
  return !Object.hasOwn(BUILDCHECK_X_ACCOUNTS, name) && name !== requester?.toLowerCase();
}

function linkedBuildCheckReports(post: XReferencedTweetContext): string[] {
  const urls = [...(post.expandedUrls ?? []), ...(post.text?.match(/https?:\/\/[^\s<>"']+/gi) ?? [])];
  const ids = new Set<string>();
  for (const link of urls) {
    if (!URL.canParse(link)) continue;
    const url = new URL(link);
    if (url.protocol !== "https:" || !SOLSHIELD_OWN_HOSTS.has(url.hostname) || url.port ||
        url.username || url.password || url.hash) continue;
    if (url.pathname === "/buildcheck") {
      const id = url.searchParams.get("report");
      if (url.searchParams.size === 1 && isValidBuildCheckReportId(id) && id === id.trim()) ids.add(id);
      continue;
    }
    if (url.searchParams.size === 0) {
      const clean = /^\/buildcheck\/c\/(bc_[a-z0-9_-]{4,36})(?:\/[a-z0-9-]{1,64})?\/?$/i.exec(url.pathname);
      const id = clean?.[1];
      if (isValidBuildCheckReportId(id)) ids.add(id);
    }
  }
  return [...ids];
}

/** Only an intentionally typed X command can select the separate baby card. */
export function planBabyRequest(mention: XMentionItem, handle: string, botUserId: string): BabyRequest | null {
  const name = handle.toLowerCase();
  if (!Object.hasOwn(BUILDCHECK_X_ACCOUNTS, name) || !mention.authorId || mention.authorId === botUserId ||
      Object.values(BUILDCHECK_X_ACCOUNTS).includes(mention.authorId)) return null;
  const [parent] = mention.referencedTweets;
  const isReply = !!parent || !!mention.inReplyToUserId;
  if (isReply && (mention.referencedTweets.length !== 1 || parent?.type !== "replied_to" ||
      mention.visibleReply?.addressedBotId !== botUserId)) return null;
  const text = (isReply ? mention.visibleReply!.text : mention.text).trim();
  const command = /^@([a-z0-9_]{1,15})\s+baby(?:\s+(\S+))?$/i.exec(text);
  if (!command || command[1].toLowerCase() !== name) return null;

  const tag = "@" + handle;
  let scanText = tag;
  let resolvedExpandedUrls = mention.expandedUrls;
  if (command[2]) {
    const input = command[2];
    if (/^@[a-z0-9_]{1,15}$/i.test(input)) {
      if (mention.expandedUrls.length) return null;
      if (!isProjectTarget(input.slice(1), mention.authorUsername)) return null;
      scanText += " scan " + input;
    } else {
      const address = parseSingleAddress(input);
      if (address) {
        if (mention.expandedUrls.length) return null;
        scanText += " scan " + address;
      } else {
        const repoUrl = resolveSingleGithubTarget(input, mention.expandedUrls);
        if (!repoUrl) return null;
        scanText += " scan " + repoUrl;
        resolvedExpandedUrls = [repoUrl];
      }
    }
  } else {
    if (mention.expandedUrls.length) return null;
    if (!parent?.authorId || parent.authorId !== mention.inReplyToUserId || parent.authorId === mention.authorId) {
      return { kind: "needs-target" };
    }
    const ids = linkedBuildCheckReports(parent);
    if (parent.id === BABY_LAUNCH_DEMO.postId) {
      if (parent.authorId !== BUILDCHECK_X_ACCOUNTS.usesolshield || ids.some(id => id !== BABY_LAUNCH_DEMO.reportId)) {
        return { kind: "needs-target" };
      }
      return { kind: "report", reportId: BABY_LAUNCH_DEMO.reportId };
    }
    const fromBot = parent.authorId === botUserId || Object.values(BUILDCHECK_X_ACCOUNTS).includes(parent.authorId);
    if (fromBot || ids.length) {
      return fromBot && ids.length === 1 ? { kind: "report", reportId: ids[0] } : { kind: "needs-target" };
    }
  }
  // Keep the parent, URLs and author IDs intact so both modes resolve the same evidence.
  return { kind: "scan", mention: { ...mention, text: scanText, expandedUrls: resolvedExpandedUrls,
    visibleReply: isReply ? { text: scanText, addressedBotId: botUserId } : undefined } };
}

type ProjectReplyRequest = { kind: "tag" } | { kind: "address"; address: string };

function projectReplyWithoutCommand(mention: XMentionItem, handle: string, botUserId: string): ProjectReplyRequest | null {
  const [parent] = mention.referencedTweets;
  if (mention.referencedTweets.length !== 1 || parent.type !== "replied_to" ||
      !mention.authorId || !parent.authorId || parent.authorId !== mention.inReplyToUserId ||
      parent.authorId === mention.authorId || parent.authorId === botUserId || mention.expandedUrls.length) return null;

  const parentName = parent.authorUsername?.toLowerCase();
  if (parentName === "usesolshield" || parentName === "solshieldscan") return null;
  const botTag = "@" + handle.toLowerCase();
  if (mention.visibleReply !== undefined) {
    if (mention.visibleReply?.addressedBotId !== botUserId) return null;
    const words = mention.visibleReply.text.trim().split(/\s+/);
    if (words.length === 1 && words[0].toLowerCase() === botTag) return { kind: "tag" };
    if (words.length !== 2) return null;
    const [first, second] = words;
    const address = first.toLowerCase() === botTag ? second : second.toLowerCase() === botTag ? first : "";
    const target = parseSingleAddress(address);
    return target ? { kind: "address", address: target } : null;
  }
  // With no display range, X may have added the bot to the reply header.
  // Preserve the legacy bare-tag grammar without treating a typed CA as opt-in.
  const tags = mention.text.trim().toLowerCase().split(/\s+/);
  if (tags.at(-1) !== botTag) return null;
  // X can include the direct parent's handle before the tag the requester typed.
  return tags.length === 1 || (tags.length === 2 && !!parentName && tags[0] === "@" + parentName)
    ? { kind: "tag" } : null;
}

export function requestedScanPlan(mention: XMentionItem, handle: string, botUserId: string): RequestedPlan | null {
  if (mention.authorId === botUserId || mention.referencedTweets.some(ref => ref.type === "retweeted")) return null;
  if (mention.visibleReply !== undefined) {
    const visible = mention.visibleReply;
    if (!visible) return null;
    mention = { ...mention, text: visible.text };
    if (visible.addressedBotId !== botUserId) {
      // The main account separately accepts a CA-only reply directly to its own post.
      const target = handle.toLowerCase() === "usesolshield" && mention.inReplyToUserId === botUserId &&
        !visible.text.includes("@") ? mainAccountScanTarget(mention, botUserId) : null;
      return target ? { scan: { target, extraText: target } } : null;
    }
  }
  const command = new RegExp(
    `^(?:@[a-z0-9_]{1,15}[\\s,:]+)*?@([a-z0-9_]{1,15})[\\s,:]+${DIRECT_SCAN_VERBS}(?:\\s+@([a-z0-9_]{1,15}))?[!?.]?$`,
    "i"
  ).exec(mention.text.trim());
  const directed = command?.[1].toLowerCase() === handle.toLowerCase();
  const projectReply = command ? null : projectReplyWithoutCommand(mention, handle, botUserId);
  if (projectReply?.kind === "address") return { scan: { target: projectReply.address, extraText: projectReply.address } };
  const tagOnly = projectReply?.kind === "tag";
  if (directed && command?.[2]) {
    const username = command[2].toLowerCase();
    return isProjectTarget(username, mention.authorUsername) ? { username } : null;
  }
  if (handle.toLowerCase() === "usesolshield") {
    const target = mainAccountScanTarget(mention, botUserId);
    if (target) return { scan: { target, extraText: target } };
    if (!directed && !tagOnly) return null;
  }
  if (directed || tagOnly) {
    const refs = mention.referencedTweets.filter(ref => ref.type === "replied_to" || ref.type === "quoted");
    if (refs.length === 1) {
      const ref = refs[0];
      if (ref.authorId && ref.authorId !== botUserId && ref.authorId !== mention.authorId &&
          !(ref.type === "replied_to" && mention.inReplyToUserId && ref.authorId !== mention.inReplyToUserId)) {
        const candidates = profileAddresses(ref.text || "", (ref.expandedUrls ?? []).map(expanded_url => ({ expanded_url })), "recent original post");
        const distinct = new Set(candidates.map(c => c.address));
        if (distinct.size > 1) {
          const ambiguity = contractAmbiguity(candidates, "project post");
          return ambiguity ? { ambiguity } : null;
        }
        if (candidates.some(c => c.labeled)) return { scan: { target: candidates[0].address, extraText: ref.text || candidates[0].address } };
        // A bare CA in a post remains usable when it is the entire post.
        if (distinct.size === 1 && ref.text?.trim().toLowerCase() === candidates[0].address.toLowerCase()) {
          return { scan: { target: candidates[0].address, extraText: ref.text } };
        }
        if (tagOnly) return distinct.size === 0 && mention.visibleReply?.addressedBotId === botUserId
          ? { authorId: ref.authorId, checkHomepage: true } : { authorId: ref.authorId };
        if (ref.text) {
          const explicit = projectFromPost(ref.text, ref.expandedUrls || []);
          const fallbackSite = explicit && /^https?:\/\//i.test(explicit.target) ? explicit : undefined;
          return { authorId: ref.authorId, fallbackSite };
        }
      }
    }
    if (handle.toLowerCase() === "usesolshield" || refs.length > 1) return null;
  }
  return planMentionScan(mention, handle, botUserId);
}

export async function resolveRequestedTarget(
  mention: XMentionItem, config: XBotAuthConfig, botUserId: string, transport?: XApiTransportOptions,
): Promise<ResolvedScan | ContractAmbiguity | null> {
  const plan = requestedScanPlan(mention, config.botHandle, botUserId);
  if (plan?.ambiguity) return plan.ambiguity;
  if (plan?.scan) {
    const address = plan.scan.target;
    if (!/^(?:0x[\da-f]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/i.test(address)) return plan.scan;
    const direct = projectFromPost(mention.text, mention.expandedUrls);
    const parent = direct?.target === address ? undefined : mention.referencedTweets.find(ref =>
      profileAddresses(ref.text ?? "", (ref.expandedUrls ?? []).map(expanded_url => ({ expanded_url })), "recent original post")
        .some(candidate => candidate.address === address));
    const origin = parent ?? mention;
    return { ...plan.scan, contractOrigin: { address, location: parent ? "project post" : "request post",
      postId: origin.id, venue: venueForInput([origin.text, ...(origin.expandedUrls ?? [])].join(" "), address) } };
  }
  if (!plan?.authorId && !plan?.username) return null;
  const usersUrl = "https://api.x.com/2/users/";
  const profileUrl = usersUrl + (plan.username ? "by/username/" + encodeURIComponent(plan.username) : encodeURIComponent(plan.authorId!));
  const postFields = "author_id,note_tweet,entities,referenced_tweets,display_text_range,in_reply_to_user_id";
  async function read(url: string) {
    try {
      return await fetchWithXRetry(url, () => ({
        headers: { Authorization: getReadAuthHeader(config, "GET", url) },
        signal: AbortSignal.timeout(12000),
      }), "X project author lookup failed", transport);
    } catch (err) {
      if (err instanceof XApiError && [403, 404].includes(err.status)) return null;
      throw err;
    }
  }
  const profile = await read(profileUrl + "?" + new URLSearchParams({
    "user.fields": "username,url,description,entities,pinned_tweet_id,protected", expansions: "pinned_tweet_id",
    "tweet.fields": postFields,
  }));
  if (!profile) return plan.fallbackSite ?? null;
  const { data: user, includes } = await profile.json() as {
    data?: RawXUser; includes?: { tweets?: RawXTweet[] };
  };
  if (!user?.id || user.id === botUserId || Object.values(BUILDCHECK_X_ACCOUNTS).includes(user.id) ||
      user.id === mention.authorId || user.protected ||
      (plan.authorId && user.id !== plan.authorId) || (plan.username && user.username?.toLowerCase() !== plan.username)) return null;
  const authorId = user.id;
  const candidates = profileAddresses(user.description || "", [
    ...(user.entities?.description?.urls || []), ...(user.entities?.url?.urls || []),
  ], "bio");
  const ownOriginal = (post: RawXTweet) => post.author_id === authorId && !post.referenced_tweets?.length;
  const originals: RawXTweet[] = [];
  const pinId = user.pinned_tweet_id;
  if (typeof pinId === "string" && /^\d{1,20}$/.test(pinId)) {
    let pin = includes?.tweets?.find(post => post.id === pinId);
    if (!pin) {
      // X can omit a public pin from the profile expansion while direct lookup succeeds.
      const res = await read("https://api.x.com/2/tweets/" + pinId + "?" + new URLSearchParams({ "tweet.fields": postFields }));
      if (res) {
        const { data } = await res.json() as { data?: RawXTweet };
        pin = data;
      }
    }
    if (pin?.id === pinId && typeof pin.text === "string" && !pin.in_reply_to_user_id && ownOriginal(pin)) {
      originals.push(pin);
      candidates.push(...addressesInPost(pin, "pinned post"));
    }
  }
  if (!candidates.length) {
    const timeline = await read(usersUrl + encodeURIComponent(authorId) + "/tweets?" + new URLSearchParams({
      exclude: "replies,retweets", max_results: "5", "tweet.fields": postFields,
    }));
    if (timeline) {
      const { data } = await timeline.json() as { data?: RawXTweet[] };
      const recent = (data ?? []).slice(0, 5);
      for (const post of recent.filter(ownOriginal)) {
        originals.push(post);
        candidates.push(...addressesInPost(post, "recent original post"));
      }
      if (plan.checkHomepage && !candidates.length && typeof user.username === "string" && /^[a-z0-9_]{1,15}$/i.test(user.username) &&
          (!mention.referencedTweets[0].authorUsername || mention.referencedTweets[0].authorUsername.toLowerCase() === user.username.toLowerCase())) {
        const site = corroboratedHomepage(user, originals);
        if (site) return capturedProjectToken(site, user.username, transport?.fetchProjectHomepage ?? requestPublicHttp);
        const home = profileHomepage(user, true);
        if (home) {
          const post = recent.find(item => quotePublishesHomepage(item, authorId, home));
          if (post) return { target: home, source: "project website",
            extraText: `@${user.username} lists ${home} in their X profile and linked it in their own text on post ${post.id}.` };
        }
      }
    }
  }
  if (new Set(candidates.map(item => item.address)).size !== 1) return contractAmbiguity(candidates) ?? plan.fallbackSite ?? null;
  const evidence = candidates.find(item => item.labeled) || candidates[0];
  if (!evidence.labeled && (!user.username ||
      !await dexLinksAuthor(evidence.address, user.username, transport?.fetchImpl || fetch))) return plan.fallbackSite ?? null;
  return {
    target: evidence.address, source: evidence.source,
    contractOrigin: { address: evidence.address, location: evidence.source, handle: user.username, postId: evidence.postId, venue: evidence.venue },
    extraText: "Contract " + evidence.address + " found in the " + evidence.source + " of @" + user.username + ".",
  };
}

export async function resolveRequestedScan(
  mention: XMentionItem, config: XBotAuthConfig, botUserId: string, transport?: XApiTransportOptions,
): Promise<ResolvedScan | null> {
  const resolution = await resolveRequestedTarget(mention, config, botUserId, transport);
  return resolution && "target" in resolution ? resolution : null;
}

// X entity and display offsets count Unicode code points, not UTF-16 code units.
function displayedText(tweet: RawXTweet) {
  const range = tweet.display_text_range;
  // Top-level entity offsets cannot be applied to a different long-form Note body.
  if (!Array.isArray(range) || range.length !== 2 || (tweet.note_tweet?.text && tweet.note_tweet.text !== tweet.text)) return null;
  const points = Array.from(tweet.text);
  const [start, end] = range;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > points.length) return null;
  return { points, start, end, text: points.slice(start, end).join("") };
}

function visibleReplyText(tweet: RawXTweet, handle: string, botUserId: string): XMentionItem["visibleReply"] {
  if (tweet.display_text_range === undefined || tweet.referenced_tweets?.length !== 1 || tweet.referenced_tweets[0].type !== "replied_to") return undefined;
  const visible = displayedText(tweet);
  if (!visible) return null;
  const { points, start, end, text } = visible;
  const expected = "@" + handle.toLowerCase();
  const mentions = tweet.entities?.mentions ?? [];
  const addressed = Array.isArray(mentions) && mentions.some(entity =>
    Number.isSafeInteger(entity?.start) && Number.isSafeInteger(entity.end) && entity.start >= start && entity.end <= end &&
    entity.end > entity.start && entity.username?.toLowerCase() === handle.toLowerCase() &&
    entity.id === botUserId && points.slice(entity.start, entity.end).join("").toLowerCase() === expected);
  return { text, addressedBotId: addressed ? botUserId : undefined };
}

export async function fetchBotMentions(
  config: XBotAuthConfig,
  botUserId: string,
  sinceId?: string | null,
  transport?: XApiTransportOptions
): Promise<XMentionItem[]> {
  const qs = new URLSearchParams({
    max_results: "10",
    expansions: "referenced_tweets.id,author_id,referenced_tweets.id.author_id",
    "tweet.fields":
      "created_at,conversation_id,author_id,in_reply_to_user_id,display_text_range,entities,referenced_tweets,note_tweet",
    "user.fields": "username",
  });
  if (sinceId) {
    qs.set("since_id", sinceId);
  }

  const url = `https://api.x.com/2/users/${encodeURIComponent(
    botUserId
  )}/mentions?${qs.toString()}`;

  const res = await fetchWithXRetry(
    url,
    () => ({
      headers: {
        Authorization: getReadAuthHeader(config, "GET", url),
      },
    }),
    "X mentions fetch failed",
    transport
  );

  const json = (await res.json()) as {
    data?: RawXTweet[];
    includes?: {
      tweets?: RawXTweet[];
      users?: RawXUser[];
    };
  };

  if (!Array.isArray(json.data)) return [];

  const refMap = new Map<string, RawXTweet>();
  for (const t of json.includes?.tweets || []) {
    refMap.set(t.id, t);
  }
  const userMap = new Map<string, RawXUser>();
  for (const u of json.includes?.users || []) {
    userMap.set(u.id, u);
  }

  const extractTweetUrls = (t?: RawXTweet): string[] => {
    const rawList = [
      ...(t?.note_tweet?.entities?.urls || []),
      ...(t?.entities?.urls || []),
    ];
    return Array.from(
      new Set(
        rawList
          .map((u) => u.unwound_url || u.expanded_url || u.url || "")
          .filter((u) => Boolean(u) && !isXMediaOrInternalUrl(u, t?.id))
      )
    );
  };

  // X can append a t.co permalink for the quoted post to the request itself.
  // The referenced post provides its project, so remove only that exact attachment.
  function requestText(tweet: RawXTweet): string {
    const text = tweet.note_tweet?.text || tweet.text;
    const quote = tweet.referenced_tweets?.find(ref => ref.type === "quoted");
    if (!quote) return text;
    const entities = [...(tweet.entities?.urls || []), ...(tweet.note_tweet?.entities?.urls || [])];
    const attachmentUrls = new Set<string>();
    for (const entity of entities) {
      const expanded = entity.expanded_url || entity.unwound_url || entity.url;
      if (!expanded) continue;
      try {
        const url = new URL(expanded);
        if (!["x.com", "twitter.com", "www.x.com", "www.twitter.com", "mobile.twitter.com"].includes(url.hostname)) continue;
        const id = url.pathname.match(/^\/(?:[\w]+\/status|i\/web\/status)\/(\d+)\/?$/)?.[1];
        if (id !== quote.id) continue;
        attachmentUrls.add(expanded);
        if (entity.url) attachmentUrls.add(entity.url);
      } catch { /* Ignore malformed URL entities. */ }
    }
    return text.replace(/https?:\/\/\S+/gi, url => attachmentUrls.has(url) ? "" : url).trim();
  }

  // Process oldest mentions first so lastMentionId advances monotonically
  const ordered = [...json.data].reverse();
  return ordered.map((t) => ({
    id: t.id,
    text: requestText(t),
    visibleReply: visibleReplyText(t, config.botHandle, botUserId),
    authorId: t.author_id,
    authorUsername: t.author_id ? userMap.get(t.author_id)?.username : undefined,
    inReplyToUserId: t.in_reply_to_user_id,
    conversationId: t.conversation_id,
    createdAt: t.created_at,
    expandedUrls: extractTweetUrls(t),
    referencedTweets: (t.referenced_tweets || []).map((ref) => {
      const resolved = refMap.get(ref.id);
      const refAuthor = resolved?.author_id ? userMap.get(resolved.author_id) : undefined;
      return {
        type: ref.type,
        id: ref.id,
        authorId: resolved?.author_id,
        authorUsername: refAuthor?.username,
        text: resolved?.note_tweet?.text || resolved?.text,
        expandedUrls: extractTweetUrls(resolved),
      };
    }),
  }));
}

/**
 * Fetches mention IDs that `@bot` has already replied to recently on X so distributed/restarted workers never double-post.
 */
export async function fetchBotRecentRepliedMentionIds(
  config: XBotAuthConfig,
  botUserId: string,
  transport?: XApiTransportOptions
): Promise<Set<string>> {
  const qs = new URLSearchParams({
    max_results: "20",
    "tweet.fields": "referenced_tweets",
  });
  const url = `https://api.x.com/2/users/${encodeURIComponent(
    botUserId
  )}/tweets?${qs.toString()}`;

  const res = await fetchWithXRetry(
    url,
    () => ({
      headers: {
        Authorization: getReadAuthHeader(config, "GET", url),
      },
    }),
    "X bot timeline fetch failed",
    transport
  );
  const json = (await res.json()) as {
    data?: Array<{
      id: string;
      referenced_tweets?: Array<{ type?: string; id?: string }>;
    }>;
  };
  const repliedIds = new Set<string>();
  for (const t of json.data || []) {
    for (const ref of t.referenced_tweets || []) {
      if (ref.type === "replied_to" && ref.id) {
        repliedIds.add(ref.id);
      }
    }
  }
  return repliedIds;
}

function extractUploadedMediaId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as { data?: { id?: unknown }; media_id_string?: unknown };
  if (typeof obj.data?.id === "string" && obj.data.id) return obj.data.id;
  if (typeof obj.media_id_string === "string" && obj.media_id_string) {
    return obj.media_id_string;
  }
  return null;
}

async function uploadMediaChunkedV2(
  config: XBotAuthConfig,
  pngBuffer: Buffer,
  transport?: XApiTransportOptions
): Promise<string> {
  const initUrl = "https://api.x.com/2/media/upload/initialize";
  const initRes = await fetchWithXRetry(
    initUrl,
    () => ({
      method: "POST",
      headers: {
        Authorization: getWriteAuthHeader(config, "POST", initUrl),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        media_type: "image/png",
        total_bytes: pngBuffer.byteLength,
        media_category: "tweet_image",
      }),
    }),
    "X media v2 initialize failed",
    transport
  );
  const initJson = (await initRes.json()) as unknown;
  const mediaId = extractUploadedMediaId(initJson);
  if (!mediaId) {
    throw new Error("X media v2 initialize response missing data.id");
  }

  const chunkSize = 2 * 1024 * 1024;
  let segmentIndex = 0;
  for (let offset = 0; offset < pngBuffer.byteLength; offset += chunkSize) {
    const slice = pngBuffer.subarray(offset, offset + chunkSize);
    const appendUrl = `https://api.x.com/2/media/upload/${encodeURIComponent(mediaId)}/append`;
    await fetchWithXRetry(
      appendUrl,
      () => {
        const form = new FormData();
        form.append("segment_index", String(segmentIndex));
        form.append("media", new Blob([new Uint8Array(slice)], { type: "image/png" }), "buildcheck.png");
        return {
          method: "POST",
          headers: {
            Authorization: getWriteAuthHeader(config, "POST", appendUrl),
          },
          body: form,
        };
      },
      "X media v2 append failed",
      transport
    );
    segmentIndex += 1;
  }

  const finalizeUrl = `https://api.x.com/2/media/upload/${encodeURIComponent(mediaId)}/finalize`;
  const finalizeRes = await fetchWithXRetry(
    finalizeUrl,
    () => ({
      method: "POST",
      headers: {
        Authorization: getWriteAuthHeader(config, "POST", finalizeUrl),
      },
    }),
    "X media v2 finalize failed",
    transport
  );
  const finalizeJson = (await finalizeRes.json().catch(() => null)) as unknown;
  return extractUploadedMediaId(finalizeJson) || mediaId;
}

/**
 * Uploads an Evidence Card PNG via X API v2 (`POST https://api.x.com/2/media/upload`),
 * automatically falling back to chunked v2 (`initialize` -> `append` -> `finalize`) for large payloads.
 */
export async function uploadEvidencePngToX(
  config: XBotAuthConfig,
  pngBuffer: Buffer,
  transport?: XApiTransportOptions
): Promise<string> {
  if (pngBuffer.byteLength > 4_500_000) {
    return uploadMediaChunkedV2(config, pngBuffer, transport);
  }

  const url = "https://api.x.com/2/media/upload";
  try {
    const res = await fetchWithXRetry(
      url,
      () => {
        const form = new FormData();
        form.append(
          "media",
          new Blob([new Uint8Array(pngBuffer)], { type: "image/png" }),
          "buildcheck.png"
        );
        form.append("media_category", "tweet_image");
        return {
          method: "POST",
          headers: {
            Authorization: getWriteAuthHeader(config, "POST", url),
          },
          body: form,
        };
      },
      "X media v2 upload failed",
      transport
    );

    const json = (await res.json()) as unknown;
    const mediaId = extractUploadedMediaId(json);
    if (!mediaId) {
      throw new Error("X media v2 upload response missing data.id");
    }
    return mediaId;
  } catch (err) {
    const canTryChunkedFallback =
      err instanceof XApiError &&
      (err.status === 400 || err.status === 413 || err.status === 415);
    if (!canTryChunkedFallback) {
      throw err;
    }
    return uploadMediaChunkedV2(config, pngBuffer, transport);
  }
}

export async function postReplyTweetOnX(
  config: XBotAuthConfig,
  params: {
    text: string;
    replyToTweetId?: string;
    mediaId?: string;
  },
  transport?: XApiTransportOptions
): Promise<{ tweetId: string }> {
  const url = "https://api.x.com/2/tweets";
  const payload: Record<string, unknown> = {
    text: params.text,
  };
  if (params.replyToTweetId) {
    payload.reply = {
      in_reply_to_tweet_id: params.replyToTweetId,
    };
  }
  if (params.mediaId) {
    payload.media = {
      media_ids: [params.mediaId],
    };
  }

  const res = await fetchWithXRetry(
    url,
    () => ({
      method: "POST",
      headers: {
        Authorization: getWriteAuthHeader(config, "POST", url),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }),
    "X post reply failed",
    { ...transport, maxRateLimitRetries: 0 }
  );

  const data = (await res.json()) as { data?: { id?: string } };
  if (!data?.data?.id) throw new Error("X did not return a reply ID.");
  return { tweetId: data.data.id };
}

export async function postPreparedXReportReply(config: XBotAuthConfig,
  reply: ReturnType<typeof prepareXReportReply>, replyToTweetId: string, mediaId: string | undefined,
  longPostGuard: { blocked: boolean }, transport?: XApiTransportOptions) {
  const send = (text: string) => postReplyTweetOnX(config, { text, replyToTweetId, mediaId }, transport);
  if (reply.longText && !longPostGuard.blocked) {
    try {
      return { ...await send(reply.longText), format: "detailed" };
    } catch (err) {
      if (!isXLengthRestrictionError(err)) throw err;
      longPostGuard.blocked = true;
    }
  }
  return { ...await send(reply.shortText), format: "compact" };
}
