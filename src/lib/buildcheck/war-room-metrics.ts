import { SERIAL_LAUNCH_COUNT, summarizeBuildCheckEvidence } from "./evidence";
import type {
  BuildCheckReport,
  BuildCheckVerdict,
  DexPairSummary,
  TokenDeepMarketStats,
} from "./types";
import type { ScannedTokenExtraMetadata, ScannedTokenPlainAnswer } from "../scanned-token-types";
import { shownBuildScore, assessmentLabel, highRiskLabel } from "./report-presentation";
import { plainAnswerOf } from "./plain-answer";

export type AxisTone = "emerald" | "amber" | "rose" | "slate";

export interface DualAxisGaugeMetric {
  score: number | null;
  label: string;
  tone: AxisTone;
  breakdown: string;
  pillars: Array<{ label: string; score: number }>;
}

export interface DeployerTrackRecordSummary {
  devAddress: string | null;
  priorMintsCount: number;
  alertCount: number;
  burnsCount: number;
  label: "CLEAN HISTORY" | "PRIOR ALERTS" | "SERIAL LAUNCHER" | "SINGLE DEPLOYMENT" | "UNKNOWN";
  tone: AxisTone;
  summaryText: string;
}

export interface DualAxisSummary {
  buildIntegrity: DualAxisGaugeMetric;
  holderPosture: DualAxisGaugeMetric;
  deployerRecord: DeployerTrackRecordSummary | null;
}

export type MarketFlowState =
  | "BULLISH FLOW"
  | "CONSOLIDATING"
  | "SELL PRESSURE"
  | "NO MARKET DATA";

export interface MarketPulseInput {
  market?: TokenDeepMarketStats | null;
  dexPair?: DexPairSummary | null;
  firstPriceUsd?: number | null;
  firstMarketCapUsd?: number | null;
  firstSeenAt?: string | null;
}

export interface MarketTelemetryPulse {
  flowState: MarketFlowState;
  tone: AxisTone;
  pctSinceFirstAudit: number | null;
  baselineLabel: string | null;
  buyRatioPct: number | null;
  buyRatioWindow: "1h" | "24h" | null;
  signalReason: string;
}

export type AuditLedgerFilter = "all" | "verified" | "watchlist" | "critical";

