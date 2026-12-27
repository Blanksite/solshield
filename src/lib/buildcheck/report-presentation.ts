import type { BuildCheckEvidenceSummary, BuildCheckReport, ClaimVsProofRow, StakingUsage } from "./types";
import { stakingDepositClaim, summarizeBuildCheckEvidence } from "./evidence";
import { holderMetric, type HolderSnapshot } from "../holder-concentration";

export function stakingDepositAmount(receipt: Pick<NonNullable<StakingUsage["receipt"]>, "amountRaw" | "decimals"> | undefined, locale = "en-US", units: { tokens: string; base: string } = { tokens: "tokens", base: "base units" }): string | undefined {
  const raw = receipt?.amountRaw;
  if (!raw || !/^\d{1,20}$/.test(raw)) return;
  const decimals = receipt?.decimals;
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return BigInt(raw).toLocaleString(locale) + " " + units.base;
  const digits = raw.padStart(decimals + 1, "0");
  const split = digits.length - decimals;
  const whole = BigInt(digits.slice(0, split)).toLocaleString(locale);
  const fraction = digits.slice(split).replace(/0+$/, "");
  const point = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
  return (fraction ? whole + point + fraction : whole) + " " + units.tokens;
}

export function primaryClaim(report: BuildCheckReport): ClaimVsProofRow | undefined {
  const rows = report.claimsVsProof ?? [];
  const contradicted = rows.find(row => row.status === "CONTRADICTED" && row.evidence.trim() && row.source?.label);
  if (contradicted) return contradicted;
  if (report.evidenceCoverage?.tokenRiskLabel === "Critical") return;
  const deposit = stakingDepositClaim(report);
  if (deposit) return deposit;
  return rows.find(row => row.claim === "Payment privacy" && row.source?.label === "Project-linked Solana receipt")
    ?? rows.find(row => row.source?.label === "Project link check" && row.status === "UNVERIFIED")
    ?? rows.find(row => row.source?.label === "Project website" || row.source?.label === "Project X post")
    ?? rows.find(row => row.source?.label === "BuildCheck cross-check")
    ?? rows.find(row => row.source?.label === "Project website and GitHub")
    ?? rows.find(row => row.status === "VERIFIED" && row.claim === "Observed project API responses");
}

export function claimSummary(row: ClaimVsProofRow): string {
  if (row.id?.startsWith("staking:") || row.claim === "Mainnet staking" || row.claim === "Payment privacy" || row.source?.label === "Project website and GitHub" || row.source?.label === "BuildCheck cross-check" ||
    row.source?.label === "Project website" || row.source?.label === "Project X post" || row.source?.label === "Project link check") return row.evidence;
  return row.claim + ". " + row.evidence;
}

/** A repository that never names the token is not evidence for that token. */
const hasOwnRepository = (report: BuildCheckReport) =>
  Boolean(report.github?.exists) && report.projectLink?.repository !== "unconfirmed";

export function assessmentLabel(report: BuildCheckReport): "Insufficient evidence" | "Claim contradicted" | undefined {
  const risk = report.chain?.evmSecurity;
  const identity = (report.robinhood ?? report.chain?.robinhood)?.status;
  if (risk?.honeypotStatus === "HONEYPOT" || risk?.verdict === "CRITICAL" ||
    report.evidenceCoverage?.tokenRiskLabel === "Critical" || report.domain?.domainEval?.status === "TYPOSQUAT_CRITICAL" ||
    identity === "IMPOSTOR_ALERT" || identity === "TICKER_CLONE_WARNING") return;
  if (report.claimsVsProof?.some(row => row.status === "CONTRADICTED" && row.evidence.trim() && row.source?.label)) return "Claim contradicted";
  if (report.verdict === "VERIFIED_BUILD" || (!report.evidenceVersion && report.verdict === "HIGH_FABRICATION_RISK") || !report.browser || !report.target) return;
  const coverage = summarizeBuildCheckEvidence(report);
  const openProductClaim = report.claimsVsProof?.some(row =>
    row.status === "UNVERIFIED" && (row.source?.label === "Project link check" || row.source?.label === "Project website" || row.source?.label === "Project X post" || row.claim === "Project runtime evidence"));
  if ((coverage.browserLabel !== "Chromium" || openProductClaim) && !hasOwnRepository(report) && coverage.tokenRiskLabel !== "Critical" &&
    // A thin market says nothing about the build, so it must not hide that the evidence is missing.
    (coverage.tokenRiskLabel !== "Caution" || coverage.tokenRiskReason) && !report.stakingUsage?.receipt) return "Insufficient evidence";
}

/**
 * The build score to show people. Null when the scan found too little to score:
 * a number there would only reflect the formula's ceiling.
 */
