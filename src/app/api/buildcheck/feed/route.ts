import { NextRequest } from "next/server";
import {
  queryArchivedFeed,
  type BuildCheckFeedItem,
  type BuildCheckFeedQuery,
} from "../../../../lib/buildcheck/archive-store";
import type { DisplayVerdictCode } from "../../../../lib/buildcheck/report-presentation";
import { corsJson, corsOptionsResponse } from "../../../../lib/cors";
import { listScannedTokens } from "../../../../lib/scanned-tokens";
import type { ScannedTokenSummary } from "../../../../lib/scanned-token-types";
import { isUncheckedLedgerVerdict, ledgerBuildScore } from "../../../../lib/buildcheck/war-room-metrics";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

function scannedTokenToFeedItem(tok: ScannedTokenSummary): BuildCheckFeedItem {
  const isEvm = tok.mintAddress.startsWith("0x");
  const chain = isEvm
    ? tok.tokenProgram?.toLowerCase().includes("robinhood")
      ? "robinhood"
      : "ethereum"
    : "solana";

  const displayVerdict: DisplayVerdictCode =
    tok.classification === "CRITICAL"
      ? "CRITICAL_RISK"
      : tok.buildVerdict === "VERIFIED_BUILD"
        ? isUncheckedLedgerVerdict(tok) ? "PARTIAL_PROOF" : "VERIFIED_BUILD"
        : tok.buildVerdict === "HIGH_FABRICATION_RISK"
          ? "CLAIM_CONTRADICTED"
          : "UNPROVEN_HYPE";

  const displayLabel = displayVerdict.replaceAll("_", " ");
  const buildScore = ledgerBuildScore(tok);
  const slug = displayVerdict.toLowerCase().replaceAll("_", "-");
  const id = tok.buildCheckId || `scan_${tok.mintAddress.slice(0, 10)}`;

  return {
    id,
    slug,
    seoPath: tok.buildCheckId
      ? `/buildcheck/c/${encodeURIComponent(tok.buildCheckId)}/${encodeURIComponent(slug)}`
      : `/buildcheck?target=${encodeURIComponent(tok.mintAddress)}`,
    targetKind: isEvm ? "evm_contract" : "token_ca",
    chain,
    address: tok.mintAddress,
    symbol: tok.symbol,
    name: tok.name,
    headline: tok.verifiedIssuer
      ? `Verified issuer: ${tok.verifiedIssuer}`
      : `${tok.classification} token risk (${tok.riskScore}/100)`,
    verdict: tok.buildVerdict || (tok.classification === "CRITICAL" ? "HIGH_FABRICATION_RISK" : "UNPROVEN_HYPE"),
    displayVerdict,
    displayLabel,
    buildScore,
    holderScore: Math.max(0, 100 - tok.riskScore),
    combinedScore:
      buildScore !== null
        ? Math.round((buildScore + Math.max(0, 100 - tok.riskScore)) / 2)
        : null,
    oneClipWorstDropPct: null,
    deployerAddress: null,
    asksCount: tok.scanCount || 1,
    coverScreenshotPath: null,
    createdAt: tok.scannedAt,
  };
}

function matchesFallbackFilters(
  item: BuildCheckFeedItem,
  query: BuildCheckFeedQuery
): boolean {
  if (query.q?.trim()) {
    const q = query.q.trim().toLowerCase();
    const hay = [item.symbol, item.name, item.address, item.headline]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (query.kind && query.kind.toLowerCase() !== "all") {
    if (query.kind.toLowerCase() === "token") {
      if (item.targetKind !== "token_ca" && item.targetKind !== "evm_contract") return false;
    } else if (item.targetKind !== query.kind.toLowerCase()) {
      return false;
    }
  }
  if (query.chain && query.chain.toLowerCase() !== "all" && item.chain !== query.chain.toLowerCase()) {
    return false;
  }
  if (
    query.verdict &&
    query.verdict.toLowerCase() !== "all" &&
    item.displayVerdict !== query.verdict.toUpperCase()
  ) {
    return false;
  }
  if (query.preset === "verified") {
    if (item.displayVerdict !== "VERIFIED_BUILD" && item.displayVerdict !== "PARTIAL_PROOF") {
      return false;
    }
  } else if (query.preset === "fair_holders") {
    if (item.holderScore === null || item.holderScore < 65) return false;
  } else if (query.preset === "hide_critical") {
    if (
      item.displayVerdict === "CRITICAL_RISK" ||
      item.displayVerdict === "CLAIM_CONTRADICTED" ||
      (item.holderScore !== null && item.holderScore < 45)
    ) {
      return false;
    }
  }
  return true;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const sortRaw = sp.get("sort")?.trim().toLowerCase();
  const sort: BuildCheckFeedQuery["sort"] =
    sortRaw === "asks" || sortRaw === "highest" || sortRaw === "critical"
      ? sortRaw
      : "latest";

  const presetRaw = sp.get("preset")?.trim().toLowerCase();
  const preset: BuildCheckFeedQuery["preset"] =
    presetRaw === "verified" ||
    presetRaw === "fair_holders" ||
    presetRaw === "hide_critical"
      ? presetRaw
      : "any";

  const limit = Math.max(1, Math.min(90, Number(sp.get("limit") || 30) || 30));
  const offset = Math.max(0, Number(sp.get("offset") || 0) || 0);

  const verdictRaw = sp.get("verdict")?.trim();
  const verdict =
    !verdictRaw || verdictRaw.toLowerCase() === "all"
      ? "all"
      : verdictRaw.toUpperCase();

  const query: BuildCheckFeedQuery = {
    q: sp.get("q")?.trim() || undefined,
    kind: sp.get("kind")?.trim().toLowerCase() || "all",
    chain: sp.get("chain")?.trim().toLowerCase() || "all",
    verdict,
    preset,
    sort,
    limit,
    offset,
  };

  const archived = await queryArchivedFeed(query);
  if (sp.get("source") === "archive") {
    return corsJson({
      ok: true, items: archived.items, total: archived.total, tally: archived.tally, limit, offset,
    }, { req, policy: "web", headers: { "Cache-Control": "no-store" } });
  }

  // The shared archive holds every report. Adding recent scans to it would count the same check twice.
  // Only a server without that archive falls back on them, so its feed is not empty.
  const recentScanned = archived.backend === "neon" ? [] : await listScannedTokens(40);
  const seenIds = new Set(archived.items.map((item) => item.id.toLowerCase()));
  const seenAddresses = new Set(
    archived.items
      .map((item) => item.address?.toLowerCase())
      .filter((addr): addr is string => Boolean(addr))
  );

  const supplemental = recentScanned
    .map(scannedTokenToFeedItem)
    .filter((item) => {
      if (seenIds.has(item.id.toLowerCase())) return false;
      if (item.address && seenAddresses.has(item.address.toLowerCase())) return false;
      return matchesFallbackFilters(item, query);
    });

  const merged =
    offset === 0
      ? [...archived.items, ...supplemental].slice(0, limit)
      : archived.items;

  const total = archived.total + supplemental.length;
  const tally = {
    totalReports: archived.tally.totalReports + supplemental.length,
    uniqueTargets: archived.tally.uniqueTargets + supplemental.length,
    last24h:
      archived.tally.last24h +
      supplemental.filter(
        (i) => Date.now() - Date.parse(i.createdAt) <= 24 * 60 * 60 * 1000
      ).length,
  };

  return corsJson(
    {
      ok: true,
      items: merged,
      total,
      tally,
      limit,
      offset,
    },
    {
      req,
      policy: "web",
      headers: { "Cache-Control": "no-store" },
    }
  );
}