export interface AuditLedgerEntryLike {
  mintAddress: string;
  symbol: string | null;
  name: string | null;
  riskScore: number;
  classification: "SAFE" | "CAUTION" | "CRITICAL";
  verifiedIssuer: string | null;
  scannedAt: string;
  scanCount: number;
  buildCheckId?: string | null;
  buildScore?: number | null;
  buildVerdict?: BuildCheckVerdict | null;
  buildEvidence?: { linkChecked?: boolean };
  plain?: ScannedTokenPlainAnswer;
  marketCapUsd?: number | null;
  priceUsd?: number | null;
  liquidityUsd?: number | null;
  firstSeenAt?: string | null;
  firstPriceUsd?: number | null;
  firstMarketCapUsd?: number | null;
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function weightedAverage(
  entries: Array<{ label: string; score: number | null | undefined; weight: number }>
): { score: number | null; pillars: Array<{ label: string; score: number }> } {
  let weightedSum = 0;
  let totalWeight = 0;
  const pillars: Array<{ label: string; score: number }> = [];

  for (const item of entries) {
    if (typeof item.score === "number" && Number.isFinite(item.score)) {
      const clamped = clampScore(item.score);
      weightedSum += clamped * item.weight;
      totalWeight += item.weight;
      pillars.push({ label: item.label, score: clamped });
    }
  }

  if (totalWeight <= 0) {
    return { score: null, pillars: [] };
  }

  return {
    score: clampScore(weightedSum / totalWeight),
    pillars,
  };
}

function formatBreakdown(pillars: Array<{ label: string; score: number }>): string {
  if (pillars.length === 0) return "No signals recorded";
  return pillars.map((p) => `${p.label} ${p.score}`).join(" · ");
}

/**
 * Derives the Dual-Axis Forensic Profile and Deployer Track Record
 * from a completed BuildCheckReport using SolShield's own domain vocabulary.
 */
export function computeDualAxisSummary(report: BuildCheckReport): DualAxisSummary {
  const { codeProof, domainProof, chainProof, holdersProof, claimAlignment } =
    report.componentScores;

  const assessment = assessmentLabel(report);
  const buildAvg = weightedAverage([
    { label: "Code", score: codeProof, weight: 0.4 },
    { label: "Domain", score: domainProof, weight: 0.3 },
    // This pillar repeats the overall score, so it is hidden together with it.
    { label: "Claims", score: assessment === "Insufficient evidence" ? null : claimAlignment, weight: 0.3 },
  ]);

  const buildScore = report.evidenceVersion
    ? clampScore(report.authenticityScore)
    : buildAvg.score ?? clampScore(claimAlignment);
  const shownScore = assessment === "Insufficient evidence" ? null : buildScore;
  const buildTone: AxisTone = assessment === "Insufficient evidence" ? "slate" : assessment === "Claim contradicted" ? "rose"
    : buildScore >= 70 ? "emerald" : buildScore >= 42 ? "amber" : "rose";
  const buildLabel = assessment?.toUpperCase() ?? (report.evidenceVersion
    ? report.evidenceVersion === 3 && report.verdict === "UNPROVEN_HYPE"
      ? "BUILD UNVERIFIED"
      : report.verdict === "HIGH_FABRICATION_RISK" ? highRiskLabel(report).toUpperCase() : report.verdict.replaceAll("_", " ")
    : buildScore >= 70
      ? "VERIFIED BUILD"
      : buildScore >= 42
        ? "UNPROVEN CLAIMS"
        : "VAPORWARE RISK");

  const effectiveHoldersScore =
    holdersProof !== undefined && holdersProof !== null
      ? holdersProof
      : report.chain?.deep?.holders?.score ?? null;

  const holderAvg = weightedAverage([
    { label: "Chain", score: chainProof, weight: 0.45 },
    { label: "Holders", score: effectiveHoldersScore, weight: 0.55 },
  ]);

  // A clean contract with no exit, or from a bulk launcher, is not a clean position to hold.
  const marketCaution = Boolean(report.chain && report.browser && report.target) &&
    Boolean(summarizeBuildCheckEvidence(report).tokenRiskReason);
  let holderPosture: DualAxisGaugeMetric;
  if (holderAvg.score === null) {
    holderPosture = {
      score: null,
      label: "OFF-CHAIN TARGET",
      tone: "slate",
      breakdown: "No on-chain token attached",
      pillars: [],
    };
  } else {
    const hScore = marketCaution ? Math.min(holderAvg.score, 69) : holderAvg.score;
    holderPosture = {
      score: hScore,
      label:
        hScore >= 70
          ? "CLEAN POSTURE"
          : hScore >= 45
            ? "WATCHLIST"
            : "ELEVATED EXPOSURE",
      tone: hScore >= 70 ? "emerald" : hScore >= 45 ? "amber" : "rose",
      breakdown: formatBreakdown(holderAvg.pillars),
      pillars: holderAvg.pillars,
    };
  }

  let deployerRecord: DeployerTrackRecordSummary | null = null;
  const devHistory = report.chain?.deep?.devHistory;
  if (devHistory && (devHistory.devAddress || devHistory.coinsLaunchedCount > 0)) {
    const priorMintsCount = Math.max(0, devHistory.coinsLaunchedCount || 0);
    const alertCount = Math.max(0, devHistory.flaggedCoinsCount || 0);
    const burnsCount = (devHistory.recentTxs || []).filter(
      (tx) => tx.action === "burn" && !tx.err
    ).length;

    let label: DeployerTrackRecordSummary["label"] = "CLEAN HISTORY";
    let tone: AxisTone = "emerald";
    if (alertCount > 0) {
      label = "PRIOR ALERTS";
      tone = "rose";
    } else if (priorMintsCount >= SERIAL_LAUNCH_COUNT) {
      label = "SERIAL LAUNCHER";
      tone = "amber";
    } else if (priorMintsCount <= 1) {
      label = priorMintsCount === 1 ? "SINGLE DEPLOYMENT" : "UNKNOWN";
      tone = priorMintsCount === 1 ? "emerald" : "slate";
    }

    const parts = [
      `${priorMintsCount} prior ${priorMintsCount === 1 ? "mint" : "mints"}`,
      `${alertCount} risk ${alertCount === 1 ? "alert" : "alerts"}`,
    ];
    if (burnsCount > 0) {
      parts.push(`${burnsCount} ${burnsCount === 1 ? "burn" : "burns"}`);
    }

    deployerRecord = {
      devAddress: devHistory.devAddress,
      priorMintsCount,
      alertCount,
      burnsCount,
      label,
      tone,
      summaryText: parts.join(" · "),
    };
  }

  return {
    buildIntegrity: {
      score: shownScore,
      label: buildLabel,
      tone: buildTone,
      breakdown: formatBreakdown(buildAvg.pillars),
      pillars: buildAvg.pillars,
    },
    holderPosture,
    deployerRecord,
  };
}

/**
 * Extracts normalized USD price, market cap, and liquidity metrics from a BuildCheckReport.
 */
export function extractMarketSnapshotFromReport(report: BuildCheckReport): {
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
} {
  const deepMarket = report.chain?.deep?.market ?? null;
  const dexPair = report.chain?.dexPair ?? null;

  const priceUsd =
    typeof deepMarket?.priceUsd === "number" &&
    Number.isFinite(deepMarket.priceUsd) &&
    deepMarket.priceUsd > 0
      ? deepMarket.priceUsd
      : null;

  const rawMc =
    deepMarket?.marketCapUsd ?? deepMarket?.fdvUsd ?? dexPair?.fdv ?? null;
  const marketCapUsd =
    typeof rawMc === "number" && Number.isFinite(rawMc) && rawMc > 0
      ? rawMc
      : null;

  const rawLiq = deepMarket?.liquidityUsd ?? dexPair?.liquidityUsd ?? null;
  const liquidityUsd =
    typeof rawLiq === "number" && Number.isFinite(rawLiq) && rawLiq >= 0
      ? rawLiq
      : null;

  return { priceUsd, marketCapUsd, liquidityUsd };
}

/**
 * Builds canonical ScannedTokenSummary enrichment metadata from a completed BuildCheckReport.
 */
export function toScannedTokenExtraFromReport(
  report: BuildCheckReport
): ScannedTokenExtraMetadata {
  const { priceUsd, marketCapUsd, liquidityUsd } =
    extractMarketSnapshotFromReport(report);
  const plain = plainAnswerOf(report);
  const short = (part: typeof plain.tech) => ({ tone: part.tone, label: part.label });
  return {
    plain: { lead: plain.lead, tech: short(plain.tech), token: short(plain.token), coin: short(plain.coin) },
    buildCheckId: report.id || null,
    buildScore: shownBuildScore(report),
    buildVerdict: report.verdict,
    buildEvidence: report.evidenceCoverage && {
      observed: report.evidenceCoverage.observed,
      browserLabel: report.evidenceCoverage.browserLabel,
      tokenRiskLabel: report.evidenceCoverage.tokenRiskLabel,
      ...(report.evidenceCoverage.tokenRiskReason ? { tokenRiskReason: report.evidenceCoverage.tokenRiskReason } : {}),
      linkChecked: report.projectLink !== undefined,
    },
    priceUsd,
    marketCapUsd,
    liquidityUsd,
  };
}

/**
 * Computes percentage change between current and initial positive baseline values.
 */
export function computePctDelta(
  current: number | null | undefined,
  baseline: number | null | undefined
): number | null {
  if (
    typeof current !== "number" ||
    typeof baseline !== "number" ||
    !Number.isFinite(current) ||
    !Number.isFinite(baseline) ||
    current <= 0 ||
    baseline <= 0
  ) {
    return null;
  }
  const pct = ((current - baseline) / baseline) * 100;
  if (!Number.isFinite(pct)) return null;
  return Math.round(pct * 10) / 10;
}

export function formatSignedPct(pct: number | null | undefined, locale = "en-US"): string {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return "—";
  const rounded = Math.round(pct * 10) / 10;
  if (locale !== "en-US") return new Intl.NumberFormat(locale, { style: "percent", signDisplay: "exceptZero", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rounded / 100);
  if (rounded > 0) return `+${rounded.toFixed(1)}%`;
  if (rounded < 0) return `${rounded.toFixed(1)}%`;
  return "0.0%";
}

export function formatCompactUsd(val: number | null | undefined, locale = "en-US"): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  if (locale !== "en-US") {
    const digits = val === 0 ? 0 : Math.abs(val) >= 1 ? 2 : Math.abs(val) >= 0.0001 ? 5 : 8;
    return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", notation: Math.abs(val) >= 1000 ? "compact" : "standard", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(val);
  }
  if (val === 0) return "$0";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(2)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.0001) return `$${val.toFixed(5)}`;
  return `$${val.toFixed(8)}`;
}