export function shownBuildScore(report: BuildCheckReport): number | null {
  return assessmentLabel(report) === "Insufficient evidence"
    ? null
    : Math.max(0, Math.min(100, Math.round(report.authenticityScore || 0)));
}

export function shownBuildScoreText(report: BuildCheckReport): string {
  const score = shownBuildScore(report);
  return score === null ? "Not scored" : `${score}/100`;
}

export function tokenRiskText(evidence: Pick<BuildCheckEvidenceSummary, "tokenRiskLabel" | "tokenRiskReason">): string {
  return evidence.tokenRiskReason ? `${evidence.tokenRiskLabel} · ${evidence.tokenRiskReason}` : evidence.tokenRiskLabel;
}

export function buildAssessment(report: BuildCheckReport) {
  const reading = assessmentLabel(report);
  if (reading === "Insufficient evidence") return { label: reading, tone: "slate" } as const;
  if (reading === "Claim contradicted") return { label: reading, tone: "rose" } as const;
  if (report.verdict === "VERIFIED_BUILD") return { label: "Verified Build", tone: "emerald" } as const;
  if (report.verdict === "UNPROVEN_HYPE") return { label: "Build Unverified", tone: "amber" } as const;
  return { label: highRiskLabel(report), tone: "rose" } as const;
}

/** Says what the red label is about. A risky coin, a copied name and weak evidence are different things. */
export function highRiskLabel(report: BuildCheckReport): "Copied Name" | "Dangerous Token" | "Claim Contradicted" | "Weak Build Evidence" {
  const identity = (report.robinhood ?? report.chain?.robinhood)?.status;
  if (identity === "IMPOSTOR_ALERT" || identity === "TICKER_CLONE_WARNING" || report.domain?.domainEval?.status === "TYPOSQUAT_CRITICAL") return "Copied Name";
  const evm = report.chain?.evmSecurity;
  const token = report.chain?.tokenReport;
  if (evm?.verdict === "CRITICAL" || evm?.honeypotStatus === "HONEYPOT" || token?.classification === "CRITICAL" ||
    token?.flags?.some(flag => flag.severity === "CRITICAL" && flag.code !== "MINT_AUTHORITY_ACTIVE")) return "Dangerous Token";
  if (report.claimsVsProof?.some(row => row.status === "CONTRADICTED" && row.evidence.trim())) return "Claim Contradicted";
  return "Weak Build Evidence";
}

export function caSource(report: BuildCheckReport): string | undefined {
  const origin = report.contractOrigin;
  const address = report.chain?.mintAddress ?? report.target?.mintAddress;
  if (!origin || !address || (address.startsWith("0x") ? origin.address.toLowerCase() !== address.toLowerCase() : origin.address !== address)) return;
  const handle = origin.handle && /^[a-z0-9_]{1,15}$/i.test(origin.handle) ? " @" + origin.handle : "";
  return "CA from " + origin.location + handle + (origin.venue ? " · " + origin.venue : "");
}

export function caSourceUrl(report: BuildCheckReport): string | undefined {
  const origin = report.contractOrigin;
  if (!origin || !caSource(report)) return;
  if (origin.postId && /^\d{1,20}$/.test(origin.postId)) return "https://x.com/i/status/" + origin.postId;
  if (origin.location === "bio" && origin.handle && /^[a-z0-9_]{1,15}$/i.test(origin.handle)) return "https://x.com/" + origin.handle;
  if (origin.venue === "Pons" && /^0x[\da-f]{40}$/i.test(origin.address)) return "https://ponsfamily.com/launchpad/" + origin.address;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(origin.address)) {
    if (origin.venue === "Pump.fun") return "https://pump.fun/coin/" + origin.address;
    if (origin.venue === "Raydium") return "https://raydium.io/launchpad/token/?mint=" + origin.address;
  }
}

export function holderExclusions(snapshot: HolderSnapshot): string {
  const kinds = [...new Set(snapshot.excluded.map(row => row.protocol ?? (row.kind === "pool" ? "DEX vault" : row.kind)))];
  const total = (snapshot.poolPct ?? 0) + (snapshot.stakingPct ?? 0) + (snapshot.burnPct ?? 0);
  return kinds.length ? total.toFixed(2) + "% excluded · " + kinds.join(" + ") : "";
}

export function holderReference(snapshot: HolderSnapshot): string {
  if (snapshot.block != null) return "Block " + snapshot.block;
  if (snapshot.slot != null) return "Slot " + snapshot.slot;
  return "Indexer · height unavailable";
}

