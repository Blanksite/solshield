import type { SiteLanguage } from "@/lib/site-language";
import { chatCopy } from "./chat-copy";
import {
  claimSummary,
  holderReceipt,
  primaryClaim,
  resolveDisplayVerdict,
  shownBuildScoreText,
} from "./report-presentation";
import {
  computeCombinedBuildHolderScore,
  computeDualAxisSummary,
  computeOneClipDumpImpact,
  formatCompactUsd,
} from "./war-room-metrics";
import type { BuildCheckReport } from "./types";

export interface BuildCheckChatMessage {
  role: "user" | "assistant";
  content: string;
}

const MAX_CONTEXT_CHARS = 6500;

function trimLine(text: string | null | undefined, max = 260): string {
  if (!text) return "";
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Serializes a BuildCheckReport into a compact, strictly factual grounding dossier
 * for the Ask BuildCheck Q&A endpoint without invoking external RPCs or Chromium.
 */
export function buildReportChatContext(report: BuildCheckReport): string {
  const display = resolveDisplayVerdict(report);
  const dual = computeDualAxisSummary(report);
  const combined = computeCombinedBuildHolderScore(report);
  const dump = computeOneClipDumpImpact(report);
  const lines: string[] = [];

  const targetLabel =
    report.chain?.deep?.metadata?.symbol ||
    report.chain?.tokenReport?.symbol ||
    report.github?.fullName ||
    report.domain?.registrableDomain ||
    report.target.rawInput;

  lines.push(`REPORT_ID: ${report.id}`);
  lines.push(`TARGET: ${trimLine(targetLabel, 120)} (kind=${report.target.kind})`);
  if (report.chain?.mintAddress) {
    lines.push(
      `CONTRACT: ${report.chain.mintAddress} (chain=${
        report.chain.evmSecurity?.networkName || report.chain.networkName || report.chain.chainFamily || "solana"
      })`
    );
  }
  lines.push(`OBSERVED_AT: ${report.createdAt}`);
  lines.push(
    `VERDICT: ${display.label} (legacy=${report.verdict}, buildScore=${shownBuildScoreText(report)}${
      dual.holderPosture.score !== null ? `, holderPosture=${dual.holderPosture.score}/100` : ""
    }${combined !== null ? `, combined=${combined}/100` : ""})`
  );
  lines.push(`HEADLINE: ${trimLine(report.headline, 240)}`);
  if (report.contradictionCallout) {
    lines.push(`CONTRADICTION: ${trimLine(report.contradictionCallout, 260)}`);
  }
  if (report.executiveSummary) {
    lines.push(`SUMMARY: ${trimLine(report.executiveSummary, 360)}`);
  }
  if (report.visionSummary) {
    lines.push(`VISION: ${trimLine(report.visionSummary, 280)}`);
  }

  const scores = report.componentScores;
  lines.push(
    `PILLAR_SCORES: code=${scores.codeProof ?? "N/A"}, chain=${scores.chainProof ?? "N/A"}, domain=${scores.domainProof ?? "N/A"}, holders=${scores.holdersProof ?? "N/A"}, claimAlignment=${scores.claimAlignment}`
  );

  if (report.evidenceCoverage) {
    lines.push(
      `COVERAGE: ${report.evidenceCoverage.observed}/4 sources · browser=${report.evidenceCoverage.browserLabel} · tokenRisk=${report.evidenceCoverage.tokenRiskLabel}${
        report.evidenceCoverage.missing.length
          ? ` · missing=${report.evidenceCoverage.missing.join(", ")}`
          : ""
      }`
    );
  }

  if (dump) {
    lines.push(
      `ONE_CLIP_DUMP_IMPACT (vs ${formatCompactUsd(dump.liquidityUsd)} liq, ${formatCompactUsd(dump.marketCapUsd)} mcap): ` +
        dump.scenarios
          .slice(0, 4)
          .map((s) => `${s.label} (${s.holdPct}% = ${formatCompactUsd(s.sellUsd)}) => -${s.dropPct}% [${s.status}]`)
          .join("; ")
    );
  }

  const receipt = holderReceipt(report);
  if (receipt) {
    lines.push(`HOLDER_SNAPSHOT: ${receipt}`);
  }

  if (report.claimsVsProof?.length) {
    lines.push("CLAIMS_VS_PROOF:");
    for (const row of report.claimsVsProof.slice(0, 8)) {
      lines.push(
        `- [${row.status}] ${trimLine(row.claim, 100)}: ${trimLine(row.evidence, 220)}${
          row.source?.label ? ` (source: ${row.source.label})` : ""
        }`
      );
    }
  }

  if (report.keyRedFlags?.length) {
    lines.push("RED_FLAGS:");
    for (const flag of report.keyRedFlags.slice(0, 8)) {
      lines.push(`- ${trimLine(flag, 200)}`);
    }
  }

  if (report.verifiedSignals?.length) {
    lines.push("VERIFIED_SIGNALS:");
    for (const sig of report.verifiedSignals.slice(0, 8)) {
      lines.push(`- ${trimLine(sig, 200)}`);
    }
  }

  if (report.github) {
    const g = report.github;
    lines.push(
      `GITHUB: ${g.fullName} (exists=${g.exists}, stars=${g.stars}, forks=${g.forks}, isFork=${g.isFork}, ageDays=${g.ageDays ?? "?"}, recentCommits=${g.recentCommitCount}, authors=${g.uniqueAuthorCount}, burstRatio=${g.burstCommitRatio}, manifest=${g.hasPackageManifest}, testsOrCi=${g.hasTestsOrCi})`
    );
    if (g.leanAudit?.detected) {
      const la = g.leanAudit;
      const aristotlePart = la.aristotleAudit?.detected
        ? ` · aristotle=${la.aristotleAudit.verifiedModuleCount}/${la.aristotleAudit.moduleCount}(${la.aristotleAudit.totalProvedProperties}p/${la.aristotleAudit.totalRefutedProperties}r)`
        : "";
      lines.push(
        `LEAN4_AUDIT: status=${la.status} · toolchain=${la.toolchain ?? "unknown"} · files=${la.inspectedFileCount}/${la.leanFileCount} · theorems=${la.theoremCount + la.lemmaCount} · sorry=${la.sorryCount + la.admitCount} · customAxioms=${la.customAxiomCount} · hygieneWarnings=${la.hygieneWarnings?.length ?? 0} · typedDsl=${Boolean(la.usesTypedDsl)} · certified=${Boolean(la.hasCertifyPipeline)} · leanCI=${la.hasLeanCiWorkflow}${aristotlePart} · linkage=${la.solanaLinkage.join(", ") || "general"}`
      );
    }
  }

  if (report.domain) {
    const d = report.domain;
    lines.push(
      `DOMAIN: ${d.registrableDomain} (status=${d.domainEval.status}, risk=${d.domainEval.riskLevel}/${d.domainEval.riskScore}, ageDays=${d.domainAgeDays ?? "?"})`
    );
  }

  if (report.chain?.tokenReport) {
    const t = report.chain.tokenReport;
    lines.push(
      `SOLANA_TOKEN: ${t.symbol || t.name || t.mintAddress} · program=${t.tokenProgram} · risk=${t.riskScore}/100 (${t.classification}) · mintAuth=${t.mintAuthority ? "ACTIVE" : "revoked"} · freezeAuth=${t.freezeAuthority ? "ACTIVE" : "revoked"} · top5=${t.top5Pct}% · top10=${t.top10Pct}%`
    );
  }

  if (report.chain?.evmSecurity) {
    const e = report.chain.evmSecurity;
    lines.push(
      `EVM_SECURITY: ${e.networkName} · verdict=${e.verdict} (${e.riskScore}/100) · honeypot=${e.honeypotStatus} · proxy=${e.isProxy} · verifiedSource=${e.verifiedSource} · buyTax=${e.buyTaxPct ?? "?"}% · sellTax=${e.sellTaxPct ?? "?"}%`
    );
  }

  const rh = report.robinhood ?? report.chain?.robinhood;
  if (rh) {
    lines.push(`ROBINHOOD: status=${rh.status} · listed=${rh.isListedOnRobinhood} · summary=${trimLine(rh.summary, 180)}`);
  }

  if (report.chain?.deep) {
    const { holders, devHistory, market, creatorFeeRoute, selling } = report.chain.deep;
    lines.push(
      `DEEP_HOLDERS: score=${holders.score}/100 (${holders.verdict}) · insiders=${holders.distribution.insidersPct}% · snipers=${holders.distribution.snipersPct}% · dev=${holders.distribution.devPct}% · burnedOrLocked=${holders.distribution.burnedOrLockedPct}% · clusters=${holders.clusters.length}`
    );
    if (holders.clusters.length > 0) {
      lines.push(
        `TOP_CLUSTERS: ${holders.clusters
          .slice(0, 3)
          .map((c) => `${c.label} (${c.kind}, ${c.combinedPct}%, ${c.wallets.length} wallets)`)
          .join("; ")}`
      );
    }
    if (devHistory.devAddress) {
      lines.push(
        `DEPLOYER: ${devHistory.devAddress} · holding=${devHistory.tokenHoldingPct}% · launched=${devHistory.coinsLaunchedCount} · flagged=${devHistory.flaggedCoinsCount}`
      );
    }
    if (market.marketCapUsd || market.liquidityUsd) {
      lines.push(
        `MARKET: mcap=${formatCompactUsd(market.marketCapUsd)} · liq=${formatCompactUsd(market.liquidityUsd)} · vol24h=${formatCompactUsd(market.volume24hUsd)} · chg1h=${market.priceChange1h ?? "?"}% · chg24h=${market.priceChange24h ?? "?"}%`
      );
    }
    if (creatorFeeRoute) {
      lines.push(
        `CREATOR_FEES: status=${creatorFeeRoute.status} · graduated=${creatorFeeRoute.graduated} · recipients=${creatorFeeRoute.recipients.length}`
      );
    }
    if (selling) {
      lines.push(
        `SELLING_SAMPLE: status=${selling.status} · venue=${selling.venue ?? "?"} · receipts=${selling.receipts.length}/${selling.inspected}`
      );
    }
  }

  if (report.stakingUsage) {
    lines.push(
      `STAKING: status=${report.stakingUsage.status} · ${trimLine(report.stakingUsage.detail, 180)}`
    );
  }

  if (report.escrowUsage) {
    lines.push(
      `ROBINHOOD_ESCROW: status=${report.escrowUsage.status} · jobs=${report.escrowUsage.jobs.length}`
    );
  }

  if (report.browser?.stops?.length) {
    lines.push(
      `BROWSER (${report.browser.mode}): ${report.browser.stops
        .slice(0, 4)
        .map(
          (s) =>
            `${s.stepLabel}: ${s.url} (status=${s.statusCode ?? "?"}, xhr=${s.xhrCount}, placeholder=${s.hasPlaceholderCopy})`
        )
        .join(" | ")}`
    );
  }

  return lines.join("\n").slice(0, MAX_CONTEXT_CHARS);
}

/**
 * Generates up to 4 contextual quick-ask prompts tailored to the active report.
 */
export function buildSuggestedQuestions(report: BuildCheckReport, lang: SiteLanguage = "en"): string[] {
  const t = chatCopy[lang];
  const prompts: string[] = [];
  if (report.contradictionCallout || report.claimsVsProof.some((c) => c.status === "CONTRADICTED")) {
    prompts.push(t.contraQ);
  }
  if (report.chain?.deep?.holders || report.chain?.tokenReport) {
    prompts.push(t.holderQ);
  }
  if (report.github) {
    prompts.push(t.repoQ);
  }
  if (report.browser?.stops?.length) {
    prompts.push(t.browserQ);
  }
  prompts.push(t.missingQ);
  return prompts.slice(0, 4);
}

/**
 * Provides a grounded, deterministic answer when Venice AI is unavailable
 * (no API key or transient error) so Ask BuildCheck never returns a dead end.
 */
export function buildDeterministicChatFallback(
  report: BuildCheckReport,
  question: string,
  lang: SiteLanguage = "en"
): string {
  const t = chatCopy[lang];
  const q = question.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const display = resolveDisplayVerdict(report);
  const dump = computeOneClipDumpImpact(report);
  const topClaim = primaryClaim(report);
  const parts: string[] = [];

  parts.push(
    `**${display.label}** (${shownBuildScoreText(report)}) — ${report.headline}`
  );

  if (/holder|dump|insider|\bdev\b|cabal|whale|sell|liq|impact|pemegang|penjualan|houder|verkoop|detenteur|vente/.test(q)) {
    const deep = report.chain?.deep;
    if (deep) {
      parts.push(
        `**${t.holders} · ${deep.holders.score}/100 (${deep.holders.verdict})**\n${t.insiders} ${deep.holders.distribution.insidersPct}% · ${t.snipers} ${deep.holders.distribution.snipersPct}% · ${t.dev} ${deep.holders.distribution.devPct}% · ${t.burned} ${deep.holders.distribution.burnedOrLockedPct}% · ${t.linked} ${deep.holders.clusters.length}.`
      );
    } else if (report.chain?.tokenReport) {
      const token = report.chain.tokenReport;
      parts.push(
        `**${t.risk} · ${token.riskScore}/100 (${token.classification})**\nTop 5 ${token.top5Pct}% · Top 10 ${token.top10Pct}% · ${t.mintAuth}: ${token.mintAuthority ? t.active : t.revoked} · ${t.freezeAuth}: ${token.freezeAuthority ? t.active : t.revoked}.`
      );
    } else {
      parts.push(t.noHolders);
    }
    if (dump) {
      parts.push(
        `**${t.impact}** · ${t.liquidity} ${formatCompactUsd(dump.liquidityUsd)} · ${t.worst} **-${dump.worstDropPct}%** (${dump.worstLabel}, ${dump.scenarios[0].holdPct}%).`
      );
    }
  } else if (/github|code|repo|commit|fork|open[- ]?source|depot/.test(q)) {
    if (report.github) {
      const g = report.github;
      parts.push(
        g.exists
          ? `**${g.fullName}** · ${t.stars}: ${g.stars} · ${t.commits}: ${g.recentCommitCount} · ${t.authors}: ${g.uniqueAuthorCount} · ${t.age}: ${g.ageDays ?? "?"} · Fork: ${g.isFork ? t.yes : t.no} · ${t.manifest}: ${g.hasPackageManifest ? t.yes : t.no} · Tests/CI: ${g.hasTestsOrCi ? t.yes : t.no} · ${t.burst}: ${g.burstCommitRatio}.`
          : `${t.repoFail} · **${g.fullName}**${g.error ? ` (${g.error})` : ""}.`
      );
    } else {
      parts.push(t.noRepo);
    }
  } else if (/contradict|red flag|risk|scam|larp|fake|kontradik|risiko|tegenstr|risico|risque|alerte/.test(q)) {
    if (report.contradictionCallout) {
      parts.push(`${t.contradiction}: ${report.contradictionCallout}`);
    }
    if (report.keyRedFlags.length > 0) {
      parts.push(
        `${t.flags}:\n${report.keyRedFlags.slice(0, 4).map((f) => `- ${f}`).join("\n")}`
      );
    } else {
      parts.push(t.noFlags);
    }
  } else if (/missing|upgrade|change|what.*need|browser|site|kurang|ontbre|manqu|navigateur/.test(q)) {
    if (report.evidenceCoverage?.missing.length) {
      parts.push(
        `${t.missing}: **${report.evidenceCoverage.missing.join(", ")}** (${t.mode}: ${report.evidenceCoverage.browserLabel}).`
      );
    }
    if (report.browser.stops.length > 0) {
      parts.push(
        `${t.stops}: ${report.browser.stops.length} · ${t.xhr}: ${report.browser.totalXhrObserved}. ${report.browser.stops
          .slice(0, 3)
          .map((s) => `${s.stepLabel} (${s.url})`)
          .join(", ")}.`
      );
    }
    const openClaims = report.claimsVsProof.filter(
      (c) => c.status === "UNVERIFIED" || c.status === "MIXED"
    );
    if (openClaims.length > 0) {
      parts.push(
        `${t.open}:\n${openClaims
          .slice(0, 3)
          .map((c) => `- ${c.claim}: ${c.evidence}`)
          .join("\n")}`
      );
    }
  } else {
    if (topClaim) {
      parts.push(`${t.claim}: ${claimSummary(topClaim)}`);
    }
    if (report.verifiedSignals.length > 0) {
      parts.push(
        `${t.signals}:\n${report.verifiedSignals.slice(0, 3).map((s) => `- ${s}`).join("\n")}`
      );
    }
    if (report.keyRedFlags.length > 0) {
      parts.push(
        `${t.flags}:\n${report.keyRedFlags.slice(0, 3).map((f) => `- ${f}`).join("\n")}`
      );
    }
  }

  parts.push(
    `_${t.footer}_`
  );
  return parts.join("\n\n");
}