/**
 * Computes current Market Telemetry posture and delta since first recorded audit.
 */
export function computeMarketPulse(input: MarketPulseInput): MarketTelemetryPulse {
  const { market, dexPair, firstPriceUsd, firstMarketCapUsd, firstSeenAt } = input;

  const currentPrice = market?.priceUsd ?? null;
  const currentMc = market?.marketCapUsd ?? market?.fdvUsd ?? dexPair?.fdv ?? null;

  const priceDelta = computePctDelta(currentPrice, firstPriceUsd);
  const mcDelta = computePctDelta(currentMc, firstMarketCapUsd);
  const pctSinceFirstAudit = priceDelta ?? mcDelta;

  let baselineLabel: string | null = null;
  if (pctSinceFirstAudit !== null) {
    const rel = firstSeenAt ? formatRelativeTime(firstSeenAt) : null;
    baselineLabel =
      priceDelta !== null
        ? `vs. 1st price baseline${rel && rel !== "—" ? ` (${rel})` : ""}`
        : `vs. 1st market cap baseline${rel && rel !== "—" ? ` (${rel})` : ""}`;
  }

  let buyRatioPct: number | null = null;
  let buyRatioWindow: "1h" | "24h" | null = null;
  if (
    typeof market?.buys1h === "number" &&
    typeof market?.sells1h === "number" &&
    market.buys1h + market.sells1h > 0
  ) {
    buyRatioPct = Math.round((market.buys1h / (market.buys1h + market.sells1h)) * 100);
    buyRatioWindow = "1h";
  } else if (
    typeof market?.buys24h === "number" &&
    typeof market?.sells24h === "number" &&
    market.buys24h + market.sells24h > 0
  ) {
    buyRatioPct = Math.round((market.buys24h / (market.buys24h + market.sells24h)) * 100);
    buyRatioWindow = "24h";
  }

  if (!market && !dexPair) {
    return {
      flowState: "NO MARKET DATA",
      tone: "slate",
      pctSinceFirstAudit,
      baselineLabel,
      buyRatioPct: null,
      buyRatioWindow: null,
      signalReason: "No active DEX pair detected yet",
    };
  }

  const move1h = market?.priceChange1h ?? null;
  const move5m = market?.priceChange5m ?? null;
  const move24h = market?.priceChange24h ?? null;
  const primaryMove = move1h ?? move5m ?? move24h ?? null;
  const primaryLabel =
    move1h !== null ? "1h" : move5m !== null ? "5m" : move24h !== null ? "24h" : null;

  let flowState: MarketFlowState = "CONSOLIDATING";
  let tone: AxisTone = "slate";

  if (
    (primaryMove !== null && primaryMove >= 8) ||
    (primaryMove !== null && primaryMove >= 3 && (buyRatioPct ?? 50) >= 58) ||
    (move5m !== null && move5m >= 5 && (buyRatioPct ?? 50) >= 55)
  ) {
    flowState = "BULLISH FLOW";
    tone = "emerald";
  } else if (
    (primaryMove !== null && primaryMove <= -8) ||
    (primaryMove !== null && primaryMove <= -3 && (buyRatioPct ?? 50) <= 42) ||
    (move5m !== null && move5m <= -5 && (buyRatioPct ?? 50) <= 45)
  ) {
    flowState = "SELL PRESSURE";
    tone = "rose";
  }

  const reasonParts: string[] = [];
  if (primaryMove !== null && primaryLabel) {
    reasonParts.push(`${primaryLabel} ${formatSignedPct(primaryMove)}`);
  }
  if (buyRatioPct !== null && buyRatioWindow) {
    reasonParts.push(`${buyRatioPct}% buys (${buyRatioWindow})`);
  }

  return {
    flowState,
    tone,
    pctSinceFirstAudit,
    baselineLabel,
    buyRatioPct,
    buyRatioWindow,
    signalReason:
      reasonParts.length > 0
        ? reasonParts.join(" · ")
        : "Balanced recent liquidity variance",
  };
}