export function holderReceipt(report: BuildCheckReport): string | undefined {
  const token = report.chain?.tokenReport;
  const snapshot = token?.holderSnapshot;
  if (!snapshot) return;
  const metric = holderMetric(token);
  const concentration = metric.pct === null ? "unavailable" : metric.pct.toFixed(2) + "%";
  return [metric.label + " " + concentration, holderExclusions(snapshot) || metric.detail, holderReference(snapshot)].join(" · ");
}

export type DisplayVerdictCode =
  | "VERIFIED_BUILD"
  | "PARTIAL_PROOF"
  | "UNPROVEN_HYPE"
  | "INSUFFICIENT_EVIDENCE"
  | "CLAIM_CONTRADICTED"
  | "CRITICAL_RISK";

export type DisplayVerdictTone = "emerald" | "sky" | "amber" | "slate" | "rose";

export interface DisplayVerdictInfo {
  code: DisplayVerdictCode;
  label: string;
  slug: string;
  tone: DisplayVerdictTone;
  summary: string;
}

/**
 * Maps a BuildCheckReport onto a granular 6-level presentation verdict without
 * mutating the underlying backward-compatible 3-level `BuildCheckVerdict`.
 */
export function resolveDisplayVerdict(report: BuildCheckReport): DisplayVerdictInfo {
  const evmRisk = report.chain?.evmSecurity;
  const identity = (report.robinhood ?? report.chain?.robinhood)?.status;
  const isCritical =
    evmRisk?.honeypotStatus === "HONEYPOT" ||
    evmRisk?.verdict === "CRITICAL" ||
    report.evidenceCoverage?.tokenRiskLabel === "Critical" ||
    report.chain?.tokenReport?.classification === "CRITICAL" ||
    report.domain?.domainEval?.status === "TYPOSQUAT_CRITICAL" ||
    identity === "IMPOSTOR_ALERT" ||
    identity === "TICKER_CLONE_WARNING";

  if (isCritical) {
    return {
      code: "CRITICAL_RISK",
      label: "CRITICAL RISK",
      slug: "critical-risk",
      tone: "rose",
      summary: "Critical contract, authority, or impostor/typosquat risk detected.",
    };
  }

  const label = assessmentLabel(report);
  const hasContradiction =
    label === "Claim contradicted" ||
    Boolean(report.claimsVsProof?.some((row) => row.status === "CONTRADICTED" && row.evidence.trim()));

  if (hasContradiction) {
    return {
      code: "CLAIM_CONTRADICTED",
      label: "CLAIM CONTRADICTED",
      slug: "claim-contradicted",
      tone: "rose",
      summary: "Public claim directly contradicts observed runtime, code, or on-chain evidence.",
    };
  }

  if (report.verdict === "VERIFIED_BUILD") {
    return {
      code: "VERIFIED_BUILD",
      label: "VERIFIED BUILD",
      slug: "verified-build",
      tone: "emerald",
      summary: "Collected code, runtime, and on-chain evidence aligns with public claims.",
    };
  }

  if (label === "Insufficient evidence") {
    return {
      code: "INSUFFICIENT_EVIDENCE",
      label: "INSUFFICIENT EVIDENCE",
      slug: "insufficient-evidence",
      tone: "slate",
      summary: "Target access was limited or key public artifacts could not be inspected.",
    };
  }

  const hasPartialArtifact =
    hasOwnRepository(report) ||
    Boolean(report.stakingUsage?.receipt) ||
    report.escrowUsage?.status === "observed" ||
    Boolean(report.claimsVsProof?.some((row) => row.status === "VERIFIED")) ||
    (report.authenticityScore >= 52 &&
      (report.componentScores?.codeProof != null || report.componentScores?.domainProof != null));

  if (hasPartialArtifact && report.verdict !== "HIGH_FABRICATION_RISK") {
    return {
      code: "PARTIAL_PROOF",
      label: "PARTIAL PROOF",
      slug: "partial-proof",
      tone: "sky",
      summary: "Some real artifacts were observed, but core claims remain partially unverified.",
    };
  }

  return {
    code: "UNPROVEN_HYPE",
    label: "UNPROVEN HYPE",
    slug: "unproven-hype",
    tone: "amber",
    summary: "Insufficient verifiable code or product proof backing the marketing claims.",
  };
}

export function reportVerdictSlug(report: BuildCheckReport): string {
  return resolveDisplayVerdict(report).slug;
}

/** The name people know a checked target by. */
export function reportName(report: BuildCheckReport): string {
  const symbol = report.chain?.deep?.metadata?.symbol || report.chain?.tokenReport?.symbol;
  if (symbol) return "$" + symbol.replace(/^\$/, "").slice(0, 24);
  return report.target.githubOwnerRepo || report.target.hostname ||
    (report.target.xHandle ? "@" + report.target.xHandle : "") || report.target.rawInput.slice(0, 32);
}
