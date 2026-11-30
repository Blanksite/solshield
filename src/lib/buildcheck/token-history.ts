import { listScannedTokens } from "../scanned-tokens";
import { diffClaimSnapshots, extractClaimsReceiptsLedger } from "./claims-receipts";
import { summarizeBuildCheckEvidence } from "./evidence";
import { compareHolderScans, observationFromReport } from "./holder-comparison";
import { assessmentLabel } from "./report-presentation";
import { identifyReportToken } from "./report-token";
import { BUILDCHECK_REPORT_TTL_MS, getBuildCheckReportPermalink, isValidBuildCheckReportId } from "./report-store";
import { readTokenHistoryReferences, TOKEN_HISTORY_LIMIT } from "./token-history-index";
import type { BuildCheckReport } from "./types";

const verdictLabels = {
  VERIFIED_BUILD: "Verified build",
  UNPROVEN_HYPE: "Build unverified",
  HIGH_FABRICATION_RISK: "High fabrication risk",
} as const;

function historyEntry(report: BuildCheckReport) {
  const evidence = summarizeBuildCheckEvidence(report);
  const assessment = assessmentLabel(report);
  return {
    id: report.id.toLowerCase(),
    time: report.createdAt,
    verdict: assessment ?? verdictLabels[report.verdict],
    score: assessment === "Insufficient evidence" ? null : report.authenticityScore,
    tokenRisk: evidence.tokenRiskLabel,
    coverage: evidence.observed,
    browser: evidence.browserLabel,
    holder: observationFromReport(report),
    claims: extractClaimsReceiptsLedger(report),
  };
}

const historySource = { references: readTokenHistoryReferences, report: getBuildCheckReportPermalink, directory: listScannedTokens };

export async function loadTokenScanHistory(
  anchor: BuildCheckReport,
  source = historySource,
  now = Date.now(),
) {
  const identity = identifyReportToken(anchor);
  if (!identity || !isValidBuildCheckReportId(anchor.id)) return null;
  const anchorId = anchor.id.toLowerCase();
  const withinRetention = (report: BuildCheckReport) => {
    const time = Date.parse(report.createdAt);
    return Number.isFinite(time) && time >= now - BUILDCHECK_REPORT_TTL_MS && time <= now;
  };
  if (!withinRetention(anchor)) return null;
  const index = await source.references(identity);
  const candidateIds = new Set<string>([anchorId]);
  const addId = (id: string | null | undefined) => {
    if (isValidBuildCheckReportId(id)) candidateIds.add(id.trim().toLowerCase());
  };
  for (const id of index) addId(id);
  // Existing scan directory checkpoints remain available for older archives and local development.
  if (candidateIds.size < TOKEN_HISTORY_LIMIT) {
    const directory = await source.directory(40);
    const candidate = directory.find(row => typeof row.mintAddress === "string" && (identity.network === "solana:mainnet"
      ? row.mintAddress === identity.address
      : row.mintAddress.toLowerCase() === identity.address));
    addId(candidate?.buildCheckId);
    for (const checkpoint of candidate?.scoreHistory ?? []) addId(checkpoint?.reportId);
  }
  const reports = await Promise.all([...candidateIds].slice(1, TOKEN_HISTORY_LIMIT + 2).map(async id => {
    const report = await source.report(id);
    if (!report || report.id?.toLowerCase() !== id || !withinRetention(report)) return null;
    const token = identifyReportToken(report);
    return token?.network === identity.network && token.address === identity.address ? report : null;
  }));
  const resolved = reports.filter(report => report !== null)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
  const entries = [anchor, ...resolved.slice(0, TOKEN_HISTORY_LIMIT - 1)].map(historyEntry)
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time) || a.id.localeCompare(b.id));
  const active = entries.find(entry => entry.id === anchorId)!;
  const pairs = entries.map(({ claims, ...entry }) => {
    const otherScan = entry.id !== active.id;
    const comparison = otherScan && active.holder && entry.holder ? compareHolderScans(entry.holder, active.holder) : null;
    const order = Date.parse(entry.time) - Date.parse(active.time);
    const [earlier, later] = order < 0 ? [claims, active.claims] : [active.claims, claims];
    const claimChanges = otherScan && order !== 0 ? diffClaimSnapshots(earlier, later).changes : [];
    return { ...entry, change: comparison?.change ?? null, comparisonNote: comparison?.error ?? comparison?.reason ?? null,
      claimChanges };
  });
  const name = anchor.chain?.deep?.metadata?.name || anchor.chain?.tokenReport?.name;
  const symbol = anchor.chain?.deep?.metadata?.symbol || anchor.chain?.tokenReport?.symbol;
  return { identity, active: pairs.find(entry => entry.id === anchorId)!, entries: pairs, name, symbol };
}