export const isUncheckedLedgerVerdict = (entry: Pick<AuditLedgerEntryLike, "buildVerdict" | "buildEvidence">) =>
  entry.buildVerdict === "VERIFIED_BUILD" && entry.buildEvidence?.linkChecked !== true;

/** Old entries stored a number even when the scan had too little evidence to score. */
export function ledgerBuildScore(entry: Pick<AuditLedgerEntryLike, "buildScore" | "buildEvidence">): number | null {
  return entry.buildEvidence?.linkChecked === true && typeof entry.buildScore === "number" ? entry.buildScore : null;
}

/** Same wording as the report: a scan with too little evidence is not a finding of hype. */
export function ledgerVerdictLabel(entry: Pick<AuditLedgerEntryLike, "buildVerdict" | "buildScore" | "buildEvidence">): string | null {
  if (!entry.buildVerdict || isUncheckedLedgerVerdict(entry)) return null;
  if (entry.buildVerdict === "HIGH_FABRICATION_RISK") return "HIGH RISK";
  if (entry.buildVerdict !== "UNPROVEN_HYPE") return entry.buildVerdict.replaceAll("_", " ");
  return ledgerBuildScore(entry) === null ? "INSUFFICIENT EVIDENCE" : "BUILD UNVERIFIED";
}

