import crypto from "node:crypto";
import { venueForInput } from "./launch-links";
import { attachPrivacyReceipt } from "./privacy-claim";
import { attachClaimInvestigations } from "./run-claim-investigation";
import { isAccessLimitedBrowserStop, normalizeSavedBuildVerdict, withStakingDepositClaim } from "./evidence";
import { isParkedStop } from "./site-state";
import { runLiveBrowserObservation } from "./browser-agent";
import { buildPlainAnswer, PLAIN_ANSWER_VERSION } from "./plain-answer";
import { fetchCoinListing } from "./coin-listing";
import { isProjectOwnPage, rankProjectSites, type CoinPageHint } from "./project-link";
import {
  collectChainTokenIntel,
  collectDomainIntel,
  collectGitHubForensics,
  collectXPostIntel,
  discoverGithubFromXHandle,
  discoverGithubRepoFromNpmPackages,
} from "./collectors";
import {
  extractEntitiesFromText,
  extractNpmPackagesFromText,
  isExcludedWebsiteHost,
  isSocialXHost,
  parseBuildCheckInput,
  parseXUrl,
} from "./input-parser";
import { TOKEN_EXPLORER_URL_RE } from "../firewall-input";
import { collectStakingUsage } from "./staking-usage";
import { collectStakingRewardClaim } from "./staking-reward-claim";
import { collectRobinhoodEscrow, attachEscrowClaims } from "./robinhood-escrow";
import type {
  BrowserRunSummary,
  BuildCheckReport,
  BuildCheckStreamEvent,
  BuildCheckerId,
  BuildCheckerState,
  ChainTokenIntelReport,
  DomainIntelReport,
  GitHubForensicReport,
  SocialMindshareReport,
  XPostIntelReport,
} from "./types";
import { assertSafePublicHttpUrl } from "./url-safety";
import {
  synthesizeWithVeniceBuildCheck,
  type VeniceBuildCheckOptions,
} from "./venice-buildcheck";
import {
  getCachedEntry,
  recordCoalescedHit,
  setCachedEntry,
} from "../scan-cache";
import { recordScannedToken } from "../scanned-tokens";
import { collectProductUsage } from "./product-usage";
import {
  getSharedBuildCheckCacheEntry,
  projectPublicBuildCheckReport,
  getBuildCheckReportPermalink,
  saveBuildCheckReportPermalink,
  storeSharedBuildCheckReference,
} from "./report-store";
import {
  collectSocialMindshare,
  computeMindshareBuildAlignment,
} from "./x-mindshare";
import {
  computeDualAxisSummary,
  toScannedTokenExtraFromReport,
} from "./war-room-metrics";
import type { ParsedTargetInput } from "./types";

export interface SupplementaryBuildCheckContext {
  extraText?: string;
  contractOrigin?: BuildCheckReport["contractOrigin"];
  websiteOnly?: boolean;
  preferredXUrl?: string;
  preferredHandle?: string;
  preferredAuthorImageUrl?: string;
}

export interface RunBuildCheckOptions extends VeniceBuildCheckOptions {
  enableBrowser?: boolean;
  enableSocial?: boolean;
  forceRefresh?: boolean;
  bypassCache?: boolean;
  requireReuse?: boolean;
  supplementaryContext?: SupplementaryBuildCheckContext;
  onEvent?: (event: BuildCheckStreamEvent) => void;
}

const BUILDCHECK_CACHE_NAMESPACE = "buildcheck-evidence-v7";
const DEFAULT_BUILDCHECK_CACHE_TTL_MS = 30 * 60_000; // 30 minutes
const DEGRADED_VENICE_CACHE_TTL_MS = 2 * 60_000; // 2 minutes if Venice transiently fell back

function getInFlightMap(): Map<string, Promise<BuildCheckReport>> {
  const g = globalThis as unknown as {
    __solshieldPublicBuildChecks?: Map<string, Promise<BuildCheckReport>>;
  };
  return g.__solshieldPublicBuildChecks ??= new Map();
}

function normalizeWebsiteForCacheKey(rawUrl: string): string {
  try {
    return new URL(rawUrl).href;
  } catch {
    return rawUrl.trim();
  }
}

/**
 * Builds canonical BuildCheck cache keys so equivalent inputs (e.g. bare CA vs
 * DexScreener/Pump.fun link) share stored forensic reports without re-scanning.
 */
export function buildBuildCheckCacheKeys(
  target: ParsedTargetInput,
  enableBrowser: boolean
): { primaryKey: string; fallbackKeys: string[] } {
  let baseKey: string;
  if ((target.kind === "token_ca" || target.kind === "evm_contract") && target.mintAddress) {
    baseKey = `mint:${target.mintAddress}`;
  } else if (target.kind === "github_repo" && target.githubOwnerRepo) {
    baseKey = `gh:${target.githubOwnerRepo.toLowerCase()}`;
  } else if (target.kind === "x_post") {
    baseKey = `xpost:${target.xTweetId || (target.normalizedUrl || "").toLowerCase()}`;
  } else if (target.kind === "x_profile") {
    baseKey = `xprof:${(target.xHandle || target.normalizedUrl || "").toLowerCase()}`;
  } else {
    const urlStr = target.normalizedUrl || target.rawInput;
    const explorerMatch = urlStr.match(TOKEN_EXPLORER_URL_RE);
    baseKey = explorerMatch
      ? `mint:${explorerMatch[1]}`
      : `web:${normalizeWebsiteForCacheKey(urlStr)}`;
  }

  const primaryKey = `${baseKey}:b${enableBrowser ? "1" : "0"}`;
  const fallbackKeys = enableBrowser ? [] : [`${baseKey}:b1`];
  return { primaryKey, fallbackKeys };
}

