import type {
  BrowserRunSummary,
  BrowserStopCapture,
  BuildCheckEvidenceSummary,
  BuildCheckComponentScores,
  BuildCheckReport,
  ChainTokenIntelReport,
  ClaimVsProofRow,
  StakingUsage,
} from "./types";
import { mainnetSignature } from "../rings-receipt-input";

export function stakingUsageLabel(usage: StakingUsage): string {
  if (usage.status === "observed" && usage.receipt) return "Mainnet staking deposit verified.";
  if (usage.status === "unavailable") return "Staking check unavailable.";
  return usage.tradingObserved ? "DEX trading observed. Staking unverified." : "Staking unverified.";
}

export function stakingDepositClaim(report: BuildCheckReport): ClaimVsProofRow | undefined {
  const usage = report.stakingUsage;
  const mint = report.chain?.mintAddress ?? report.target?.mintAddress;
  if (!usage || !mint || mint !== usage.mint) return;
  const id = `staking:solana-mainnet:${mint}:${usage.programId ?? "unmatched"}:deposit`;
  const claim = "Solana mainnet staking deposit";
  const receipt = usage.receipt;
  if (usage.status !== "observed" || !receipt || receipt.action !== "stake" || !Number.isSafeInteger(receipt.slot) ||
      receipt.slot <= 0 || typeof receipt.signature !== "string" || mainnetSignature(receipt.signature) !== receipt.signature) {
    const evidence = usage.status === "observed" ? "The saved deposit receipt is incomplete." : usage.detail;
    return { id, claim, status: "UNVERIFIED", evidence, source: { label: "Staking check", chain: "Solana mainnet" } };
  }
  return {
    id, claim, status: "VERIFIED",
    evidence: report.claimsVsProof?.some(row => row.id === `staking:solana-mainnet:${mint}:farm-reward`)
      ? `One staking deposit verified at slot ${receipt.slot}.`
      : `One staking deposit verified at slot ${receipt.slot}. Withdrawals and rewards remain unverified.`,
    source: { label: "Finalized Solana receipt", chain: "Solana mainnet", url: "https://solscan.io/tx/" + receipt.signature },
  };
}

export function withStakingDepositClaim(report: BuildCheckReport): BuildCheckReport {
  const claim = stakingDepositClaim(report);
  if (!claim) return report;
  const others = (report.claimsVsProof ?? []).filter(row => row.id !== claim.id);
  return { ...report, claimsVsProof: [claim, ...others] };
}

export function stakingClaimForDeepCheck(report: BuildCheckReport): ClaimVsProofRow | undefined {
  const claim = stakingDepositClaim(report) ?? report.claimsVsProof?.find(
    (row) => row.claim === "Solana mainnet staking deposit" && row.source?.chain === "Solana mainnet"
  );
  return claim?.status === "UNVERIFIED" || claim?.status === "VERIFIED" ? claim : undefined;
}