/**
 * Classifies an audited ledger token into SolShield directory filter buckets.
 */
export function classifyLedgerTier(
  entry: Pick<AuditLedgerEntryLike, "buildScore" | "buildVerdict" | "classification" | "buildEvidence" | "plain">
): Exclude<AuditLedgerFilter, "all"> {
  if (entry.plain) {
    const tones = [entry.plain.tech.tone, entry.plain.token.tone, entry.plain.coin.tone];
    return tones.includes("bad") ? "critical" : tones.every(tone => tone === "good") ? "verified" : "watchlist";
  }
  // Entries saved before the token link check could be verified through someone else's repository.
  const needsRecheck = isUncheckedLedgerVerdict(entry);
  if (entry.classification === "CRITICAL" || entry.buildVerdict === "HIGH_FABRICATION_RISK") return "critical";
  if (needsRecheck || entry.classification === "CAUTION" || entry.buildVerdict === "UNPROVEN_HYPE") return "watchlist";
  if (typeof entry.buildScore === "number" && Number.isFinite(entry.buildScore)) {
    if (entry.buildScore < 42) {
      return "critical";
    }
    if (entry.buildScore >= 70) {
      return "verified";
    }
    return "watchlist";
  }

  return entry.buildVerdict === "VERIFIED_BUILD" ? "verified" : "watchlist";
}

/**
 * Filters scanned tokens by ledger tier and search query while preserving recency sort.
 */