const hostnameOf = (value: string | undefined): string | null => {
  try {
    return value ? new URL(value).hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

function isReusableReport(target: ParsedTargetInput, report: BuildCheckReport): boolean {
  if (report.shareable === false) return false;
  // A result saved by older rules would repeat an answer that a new scan no longer gives.
  if (report.plain?.version !== PLAIN_ANSWER_VERSION) return false;
  if (target.kind === "token_ca" && report.chain?.tokenReport && !report.chain.tokenReport.holderSnapshot) return false;
  if (target.kind === "token_ca" || target.kind === "evm_contract") {
    return Boolean(report.chain?.deep?.metadata?.imageUrl || report.chain?.dexPair?.imageUrl);
  }
  return !(["x_post", "x_profile"].includes(target.kind) &&
    ["x.com", "twitter.com"].includes(report.domain?.hostname ?? ""));
}

async function getReusableBuildCheckReport(
  target: ParsedTargetInput,
  primaryKey: string,
  fallbackKeys: string[]
) {
  const local = await getCachedEntry<BuildCheckReport>(BUILDCHECK_CACHE_NAMESPACE, primaryKey, fallbackKeys);
  if (local && isReusableReport(target, local.value)) {
    // Somebody may have watched the product being tried since this copy was kept.
    const tried = local.value.productTry ? null : await getBuildCheckReportPermalink(local.value.id).catch(() => null);
    return { ...local, value: tried?.productTry ? tried : normalizeSavedBuildVerdict(local.value) };
  }

  const shared = await getSharedBuildCheckCacheEntry([primaryKey, ...fallbackKeys]);
  if (!shared || !isReusableReport(target, shared.value)) return null;
  const remainingMs = Date.parse(shared.expiresAt) - Date.now();
  if (remainingMs >= 1000) {
    await setCachedEntry(BUILDCHECK_CACHE_NAMESPACE, shared.cacheKey, shared.value, remainingMs);
  }
  return shared;
}

export function isPrivateBuildCheck(target: ParsedTargetInput, options: VeniceBuildCheckOptions): boolean {
  if (options.apiKey?.trim() || options.model?.trim()) return true;
  const submitted = target.rawInput.trim();
  // Free-form context belongs to this request, even when it identifies a public target.
  if (!submitted || /[\s"'<>]/u.test(submitted)) return true;
  if (target.mintAddress === submitted) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(submitted) ? submitted : `https://${submitted}`);
    const publicMintQuery = !!target.mintAddress && venueForInput(url.href, target.mintAddress) === "Raydium" &&
      [...url.searchParams.keys()].every(key => key === "mint");
    return Boolean(url.username || url.password || (url.search && !publicMintQuery) || url.hash);
  } catch {
    return true;
  }
}

export class BuildCheckReuseExpiredError extends Error {
  constructor() {
    super("The shared scan is no longer available. Retry to start a fresh scan.");
  }
}

/**
 * Checks whether a BuildCheck target already has a stored scan or an active
 * in-flight investigation, allowing routes to skip rate-limit / concurrency
 * charges on cache reuses.
 */
export async function peekBuildCheckReuseState(
  rawInput: string,
  enableBrowser = true,
  options: VeniceBuildCheckOptions = {}
): Promise<{
  target: ParsedTargetInput;
  primaryKey: string;
  cacheHit: boolean;
  inFlight: boolean;
}> {
  const target = parseBuildCheckInput(rawInput);
  const { primaryKey, fallbackKeys } = buildBuildCheckCacheKeys(target, enableBrowser);
  if (isPrivateBuildCheck(target, options)) {
    return { target, primaryKey, cacheHit: false, inFlight: false };
  }
  const cached = await getReusableBuildCheckReport(target, primaryKey, fallbackKeys);
  const inFlightMap = getInFlightMap();
  const inFlight = [primaryKey, ...fallbackKeys].some((k) => inFlightMap.has(k));
  return {
    target,
    primaryKey,
    cacheHit: Boolean(cached),
    inFlight,
  };
}

function replayCachedReportEvents(
  report: BuildCheckReport,
  emit: (ev: BuildCheckStreamEvent) => void
): void {
  emit({
    type: "step",
    stepId: "parse",
    elapsedMs: 1,
    phase: "parse",
    title: `Target resolved as ${report.target.kind.replace("_", " ").toUpperCase()}`,
    detail:
      report.target.mintAddress ||
      report.target.githubOwnerRepo ||
      report.target.normalizedUrl ||
      report.target.rawInput,
  });

  emit({
    type: "step",
    stepId: "cache-hit",
    elapsedMs: 4,
    phase: "venice",
    title: "Loaded verified scan from shared cache",
    detail: `Reused existing audit stored at ${report.cache?.cachedAt ?? report.createdAt} — skipped duplicate Chromium, RPC & Venice AI calls.`,
  });

  for (const stop of report.browser.stops) {
    if (stop.screenshotBase64) {
      emit({
        type: "frame",
        elapsedMs: 6,
        url: stop.url,
        title: stop.title,
        stepLabel: stop.stepLabel,
        imageBase64: stop.screenshotBase64,
        xhrCount: stop.xhrCount,
      });
    }
  }

  if (report.chain) {
    const deep = report.chain.deep;
    const cabalTag =
      deep && deep.holders.clusters.length > 0
        ? ` · ${deep.holders.clusters.length} linked cluster(s) · Holders ${deep.holders.score}/100`
        : deep
          ? ` · Holders ${deep.holders.score}/100 (${deep.holders.verdict})`
          : "";
    emit({
      type: "collector",
      elapsedMs: 8,
      collector: "chain",
      status:
        report.chain.tokenReport &&
        report.chain.tokenReport.riskScore < 50 &&
        (!deep || deep.holders.score >= 50)
          ? "ok"
          : "warn",
      summary: report.chain.tokenReport
        ? `${report.chain.tokenReport.symbol || "Token"} · Liq $${(
            report.chain.dexPair?.liquidityUsd ?? 0
          ).toLocaleString("en-US")}${cabalTag}`
        : report.chain.error || "On-chain data cached",
    });
  }

  if (report.github) {
    emit({
      type: "collector",
      elapsedMs: 9,
      collector: "github",
      status: report.github.exists ? "ok" : "warn",
      summary: report.github.exists
        ? `${report.github.fullName} · ${report.github.stars}★ · ${report.github.recentCommitCount} commits`
        : report.github.error || "GitHub cached",
    });
  }

  if (report.domain) {
    emit({
      type: "collector",
      elapsedMs: 10,
      collector: "domain",
      status: report.domain.domainEval.riskLevel === "LOW" ? "ok" : "warn",
      summary: `${report.domain.registrableDomain} · ${report.domain.domainEval.status}${
        report.domain.domainAgeDays !== null ? ` · Age ${report.domain.domainAgeDays}d` : ""
      }`,
    });
  }

  if (report.xPost) {
    emit({
      type: "collector",
      elapsedMs: 11,
      collector: "xpost",
      status: report.xPost.textContent ? "ok" : "warn",
      summary: report.xPost.textContent
        ? `@${report.xPost.handle || "x"} · extracted ${report.xPost.textContent.length} chars via ${report.xPost.methodUsed}`
        : report.xPost.note || "X metadata cached",
    });
  }

  emit({
    type: "verdict",
    elapsedMs: report.elapsedMs,
    report,
  });
}

function selectPrimaryGithubRepo(
  candidates: string[],
  hints: Array<string | null | undefined>
): string | null {
  if (candidates.length === 0) return null;
  const thirdPartyCampaignRepos = new Set([
    "veniceai/builtinvenice",
    "vercel/next.js",
    "solana-labs/solana",
  ]);
  const cleanHints = hints
    .filter((h): h is string => Boolean(h))
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const scored = candidates.map((repo, idx) => {
    const lower = repo.toLowerCase();
    const repoName = (lower.split("/")[1] || lower).replace(/[^a-z0-9]/g, "");
    let weight = 0;
    if (!thirdPartyCampaignRepos.has(lower)) weight += 50;
    if (cleanHints && repoName.length >= 4 && cleanHints.includes(repoName)) weight += 40;
    return { repo, score: weight - idx };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.repo || null;
}

/**
 * Orchestrates a complete BuildCheck investigation:
 * 1) Target classification & SSRF gate
 * 2) Initial fast OSINT / RPC / X collectors
 * 3) Live headless Chromium observation & screenshot streaming
 * 4) Secondary discovery collectors (e.g. GitHub repo linked inside website or DexScreener)
 * 5) Zero-Retention Venice AI (Vision + Reasoning) cross-audit
 */
export async function runBuildCheckInvestigation(
  rawInput: string,
  options: RunBuildCheckOptions = {}
): Promise<BuildCheckReport> {
  const enableBrowser = options.enableBrowser !== false;
  const target = parseBuildCheckInput(rawInput);

  if (target.normalizedUrl && target.kind !== "token_ca" && target.kind !== "evm_contract") {
    await assertSafePublicHttpUrl(target.normalizedUrl);
  }

  const { primaryKey, fallbackKeys } = buildBuildCheckCacheKeys(target, enableBrowser);

  const privateReport = isPrivateBuildCheck(target, options);
  const shareWork = !privateReport &&
    !options.bypassCache && !options.supplementaryContext;
  if (shareWork && !options.forceRefresh) {
    const cached = await getReusableBuildCheckReport(target, primaryKey, fallbackKeys);
    if (cached) {
      const reusedReport: BuildCheckReport = {
        ...cached.value,
        cache: {
          hit: true,
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
          cacheKey: cached.cacheKey,
        },
      };
      if (options.onEvent) replayCachedReportEvents(reusedReport, options.onEvent);
      return reusedReport;
    }

    const inFlightMap = getInFlightMap();
    const activeKey = [primaryKey, ...fallbackKeys].find((k) => inFlightMap.has(k));
    const existing = activeKey ? inFlightMap.get(activeKey) : undefined;
    if (existing) {
      recordCoalescedHit();
      const sharedReport = await existing;
      const reusedReport = {
        ...projectPublicBuildCheckReport(sharedReport),
        cache: sharedReport.cache ? { ...sharedReport.cache, hit: true } : undefined,
      };
      if (options.onEvent) replayCachedReportEvents(reusedReport, options.onEvent);
      return reusedReport;
    }
  }

  if (options.requireReuse) throw new BuildCheckReuseExpiredError();

  const inFlightMap = getInFlightMap();
  let subscriber = options.onEvent;
  const broadcast = (ev: BuildCheckStreamEvent) => {
    try { subscriber?.(ev); } catch { subscriber = undefined; }
  };

  const investigationPromise = executeFreshBuildCheckInvestigation(
    rawInput,
    privateReport ? target : { ...target, rawInput: target.mintAddress || target.normalizedUrl || target.hostname || "" },
    primaryKey,
    privateReport,
    options,
    broadcast
  );

  if (shareWork && !inFlightMap.has(primaryKey)) {
    inFlightMap.set(primaryKey, investigationPromise);
  }

  try {
    return await investigationPromise;
  } finally {
    if (inFlightMap.get(primaryKey) === investigationPromise) {
      inFlightMap.delete(primaryKey);
    }
  }
}

async function executeFreshBuildCheckInvestigation(
  rawInput: string,
  target: ParsedTargetInput,
  cacheKey: string,
  privateReport: boolean,
  options: RunBuildCheckOptions,
  emit: (ev: BuildCheckStreamEvent) => void
): Promise<BuildCheckReport> {
  const startMs = Date.now();
  const id = `bc_${crypto.randomBytes(5).toString("hex")}`;
  const elapsed = () => Date.now() - startMs;

  emit({
    type: "step",
    stepId: "parse",
    elapsedMs: elapsed(),
    phase: "parse",
    title: `Target resolved as ${target.kind.replace("_", " ").toUpperCase()}`,
    detail:
      target.mintAddress ||
      target.githubOwnerRepo ||
      target.normalizedUrl ||
      target.rawInput,
  });

  const checkers = new Map<BuildCheckerId, BuildCheckerState>();
  const mark = (id: BuildCheckerId, state: BuildCheckerState) => {
    if (checkers.get(id) === state) return;
    checkers.set(id, state);
    emit({ type: "checker", elapsedMs: elapsed(), checker: id, state });
  };
  const during = <T>(ids: BuildCheckerId[], work: Promise<T>): Promise<T> => {
    ids.forEach((id) => mark(id, "working"));
    return work.finally(() => ids.forEach((id) => mark(id, "done")));
  };

  // Also parse extra entities if user pasted multi-token context around a link or bot mention context
  const supplementaryText = options.supplementaryContext?.extraText || "";
  const combinedSeedText = [target.rawInput, supplementaryText].filter(Boolean).join("\n");
  const inlineEntities = extractEntitiesFromText(combinedSeedText);

  let githubReport: GitHubForensicReport | null = null;
  let chainReport: ChainTokenIntelReport | null = null;
  let domainReport: DomainIntelReport | null = null;
  let xPostReport: XPostIntelReport | null = null;

  // A bot mention can identify a project website without identifying its token.
  // Wallets and third-party tokens found on that page are not a project mint.
  const websiteOnly = target.kind === "website" && options.supplementaryContext?.websiteOnly === true;
  const initialMint = websiteOnly ? undefined :
    target.mintAddress ||
    inlineEntities.evmAddresses[0] ||
    inlineEntities.solanaAddresses[0];
  const initialGh = target.githubOwnerRepo || inlineEntities.githubRepos[0];
  const initialXUrl =
    target.kind === "x_post" || target.kind === "x_profile"
      ? target.normalizedUrl
      : inlineEntities.xUrls[0] || options.supplementaryContext?.preferredXUrl;

  emit({
    type: "step",
    stepId: "precollect",
    elapsedMs: elapsed(),
    phase: "collectors",
    title: "Querying initial Chain, X & Code endpoints",
    detail: "Checking RPC mint authorities, DexScreener liquidity, GitHub commits, or X claims...",
  });

  const [chainRes, ghRes, xRes] = await Promise.all([
    initialMint ? during(["coin", "wallets"], collectChainTokenIntel(initialMint)) : Promise.resolve(null),
    initialGh ? during(["code"], collectGitHubForensics(initialGh)) : Promise.resolve(null),
    initialXUrl
      ? during(["xpost"], collectXPostIntel(initialXUrl, supplementaryText || undefined))
      : Promise.resolve(null),
  ]);

  chainReport = chainRes;
  githubReport = ghRes;
  xPostReport = xRes;
  const listingOf = (chain: ChainTokenIntelReport | null) =>
    chain ? fetchCoinListing(chain.evmSecurity?.chainKey ?? (chain.mintAddress.startsWith("0x") ? "" : "solana"), chain.mintAddress) : Promise.resolve(null);
  let listingWork = listingOf(chainReport);
  if (chainReport) mark("link", "working");

  if (chainReport) {
    const deep = chainReport.deep;
    const cabalTag =
      deep && deep.holders.clusters.length > 0
        ? ` · ${deep.holders.clusters.length} linked cluster(s) · Holders ${deep.holders.score}/100`
        : deep
          ? ` · Holders ${deep.holders.score}/100 (${deep.holders.verdict})`
          : "";
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "chain",
      status:
        chainReport.tokenReport &&
        chainReport.tokenReport.riskScore < 50 &&
        (!deep || deep.holders.score >= 50)
          ? "ok"
          : "warn",
      summary: chainReport.tokenReport
        ? `${chainReport.tokenReport.symbol || "Token"} · Liq $${(
            chainReport.dexPair?.liquidityUsd ?? 0
          ).toLocaleString("en-US")}${cabalTag}`
        : chainReport.error || "On-chain data checked",
    });
  }

  if (githubReport) {
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "github",
      status: githubReport.exists ? "ok" : "warn",
      summary: githubReport.exists
        ? `${githubReport.fullName} · ${githubReport.stars}★ · ${githubReport.recentCommitCount} commits`
        : githubReport.error || "GitHub unreachable",
    });
  }

  if (xPostReport) {
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "xpost",
      status: xPostReport.textContent ? "ok" : "warn",
      summary: xPostReport.textContent
        ? `@${xPostReport.handle || "x"} · extracted ${xPostReport.textContent.length} chars via ${xPostReport.methodUsed}`
        : xPostReport.note || "X metadata restricted",
    });
  }

  // Decide which public URLs the real Chromium browser should visit visually
  const browserUrls: Array<{ url: string; label: string }> = [];
  const otherSites: Array<{ url: string; label: string }> = [];
  let coinPage: CoinPageHint | undefined;
  if (target.kind === "website" && target.normalizedUrl) {
    browserUrls.push({ url: target.normalizedUrl, label: `Site · ${target.hostname}` });
  } else if (target.kind === "github_repo" && target.normalizedUrl) {
    browserUrls.push({
      url: target.normalizedUrl,
      label: `GitHub · ${target.githubOwnerRepo}`,
    });
  } else if (target.kind === "token_ca" || target.kind === "evm_contract") {
    const linkedCandidates = [
      ...(chainReport?.dexPair?.websites ?? []),
      ...(xPostReport?.extractedUrls ?? []),
      ...inlineEntities.websiteUrls,
    ].filter(
      (u) =>
        !isExcludedWebsiteHost(u) &&
        !isSocialXHost(u) &&
        !/t\.me|telegram\.me|discord\.gg/i.test(u)
    );
    const [linkedSite, ...moreSites] = rankProjectSites(linkedCandidates)
      .filter((url) => !/^https?:\/\/(?:www\.)?github\.com\//i.test(url) && isProjectOwnPage(url, target.mintAddress));
    for (const url of moreSites) {
      const host = hostnameOf(url);
      if (!host || host === hostnameOf(linkedSite) || otherSites.length >= 2) continue;
      if (await assertSafePublicHttpUrl(url).then(() => true, () => false)) otherSites.push({ url, label: `Project Site · ${host}` });
    }
    if (linkedSite) {
      try {
        await assertSafePublicHttpUrl(linkedSite);
        browserUrls.push({ url: linkedSite, label: `Project Site · ${new URL(linkedSite).hostname}` });
        const coinAddress = chainReport?.mintAddress ?? target.mintAddress;
        if (coinAddress) coinPage = { address: coinAddress, symbol: chainReport?.tokenReport?.symbol, site: linkedSite, listed: [linkedSite, ...moreSites] };
      } catch {
        // Ignore unsafe URL in third-party DexScreener/metadata
      }
    }
    const seedGh =
      xPostReport?.extractedGithubRepos?.[0] || inlineEntities.githubRepos[0];
    if (seedGh && browserUrls.length < 2) {
      browserUrls.push({
        url: `https://github.com/${seedGh}`,
        label: `GitHub · ${seedGh}`,
      });
    }
    if (browserUrls.length === 0 && target.normalizedUrl) {
      browserUrls.push({ url: target.normalizedUrl, label: "DexScreener Live Market" });
    }
  } else if ((target.kind === "x_post" || target.kind === "x_profile") && target.normalizedUrl) {
    const linkedCandidates = [
      ...(xPostReport?.extractedUrls ?? []),
      ...inlineEntities.websiteUrls,
      ...(chainReport?.dexPair?.websites ?? []),
    ].filter((u) => !isExcludedWebsiteHost(u) && !isSocialXHost(u));
    const linkedFromTweet = linkedCandidates[0];
    if (linkedFromTweet) {
      try {
        await assertSafePublicHttpUrl(linkedFromTweet);
        browserUrls.push({
          url: linkedFromTweet,
          label: `Linked Site · ${new URL(linkedFromTweet).hostname}`,
        });
      } catch {
        // Ignore unsafe URL
      }
    }
    const seedGh =
      xPostReport?.extractedGithubRepos?.[0] || inlineEntities.githubRepos[0];
    if (seedGh && !linkedFromTweet) {
      browserUrls.push({
        url: `https://github.com/${seedGh}`,
        label: `GitHub · ${seedGh}`,
      });
    }
    browserUrls.push({ url: target.normalizedUrl, label: "X / Social Source" });
  }

  emit({
    type: "step",
    stepId: "browser",
    elapsedMs: elapsed(),
    phase: "browser",
    title: "Inspecting the project site",
    detail:
      browserUrls.length > 0
        ? `Opening ${browserUrls[0].url} to observe live DOM, XHR calls & visuals...`
        : "Preparing telemetry inspection...",
  });

  const reportBrowserVisit: NonNullable<Parameters<typeof runLiveBrowserObservation>[0]["onNavigation"]> = receipt => {
    emit({ type: "step", stepId: "browser-navigation", elapsedMs: elapsed(), phase: "browser",
      title: receipt.source === "linked-product" ? "Opening a linked product page"
        : receipt.source === "coin-page" ? "Looking for the coin on the project's own site" : "Opening a public page",
      detail: receipt.target });
  };
  const browserSummary: BrowserRunSummary =
    options.enableBrowser === false
      ? {
          mode: "http-fallback" as const,
          executableLabel: "Browser disabled",
          stops: [],
          discoveredGithubRepos: [],
          discoveredXUrls: [],
          discoveredSolanaAddresses: [],
          discoveredEvmAddresses: [],
          discoveredWebsiteUrls: [],
          totalXhrObserved: 0,
          notes: [],
        }
      : await during(["browser"], runLiveBrowserObservation({
          initialUrls: browserUrls,
          otherSites,
          maxStops: 2,
          followPublicProductLink: !privateReport,
          coin: coinPage,
          onNavigation: reportBrowserVisit,
          onFrame: (stop) => {
            emit({
              type: "frame",
              elapsedMs: elapsed(),
              url: stop.url,
              title: stop.title,
              stepLabel: stop.stepLabel,
              imageBase64: stop.screenshotBase64,
              xhrCount: stop.xhrCount,
            });
          },
          onNote: (note) => {
            emit({
              type: "step",
              stepId: "browser-note",
              elapsedMs: elapsed(),
              phase: "browser",
              title: "Browser navigation note",
              detail: note,
            });
          },
        }));

  // Check npm registry when CLI commands (e.g. `npx archivums init`) are present and resolve GitHub/site links
  const detectedNpmPackages = Array.from(
    new Set([
      ...extractNpmPackagesFromText(combinedSeedText),
      ...(xPostReport?.extractedNpmPackages ?? []),
      ...browserSummary.stops.flatMap((s) => extractNpmPackagesFromText(s.textExcerpt || "")),
    ])
  ).slice(0, 3);
  const npmDiscovery =
    detectedNpmPackages.length > 0
      ? await discoverGithubRepoFromNpmPackages(detectedNpmPackages)
      : { githubRepos: [], websiteUrls: [], matchedPackages: [] };

  // If browser only observed X (no public non-X landing page visited yet) and DOM/npm surfaced a project website or GitHub repo, visit it once
  if (
    options.enableBrowser !== false &&
    !browserSummary.stops.some((s) => !isSocialXHost(s.url))
  ) {
    const followUpSites = [
      ...browserSummary.discoveredWebsiteUrls,
      ...(xPostReport?.extractedUrls ?? []),
      ...inlineEntities.websiteUrls,
      ...npmDiscovery.websiteUrls,
    ].filter((u) => !isExcludedWebsiteHost(u) && !isSocialXHost(u));

    const followUpSite = followUpSites[0];
    const followUpGh =
      browserSummary.discoveredGithubRepos[0] ||
      xPostReport?.extractedGithubRepos?.[0] ||
      npmDiscovery.githubRepos[0];

    const followUpTargets: Array<{ url: string; label: string }> = [];
    if (followUpSite) {
      try {
        await assertSafePublicHttpUrl(followUpSite);
        followUpTargets.push({
          url: followUpSite,
          label: `Linked Site · ${new URL(followUpSite).hostname}`,
        });
      } catch {
        // Ignore unsafe URL
      }
    }
    if (followUpGh && followUpTargets.length < 2) {
      followUpTargets.push({
        url: `https://github.com/${followUpGh}`,
        label: `GitHub · ${followUpGh}`,
      });
    }

    if (followUpTargets.length > 0) {
      const followUp = await runLiveBrowserObservation({
        initialUrls: followUpTargets.slice(0, 2),
        maxStops: followUpTargets.length > 1 ? 2 : 1,
        followPublicProductLink: !privateReport && !browserSummary.navigationLog?.some(receipt => receipt.source === "linked-product"),
        onNavigation: reportBrowserVisit,
        onFrame: (stop) => {
          emit({
            type: "frame",
            elapsedMs: elapsed(),
            url: stop.url,
            title: stop.title,
            stepLabel: stop.stepLabel,
            imageBase64: stop.screenshotBase64,
            xhrCount: stop.xhrCount,
          });
        },
      });
      browserSummary.navigationLog = [...(browserSummary.navigationLog ?? []), ...(followUp.navigationLog ?? [])].slice(0, 8);
      if (followUp.stops.length > 0) {
        browserSummary.stops = [...followUp.stops, ...browserSummary.stops];
        browserSummary.discoveredGithubRepos = Array.from(
          new Set([...browserSummary.discoveredGithubRepos, ...followUp.discoveredGithubRepos])
        );
        browserSummary.discoveredXUrls = Array.from(
          new Set([...browserSummary.discoveredXUrls, ...followUp.discoveredXUrls])
        );
        browserSummary.discoveredSolanaAddresses = Array.from(
          new Set([...browserSummary.discoveredSolanaAddresses, ...followUp.discoveredSolanaAddresses])
        );
        browserSummary.discoveredEvmAddresses = Array.from(
          new Set([
            ...(browserSummary.discoveredEvmAddresses ?? []),
            ...(followUp.discoveredEvmAddresses ?? []),
          ])
        );
        browserSummary.discoveredWebsiteUrls = Array.from(
          new Set([...followUp.discoveredWebsiteUrls, ...browserSummary.discoveredWebsiteUrls])
        );
        browserSummary.totalXhrObserved += followUp.totalXhrObserved;
        browserSummary.notes = [...browserSummary.notes, ...followUp.notes];
      }
    }
  }

  // Extract any GitHub repositories listed in DEX pair metadata or socials
  const dexGhCandidates: string[] = [];
  if (chainReport?.dexPair) {
    const urlsToCheck = [
      ...(chainReport.dexPair.websites || []),
      ...(chainReport.dexPair.socials?.map((s) => s.url) || []),
    ];
    for (const u of urlsToCheck) {
      const match = u.match(/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i);
      if (match) {
        dexGhCandidates.push(`${match[1]}/${match[2].replace(/\.git$/i, "")}`);
      }
    }
  }

  // Follow newly discovered GitHub repo, X post, Mint CA, or Domain from live browser run, npm, & DEX links!
  const allGhCandidates = Array.from(
    new Set([
      ...browserSummary.discoveredGithubRepos,
      ...(xPostReport?.extractedGithubRepos ?? []),
      ...inlineEntities.githubRepos,
      ...npmDiscovery.githubRepos,
      ...dexGhCandidates,
    ])
  );
  const discoveredGh = !githubReport
    ? selectPrimaryGithubRepo(allGhCandidates, [
        target.hostname,
        target.rawInput,
        options.supplementaryContext?.preferredHandle,
        chainReport?.tokenReport?.name,
        chainReport?.tokenReport?.symbol,
        chainReport?.dexPair?.websites?.[0],
      ])
    : null;

  const discoveredMint =
    !websiteOnly && !chainReport
      ? browserSummary.discoveredSolanaAddresses[0] ||
        browserSummary.discoveredEvmAddresses?.[0] ||
        xPostReport?.extractedSolanaAddresses[0] ||
        xPostReport?.extractedEvmAddresses?.[0] ||
        inlineEntities.solanaAddresses[0] ||
        inlineEntities.evmAddresses[0]
      : null;

  const coinAddress = chainReport?.mintAddress ?? target.mintAddress;
  const projectStops = browserSummary.stops.filter(
    (s) => !isExcludedWebsiteHost(s.url) && (target.kind === "website" || isProjectOwnPage(s.url, coinAddress))
  );
  // A page the project lists and that opened says more than one that was blocked, broken or for sale.
  const listedHosts = new Set([...browserUrls, ...otherSites].map((site) => hostnameOf(site.url)));
  // A domain that is for sale is the finding, so no other page may hide it.
  const nonXBrowserStop = projectStops.find((s) => isParkedStop(s) && listedHosts.has(hostnameOf(s.url))) ??
    projectStops.find((s) => listedHosts.has(hostnameOf(s.url)) && (s.statusCode ?? 200) < 400 &&
    !isAccessLimitedBrowserStop(s) && !isParkedStop(s)) ?? projectStops[0];
  const websiteCandidates = [
    nonXBrowserStop?.url,
    ...(chainReport?.dexPair?.websites ?? []),
    ...(xPostReport?.extractedUrls ?? []),
    ...inlineEntities.websiteUrls,
    ...browserSummary.discoveredWebsiteUrls,
    ...npmDiscovery.websiteUrls,
  ]
    .filter((u): u is string => Boolean(u))
    .filter((u) => !isExcludedWebsiteHost(u) && !isSocialXHost(u) && isProjectOwnPage(u, coinAddress));

  const primaryDomainHost =
    target.kind === "website" ? target.hostname : websiteCandidates[0] || null;

  emit({
    type: "step",
    stepId: "enrich",
    elapsedMs: elapsed(),
    phase: "collectors",
    title: "Cross-referencing discovered links & RDAP domain age",
    detail: "Running secondary forensic lookups on newly surfaced code, token & domain links...",
  });

  // No page led to code. The project's own X account may name its GitHub, and the GitHub account must name it back.
  const projectHandles = !githubReport && !discoveredGh && chainReport
    ? Array.from(new Set([
        ...(chainReport.dexPair?.socials ?? []).map((social) => social.url),
        chainReport.deep?.metadata.twitterUrl ?? "",
      ].map((url) => parseXUrl(url)?.handle?.toLowerCase()).filter((handle): handle is string => Boolean(handle)))).slice(0, 2)
    : [];

  const [secGh, secChain, domRes] = await Promise.all([
    discoveredGh ? during(["code"], collectGitHubForensics(discoveredGh))
      : projectHandles.length ? during(["code"], discoverGithubFromXHandle(projectHandles)) : Promise.resolve(null),
    discoveredMint ? during(["coin", "wallets"], collectChainTokenIntel(discoveredMint)) : Promise.resolve(null),
    primaryDomainHost
      ? during(["site"], collectDomainIntel(
          primaryDomainHost,
          target.kind === "website" ? browserSummary.stops[0]?.title || null : nonXBrowserStop?.title || null,
          []
        ))
      : Promise.resolve(null),
  ]);

  if (!githubReport && secGh) {
    githubReport = secGh;
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "github",
      status: secGh.exists ? "ok" : "warn",
      summary: secGh.exists
        ? `Discovered ${secGh.fullName} · ${secGh.stars}★ · ${secGh.recentCommitCount} commits`
        : secGh.error || "Discovered GitHub unreachable",
    });
  }

  if (!chainReport && secChain) {
    chainReport = secChain;
    listingWork = listingOf(chainReport);
    mark("link", "working");
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "chain",
      status: secChain.tokenReport ? "ok" : "warn",
      summary: secChain.tokenReport
        ? `Discovered CA ${secChain.mintAddress.slice(0, 8)}... (${secChain.tokenReport.symbol || "SPL"})`
        : `Checked address ${secChain.mintAddress.slice(0, 8)}...`,
    });
  }

  if (domRes) {
    domainReport = domRes;
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "domain",
      status: domRes.domainEval.riskLevel === "LOW" ? "ok" : "warn",
      summary: `${domRes.registrableDomain} · ${domRes.domainEval.status}${
        domRes.domainAgeDays !== null ? ` · Age ${domRes.domainAgeDays}d` : ""
      }`,
    });
  }

  // Enrich X post with browser excerpt if syndication/oEmbed couldn't read
  if (xPostReport && !xPostReport.textContent && browserSummary.stops.length > 0) {
    const xStop = browserSummary.stops.find((s) => isSocialXHost(s.url));
    if (xStop) {
      xPostReport = await collectXPostIntel(xPostReport.url, xStop.textExcerpt);
    }
  }

  // Reconcile verified project website, official X handle, and avatar onto chain telemetry
  // so alert bots or quote-tweeted third-party commenters never override the project's own brand.
  if (chainReport) {
    const verifiedProjectSite =
      (domainReport?.registrableDomain ? `https://${domainReport.registrableDomain}` : null) ||
      (xPostReport?.extractedUrls || []).find(
        (u) => !isExcludedWebsiteHost(u) && !/t\.me|telegram\.me|discord\.gg/i.test(u)
      ) ||
      null;

    // Extract official X handles linked directly from non-X website/GitHub pages (e.g. tryarchivum.com -> @Use_Archivum)
    const officialSiteHandles = Array.from(
      new Set(
        browserSummary.stops
          .filter((s) => !isSocialXHost(s.url))
          .flatMap((s) => s.outboundX || [])
          .map((u) => parseXUrl(u)?.handle?.trim())
          .filter((h): h is string => Boolean(h))
      )
    );
    const prefHandle = options.supplementaryContext?.preferredHandle?.trim() || null;
    const officialHandle =
      (prefHandle &&
      (officialSiteHandles.length === 0 ||
        officialSiteHandles.some((h) => h.toLowerCase() === prefHandle.toLowerCase()))
        ? prefHandle
        : null) ||
      officialSiteHandles[0] ||
      prefHandle ||
      null;

    const xPostLooksLikeThirdPartyReply = Boolean(
      xPostReport?.textContent?.trim().startsWith("@") &&
        target.kind === "x_post" &&
        !officialHandle
    );
    const xPostMatchesOfficial = Boolean(
      xPostReport?.handle &&
        (officialHandle
          ? xPostReport.handle.toLowerCase() === officialHandle.toLowerCase()
          : !xPostLooksLikeThirdPartyReply &&
            (target.kind === "x_post" ||
              target.kind === "x_profile" ||
              xPostReport.extractedEvmAddresses?.some(
                (a) => a.toLowerCase() === chainReport!.mintAddress.toLowerCase()
              ) ||
              xPostReport.extractedSolanaAddresses?.includes(chainReport!.mintAddress)))
    );

    const resolvedOfficialHandle = officialHandle || (xPostMatchesOfficial ? xPostReport?.handle : null) || null;
    const verifiedTwitterUrl = resolvedOfficialHandle ? `https://x.com/${resolvedOfficialHandle}` : null;

    let verifiedAvatar: string | null = null;
    if (xPostMatchesOfficial && xPostReport?.authorImageUrl) {
      verifiedAvatar = xPostReport.authorImageUrl;
    } else if (
      options.supplementaryContext?.preferredAuthorImageUrl &&
      prefHandle &&
      resolvedOfficialHandle?.toLowerCase() === prefHandle.toLowerCase()
    ) {
      verifiedAvatar = options.supplementaryContext.preferredAuthorImageUrl;
    } else if (resolvedOfficialHandle && (!xPostMatchesOfficial || !xPostReport?.authorImageUrl)) {
      const officialProfile = await collectXPostIntel(`https://x.com/${resolvedOfficialHandle}`).catch(
        () => null
      );
      if (officialProfile?.authorImageUrl) {
        verifiedAvatar = officialProfile.authorImageUrl;
      }
    }

    if (chainReport.dexPair) {
      const hasOnlyTelegramSite =
        chainReport.dexPair.websites.length > 0 &&
        chainReport.dexPair.websites.every((w) => /t\.me|telegram\.me/i.test(w));
      if (verifiedProjectSite && (chainReport.dexPair.websites.length === 0 || hasOnlyTelegramSite)) {
        chainReport.dexPair.websites = [verifiedProjectSite];
      }
      if (verifiedTwitterUrl) {
        chainReport.dexPair.socials = [
          { type: "twitter", url: verifiedTwitterUrl },
          ...chainReport.dexPair.socials.filter((s) => s.type !== "twitter"),
        ];
      }
      if (
        verifiedAvatar &&
        (!chainReport.dexPair.imageUrl ||
          !chainReport.dexPair.pairAddress ||
          chainReport.dexPair.pairUrl?.includes("geckoterminal.com"))
      ) {
        chainReport.dexPair.imageUrl = verifiedAvatar;
      }
    }

    if (chainReport.deep?.metadata) {
      const metaSites = chainReport.deep.metadata.websites || [];
      const hasOnlyTelegramMeta =
        metaSites.length > 0 && metaSites.every((w) => /t\.me|telegram\.me/i.test(w));
      if (verifiedProjectSite && (metaSites.length === 0 || hasOnlyTelegramMeta)) {
        chainReport.deep.metadata.websites = [verifiedProjectSite];
      }
      if (verifiedTwitterUrl) {
        chainReport.deep.metadata.twitterUrl = verifiedTwitterUrl;
      }
      if (
        verifiedAvatar &&
        (!chainReport.deep.metadata.imageUrl ||
          !chainReport.dexPair?.pairAddress ||
          chainReport.dexPair?.pairUrl?.includes("geckoterminal.com"))
      ) {
        chainReport.deep.metadata.imageUrl = verifiedAvatar;
      }
    }
  }

  if (chainReport) {
    const listing = await listingWork;
    if (listing) chainReport.listing = listing;
    mark("link", "done");
  }
  // What this target did not need, such as wallets for a website without a coin.
  for (const id of ["browser", "code", "link", "site", "coin", "wallets"] as const) if (!checkers.has(id)) mark(id, "skipped");

  let socialReport: SocialMindshareReport | null = null;
  if (options.enableSocial) {
    emit({
      type: "step",
      stepId: "social",
      elapsedMs: elapsed(),
      phase: "collectors",
      title: "Scanning X Mindshare & KOL discourse",
      detail: "Measuring real X threads, follower tiers, sentiment & hype alignment",
    });

    socialReport = await collectSocialMindshare({
      target,
      chain: chainReport,
      github: githubReport,
      domain: domainReport,
      xPost: xPostReport,
      browserXUrls: browserSummary.discoveredXUrls,
      veniceApiKey: options.apiKey,
      veniceModel: options.model,
    });

    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "social",
      status:
        socialReport.totalPostsSampled > 0 || socialReport.officialProfile
          ? socialReport.sentimentBreakdown.shillNoisePct >= 50 ||
            socialReport.quadrant === "NARRATIVE_OVERHEAT"
            ? "warn"
            : "ok"
          : socialReport.source === "unavailable"
            ? "warn"
            : "ok",
      summary:
        socialReport.totalPostsSampled > 0
          ? `Mindshare ${socialReport.mindshareScore}/100 · ${socialReport.kolCount} KOLs · ${socialReport.totalPostsSampled} posts`
          : socialReport.officialProfile
            ? `@${socialReport.officialProfile.username} (${socialReport.officialProfile.followersCount.toLocaleString("en-US")} followers) · 0 recent mentions`
            : "Pre-discovery / 0 X mentions",
    });
  } else {
    emit({
      type: "collector",
      elapsedMs: elapsed(),
      collector: "social",
      status: "idle",
      summary: "On-demand · Click to scan X Mindshare",
    });
  }

  emit({
    type: "step",
    stepId: "venice",
    elapsedMs: elapsed(),
    phase: "venice",
    title: "Scoring collected evidence",
    detail:
      options.apiKey?.trim() || process.env.VENICE_API_KEY?.trim()
        ? "The proof engine scores the evidence. Venice AI selects receipts for the report summary."
        : "The proof engine scores and summarizes the collected evidence.",
  });

  const synthesis = synthesizeWithVeniceBuildCheck(
    {
      id,
      createdAt: new Date().toISOString(),
      elapsedMs: elapsed(),
      target,
      browser: browserSummary,
      github: githubReport,
      chain: chainReport,
      domain: domainReport,
      xPost: xPostReport,
    },
    {
      apiKey: options.apiKey,
      model: options.model,
      enableVision: options.enableBrowser !== false,
    }
  );

  const [finalReport, stakingUsage, escrowUsage, usage] = await Promise.all([
    synthesis, collectStakingUsage(chainReport, browserSummary), collectRobinhoodEscrow(target),
    collectProductUsage(githubReport, browserSummary, { timeoutMs: Math.min(7_000, 48_000 - elapsed()) }).catch(() => undefined),
  ]);
  if (usage) finalReport.usage = usage;
  const mint = chainReport?.mintAddress;
  if (mint) {
    const same = (address?: string) => mint.startsWith("0x") ? mint.toLowerCase() === address?.toLowerCase() : mint === address;
    const supplied = options.supplementaryContext?.contractOrigin;
    if (supplied && same(supplied.address)) {
      finalReport.contractOrigin = supplied;
    } else if (same(initialMint)) {
      finalReport.contractOrigin = { address: mint, location: "scan input", venue: venueForInput(rawInput, mint) };
    } else if (browserSummary.stops.some(stop =>
      [...stop.outboundSolanaAddresses, ...(stop.outboundEvmAddresses ?? [])].some(same))) {
      finalReport.contractOrigin = { address: mint, location: "captured page" };
    } else if (xPostReport && [...xPostReport.extractedSolanaAddresses, ...(xPostReport.extractedEvmAddresses ?? [])].some(same)) {
      finalReport.contractOrigin = { address: mint, location: "project post", postId: xPostReport.tweetId ?? undefined };
    }
  }
  if (stakingUsage) finalReport.stakingUsage = stakingUsage;
  const [rewardClaim] = await Promise.all([
    collectStakingRewardClaim(finalReport, Math.min(6_000, 49_000 - elapsed())),
    attachPrivacyReceipt(finalReport),
  ]);
  if (rewardClaim) finalReport.claimsVsProof = [rewardClaim, ...finalReport.claimsVsProof.filter(row => row.id !== rewardClaim.id)];
  if (stakingUsage) finalReport.claimsVsProof = withStakingDepositClaim(finalReport).claimsVsProof;

  if (socialReport) {
    const dualAxis = computeDualAxisSummary(finalReport);
    const refinedAlignment = computeMindshareBuildAlignment({
      mindshareScore: socialReport.mindshareScore,
      organicSignalPct: socialReport.organicSignalPct,
      skepticalPct: socialReport.sentimentBreakdown.skepticalPct,
      shillNoisePct: socialReport.sentimentBreakdown.shillNoisePct,
      promoAttentionPct: socialReport.promoAttentionPct,
      totalPostsSampled: socialReport.totalPostsSampled,
      buildIntegrityScore: dualAxis.buildIntegrity.score,
    });
    finalReport.social = {
      ...socialReport,
      quadrant: refinedAlignment.quadrant,
      quadrantLabel: refinedAlignment.quadrantLabel,
      quadrantSummary: refinedAlignment.quadrantSummary,
    };
  } else {
    finalReport.social = null;
  }

  finalReport.robinhood = chainReport?.robinhood || null;
  attachEscrowClaims(finalReport, escrowUsage);

  await attachClaimInvestigations(finalReport, {
    enableScanner: options.enableBrowser !== false && !privateReport,
    timeoutMs: Math.min(9_000, 49_000 - elapsed()),
  });
  finalReport.plain = buildPlainAnswer(finalReport);
  finalReport.elapsedMs = elapsed();

  if (privateReport) finalReport.shareable = false;

  if (!privateReport && finalReport.chain?.tokenReport) {
    await recordScannedToken(
      finalReport.chain.tokenReport,
      "buildcheck",
      toScannedTokenExtraFromReport(finalReport)
    );
  }

  const permalink = privateReport
    ? undefined
    : await saveBuildCheckReportPermalink(finalReport).catch(() => undefined);

  if (!privateReport && !options.bypassCache && !options.supplementaryContext) {
    const rawTtl = Number(process.env.BUILDCHECK_CACHE_TTL_MS || DEFAULT_BUILDCHECK_CACHE_TTL_MS);
    const baseTtl = Number.isFinite(rawTtl) && rawTtl >= 1000 ? rawTtl : DEFAULT_BUILDCHECK_CACHE_TTL_MS;
    const hadVeniceKey = Boolean(options.apiKey?.trim() || process.env.VENICE_API_KEY?.trim());
    const ttlMs =
      hadVeniceKey && finalReport.inferenceMode === "deterministic-fallback"
        ? Math.min(baseTtl, DEGRADED_VENICE_CACHE_TTL_MS)
        : baseTtl;

    const stored = await setCachedEntry(BUILDCHECK_CACHE_NAMESPACE, cacheKey, projectPublicBuildCheckReport(finalReport), ttlMs);
    if (permalink?.storedInRedis && isReusableReport(target, finalReport)) {
      await storeSharedBuildCheckReference(cacheKey, { reportId: permalink.id, ...stored });
    }
    finalReport.cache = {
      hit: false,
      cachedAt: stored.cachedAt,
      expiresAt: stored.expiresAt,
      cacheKey,
    };
  }

  emit({
    type: "verdict",
    elapsedMs: finalReport.elapsedMs,
    report: finalReport,
  });

  return finalReport;
}