function getHostname(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function isAccessLimitedBrowserStop(stop: BrowserStopCapture): boolean {
  const title = stop.title.trim();
  const intro = stop.textExcerpt.trim().slice(0, 350);
  return (
    /^(?:just a moment|attention required|security verification|access denied|verify you are human|captcha|request blocked)(?:\b|[.!…])/i.test(title) ||
    (/^(?:sign in|log in|login|authentication required)(?:$|\s+[|–—-])/i.test(title) &&
      /\b(?:password|sign in to continue|log in to continue|enter your email)\b/i.test(intro)) ||
    /^(?:verifying (?:your browser|you are human)|verify (?:that )?you are human|checking your browser|performing security verification|enable javascript and cookies to continue)/i.test(intro)
  );
}

export function selectProjectBrowserStop(
  browser: BrowserRunSummary,
  hostname: string | undefined
): BrowserStopCapture | undefined {
  if (!hostname) return browser.stops[0];
  const wanted = hostname.toLowerCase().replace(/^www\./, "");
  const matches = browser.stops.filter((stop) => getHostname(stop.url) === wanted);
  return matches.find((stop) => !isAccessLimitedBrowserStop(stop)) ?? matches[0];
}

function successfulProjectApiUrls(
  stop: BrowserStopCapture,
  projectDomain: string
): string[] {
  if (isAccessLimitedBrowserStop(stop) || stop.hasPlaceholderCopy || (stop.statusCode ?? 200) >= 400) return [];
  const projectHost = projectDomain.toLowerCase().replace(/^www\./, "");
  return (stop.apiPayloads ?? [])
      .filter((payload) => {
        const host = getHostname(payload.url);
        return (
          payload.status >= 200 &&
          payload.status < 300 &&
          Boolean(payload.jsonExcerpt.trim()) &&
          Boolean(host && (host === projectHost || host.endsWith("." + projectHost)))
        );
      })
      .map((payload) => payload.url);
}

export function countProjectRuntimeResponses(browser: BrowserRunSummary, hostname: string, projectDomain: string): number {
  if (browser.mode === "http-fallback") return 0;
  const wanted = hostname.toLowerCase().replace(/^www\./, "");
  return new Set(browser.stops
    .filter(stop => getHostname(stop.url) === wanted)
    .flatMap(stop => successfulProjectApiUrls(stop, projectDomain))).size;
}

export function isEvmChainEvidence(chain: ChainTokenIntelReport): boolean {
  return chain.chainFamily === "evm" || chain.mintAddress.startsWith("0x");
}

export function hasObservedChainDeployment(chain: ChainTokenIntelReport): boolean {
  if (!isEvmChainEvidence(chain)) return Boolean(chain.tokenReport);
  return Boolean(chain.evmSecurity?.isDeployed && chain.evmSecurity.bytecodeBytes > 0);
}

type BuildEvidence = Pick<BuildCheckReport, "target" | "browser" | "domain" | "github" | "projectLink">;

export function hasVerifiedBuildEvidence(
  report: BuildEvidence,
  scores: BuildCheckComponentScores,
  savedRuntimeReceipt = false,
): boolean {
  const github = report.github;
  const codeScore = scores.codeProof ?? 0;
  const link = report.projectLink;
  if (github?.exists && link?.repository !== "unconfirmed" && codeScore >= 68 && github.hasPackageManifest && !github.isFork && github.recentCommitCount > 0) {
    return true;
  }

  const hostname = report.domain?.hostname;
  if (!hostname || link?.website === "unconfirmed" || !report.browser || report.browser.mode === "http-fallback" ||
    (scores.domainProof ?? 0) < 60 || (scores.chainProof ?? 0) < 68 ||
    (scores.codeProof != null && codeScore < 40)) return false;

  const stop = selectProjectBrowserStop(report.browser, hostname);
  if (!stop || stop.hasPlaceholderCopy || (stop.statusCode ?? 200) >= 400 || isAccessLimitedBrowserStop(stop)) return false;
  return savedRuntimeReceipt || countProjectRuntimeResponses(report.browser, hostname, hostname) > 0;
}

export function normalizeSavedBuildVerdict(report: BuildCheckReport): BuildCheckReport {
  report = withStakingDepositClaim(report);
  if (report.verdict !== "VERIFIED_BUILD" || !report.componentScores) return report;
  // Reports saved before the token link check could verify a token through someone else's repository.
  const linkUnchecked = report.projectLink === undefined && Boolean(report.chain && hasObservedChainDeployment(report.chain)) &&
    !report.chain?.tokenReport?.verifiedAsset;
  if (report.evidenceVersion === 3 && !linkUnchecked) return report;
  // Published copies remove raw API payloads but preserve the runtime receipt.
  const savedRuntimeReceipt = report.claimsVsProof?.some(row => row.status === "VERIFIED" &&
    row.claim === "Observed project API responses" && row.source?.label === "Chromium capture") ?? false;
  if (!linkUnchecked && hasVerifiedBuildEvidence(report, report.componentScores, savedRuntimeReceipt)) return report;
  const authenticityScore = Math.min(report.authenticityScore, 69);
  const headline = report.chain?.tokenReport?.verifiedAsset
    ? "Canonical asset identity confirmed. Project build evidence remains unverified."
    : linkUnchecked
      ? "This saved scan did not check whether the project names this token."
      : "Project build evidence remains unverified.";
  return {
    ...report,
    evidenceVersion: 3,
    authenticityScore,
    componentScores: { ...report.componentScores, claimAlignment: authenticityScore },
    verdict: "UNPROVEN_HYPE",
    headline,
    executiveSummary: headline + " Reload the evidence sources with a fresh scan for an updated assessment.",
  };
}

/** Below this, one ordinary sale can move the price sharply. */
export const THIN_LIQUIDITY_USD = 2_500;

/** A wallet that launched this many tokens is running a launch operation, not one project. */
export const SERIAL_LAUNCH_COUNT = 20;

function observedLiquidityUsd(chain: ChainTokenIntelReport): number | null {
  const values = [chain.deep?.market?.liquidityUsd, chain.dexPair?.liquidityUsd]
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  return values.length ? Math.max(...values) : null;
}

export function summarizeBuildCheckEvidence(
  report: Pick<BuildCheckReport, "browser" | "domain" | "github" | "chain" | "target" | "evidenceCoverage" | "projectLink">
): BuildCheckEvidenceSummary {
  if (report.evidenceCoverage) return report.evidenceCoverage;

  const stop = selectProjectBrowserStop(report.browser, report.domain?.hostname ?? report.target.hostname);
  const browserLabel = !stop
    ? "Unavailable"
    : isAccessLimitedBrowserStop(stop)
      ? "Blocked"
      : report.browser.mode === "http-fallback"
        ? "HTML only"
        : "Chromium";

  const chain = report.chain;
  const hasChain = Boolean(chain && hasObservedChainDeployment(chain));
  const available = [
    ["Public code", Boolean(report.github?.exists) && report.projectLink?.repository !== "unconfirmed"],
    ["On-chain data", hasChain],
    ["Browser runtime", browserLabel === "Chromium"],
    ["Holder analysis", Boolean(chain?.deep?.holders)],
  ] as const;
  const missing = available.filter(([, observed]) => !observed).map(([label]) => label);

  const evm = chain?.evmSecurity;
  const token = chain?.tokenReport;
  let tokenRiskLabel: BuildCheckEvidenceSummary["tokenRiskLabel"] = "Unverified";
  if (evm && hasChain) {
    if (evm.verdict === "CRITICAL" || evm.honeypotStatus === "HONEYPOT") {
      tokenRiskLabel = "Critical";
    } else if (evm.verdict === "CAUTION" || evm.honeypotStatus === "HIGH_TAX") {
      tokenRiskLabel = "Caution";
    } else if (evm.honeypotStatus === "SELLABLE") {
      tokenRiskLabel = "Low detected risk";
    }
  } else if (token && hasChain) {
    tokenRiskLabel = token.classification === "SAFE"
      ? "Low detected risk"
      : token.classification === "CAUTION" ? "Caution" : "Critical";
  } else if (!chain && report.target.kind === "github_repo") {
    tokenRiskLabel = "N/A";
  }

  // Revoked authorities are the default on most launchpads, so they cannot offset a market nobody can exit.
  let tokenRiskReason: BuildCheckEvidenceSummary["tokenRiskReason"];
  if (tokenRiskLabel === "Low detected risk" && chain && !token?.verifiedAsset) {
    const liquidity = observedLiquidityUsd(chain);
    if (liquidity === null) tokenRiskReason = chain.deep ? "No live market found" : undefined;
    else if (liquidity < THIN_LIQUIDITY_USD) tokenRiskReason = "Very thin liquidity";
    if (!tokenRiskReason && (chain.deep?.devHistory?.coinsLaunchedCount ?? 0) >= SERIAL_LAUNCH_COUNT) tokenRiskReason = "Serial token launcher";
    if (tokenRiskReason) tokenRiskLabel = "Caution";
  }

  return {
    observed: available.length - missing.length, browserLabel, missing, tokenRiskLabel,
    ...(tokenRiskReason ? { tokenRiskReason } : {}),
  };
}