export function filterAndSortScannedTokens<T extends AuditLedgerEntryLike>(
  tokens: T[],
  options: { query?: string; filter?: AuditLedgerFilter } = {}
): T[] {
  const filter = options.filter ?? "all";
  const q = (options.query ?? "").trim().toLowerCase();

  return tokens
    .filter((item) => {
      if (filter !== "all" && classifyLedgerTier(item) !== filter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.symbol,
        item.name,
        item.mintAddress,
        item.verifiedIssuer,
        item.buildVerdict,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .slice()
    .sort((a, b) => (Date.parse(b.scannedAt) || 0) - (Date.parse(a.scannedAt) || 0));
}

export function formatRelativeTime(
  isoString: string | null | undefined,
  nowMs = Date.now(),
  lang = "en"
): string {
  if (!isoString) return "—";
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts) || ts <= 0) return "—";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (lang !== "en") {
    const formatter = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" });
    if (diffSec < 60) return formatter.format(0, "second");
    const units = [[2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]] as const;
    for (const [seconds, unit] of units) {
      if (diffSec >= seconds) return formatter.format(-Math.floor(diffSec / seconds), unit);
    }
  }
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMonth = Math.floor(diffDay / 30);
  return `${diffMonth}mo ago`;
}

export type OneClipDumpStatus = "clear" | "watch" | "flag";

export interface OneClipDumpScenario {
  label: string;
  holdPct: number;
  sellUsd: number;
  dropPct: number;
  status: OneClipDumpStatus;
}

export interface OneClipDumpSummary {
  liquidityUsd: number;
  marketCapUsd: number;
  worstDropPct: number;
  worstStatus: OneClipDumpStatus;
  worstLabel: string;
  scenarios: OneClipDumpScenario[];
}

/**
 * Estimates single-transaction AMM price drop (%) if a holder group dumps
 * `holdPct`% of supply into a constant-product pool with `liquidityUsd`.
 */
export function computeOneClipDropPct(
  holdPct: number,
  marketCapUsd: number,
  liquidityUsd: number
): number | null {
  if (
    !Number.isFinite(holdPct) ||
    !Number.isFinite(marketCapUsd) ||
    !Number.isFinite(liquidityUsd) ||
    holdPct <= 0 ||
    marketCapUsd <= 0 ||
    liquidityUsd <= 0
  ) {
    return null;
  }
  const sellUsd = (holdPct / 100) * marketCapUsd;
  const ratio = liquidityUsd / (liquidityUsd + sellUsd);
  const raw = (1 - ratio * ratio) * 100;
  return Math.min(99, Math.round(raw * 10) / 10);
}

function classifyDumpStatus(dropPct: number): OneClipDumpStatus {
  if (dropPct >= 50) return "flag";
  if (dropPct >= 20) return "watch";
  return "clear";
}

/**
 * Computes 1-clip dump impact scenarios across insiders, dev, largest cluster,
 * and snipers (or filtered top-5 fallback) using observed market liquidity.
 */
export function computeOneClipDumpImpact(
  report: BuildCheckReport
): OneClipDumpSummary | null {
  const market = extractMarketSnapshotFromReport(report);
  if (
    market.marketCapUsd === null ||
    market.liquidityUsd === null ||
    market.marketCapUsd <= 0 ||
    market.liquidityUsd <= 0
  ) {
    return null;
  }

  const candidates: Array<{ label: string; holdPct: number }> = [];
  const holders = report.chain?.deep?.holders;
  if (holders) {
    const { insidersPct, devPct, snipersPct } = holders.distribution;
    if (insidersPct > 0) candidates.push({ label: "Insiders", holdPct: insidersPct });
    if (devPct > 0) candidates.push({ label: "Dev wallet", holdPct: devPct });
    const topCluster = (holders.clusters || [])
      .slice()
      .sort((a, b) => b.combinedPct - a.combinedPct)[0];
    if (topCluster && topCluster.combinedPct > 0) {
      candidates.push({ label: "Top cluster", holdPct: topCluster.combinedPct });
    }
    if (snipersPct > 0) candidates.push({ label: "Snipers", holdPct: snipersPct });
  } else {
    const snap = report.chain?.tokenReport?.holderSnapshot;
    const top5 = snap?.walletTop5Pct ?? report.chain?.tokenReport?.top5Pct ?? null;
    if (typeof top5 === "number" && Number.isFinite(top5) && top5 > 0) {
      candidates.push({ label: "Top 5 wallets", holdPct: top5 });
    }
  }

  const scenarios: OneClipDumpScenario[] = [];
  for (const item of candidates) {
    const dropPct = computeOneClipDropPct(
      item.holdPct,
      market.marketCapUsd,
      market.liquidityUsd
    );
    if (dropPct === null) continue;
    scenarios.push({
      label: item.label,
      holdPct: Math.round(item.holdPct * 10) / 10,
      sellUsd: Math.round((item.holdPct / 100) * market.marketCapUsd),
      dropPct,
      status: classifyDumpStatus(dropPct),
    });
  }

  if (scenarios.length === 0) return null;
  scenarios.sort((a, b) => b.dropPct - a.dropPct);
  const worst = scenarios[0];
  return {
    liquidityUsd: market.liquidityUsd,
    marketCapUsd: market.marketCapUsd,
    worstDropPct: worst.dropPct,
    worstStatus: worst.status,
    worstLabel: worst.label,
    scenarios,
  };
}

/**
 * Returns an equally weighted 50/50 combined score when both Build Integrity and
 * Holder Posture axes are available; otherwise null.
 */
export function computeCombinedBuildHolderScore(
  report: BuildCheckReport
): number | null {
  const { buildIntegrity, holderPosture } = computeDualAxisSummary(report);
  if (buildIntegrity.score === null || holderPosture.score === null) {
    return null;
  }
  return clampScore((buildIntegrity.score + holderPosture.score) / 2);
}
