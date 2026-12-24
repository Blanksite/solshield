"use client";

import { BuildEvidence, useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React from "react";
import Link from "next/link";
import { Flame, Layers, ShieldAlert, ShieldCheck, TrendingDown, Wallet } from "lucide-react";
import type { BuildCheckReport } from "../../lib/buildcheck/types";
import {
  claimSummary,
  primaryClaim,
  resolveDisplayVerdict,
  type DisplayVerdictTone,
} from "../../lib/buildcheck/report-presentation";
import {
  computeCombinedBuildHolderScore,
  computeDualAxisSummary,
  computeOneClipDumpImpact,
  formatCompactUsd,
  type AxisTone,
} from "../../lib/buildcheck/war-room-metrics";

function toneStyles(tone: AxisTone | DisplayVerdictTone): {
  pill: string;
  bar: string;
  text: string;
} {
  switch (tone) {
    case "emerald":
      return {
        pill: "bg-emerald-500/12 text-emerald-300 border-emerald-500/35",
        bar: "bg-emerald-400",
        text: "text-emerald-400",
      };
    case "sky":
      return {
        pill: "bg-sky-500/12 text-sky-300 border-sky-500/35",
        bar: "bg-sky-400",
        text: "text-sky-300",
      };
    case "amber":
      return {
        pill: "bg-amber-500/12 text-amber-300 border-amber-500/35",
        bar: "bg-amber-400",
        text: "text-amber-300",
      };
    case "rose":
      return {
        pill: "bg-rose-500/12 text-rose-300 border-rose-500/35",
        bar: "bg-rose-400",
        text: "text-rose-400",
      };
    default:
      return {
        pill: "bg-white/[0.05] text-slate-300 border-white/15",
        bar: "bg-slate-500",
        text: "text-slate-300",
      };
  }
}

export function WarRoomDualAxisStrip({ report }: { report: BuildCheckReport }) {
  const { bt, locale } = useBuildText();
  const { buildIntegrity, holderPosture, deployerRecord } =
    computeDualAxisSummary(report);
  const displayVerdict = resolveDisplayVerdict(report);
  const combinedScore = computeCombinedBuildHolderScore(report);
  const oneClip = computeOneClipDumpImpact(report);
  const keyFinding = primaryClaim(report);
  const primaryReadText = keyFinding
    ? claimSummary(keyFinding)
    : report.contradictionCallout || report.headline;

  const displayTone = toneStyles(displayVerdict.tone);
  const buildTone = toneStyles(buildIntegrity.tone);
  const holderTone = toneStyles(holderPosture.tone);
  const devTone = deployerRecord ? toneStyles(deployerRecord.tone) : null;
  const dumpTone = oneClip
    ? toneStyles(
        oneClip.worstStatus === "flag"
          ? "rose"
          : oneClip.worstStatus === "watch"
            ? "amber"
            : "emerald"
      )
    : null;

  return (
    <div
      data-testid="dual-axis-profile"
      className="border-b border-white/[0.06] bg-[#0B0E14] divide-y divide-white/[0.06]"
    >
      {/* 3-Second Readability Strip. Skipped when it would only repeat the banner above. */}
      {(combinedScore !== null || oneClip || !keyFinding) && <div
        data-testid="three-second-summary"
        className="px-5 py-3 bg-[#090C14] flex flex-col gap-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold uppercase tracking-wider border ${displayTone.pill}`}
            >
              {bt(displayVerdict.label)}
            </span>
            {combinedScore !== null && (
              <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/10 font-mono tabular-nums text-[11px] text-slate-200">{bt("Combined")}{" "}
                <strong className={displayTone.text}>{combinedScore}/100</strong>
                <span className="text-slate-500"> (50/50)</span>
              </span>
            )}
          </div>

          {oneClip && dumpTone && (
            <div
              data-testid="one-clip-dump-impact"
              title={oneClip.scenarios
                .map(
                  (s) =>
                    `${s.label} (${s.holdPct}%, ${formatCompactUsd(s.sellUsd, locale)}): -${s.dropPct}%`
                )
                .join(" · ")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-mono tabular-nums ${dumpTone.pill}`}
            >
              <TrendingDown className="w-3.5 h-3.5 shrink-0" />
              <span>{bt("1-Clip Dump: ")}<strong>-{oneClip.worstDropPct}%</strong>{" "}
                <span className="opacity-80">
                  ({oneClip.worstLabel} {oneClip.scenarios[0].holdPct}%)
                </span>
              </span>
            </div>
          )}
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          <BuildEvidence text={primaryReadText} />
        </p>

        {oneClip && oneClip.scenarios.length > 1 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-slate-400">
            <span className="text-slate-500 uppercase tracking-wider">{bt("AMM impact vs ")}{formatCompactUsd(oneClip.liquidityUsd, locale)}{bt(" liq:")}</span>
            {oneClip.scenarios.slice(0, 3).map((s) => (
              <span key={s.label} className="tabular-nums">
                {bt(s.label)} ({s.holdPct}%):{" "}
                <strong
                  className={
                    s.status === "flag"
                      ? "text-rose-400"
                      : s.status === "watch"
                        ? "text-amber-300"
                        : "text-emerald-400"
                  }
                >
                  -{s.dropPct}%
                </strong>
              </span>
            ))}
          </div>
        )}
      </div>}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]">
        {/* Axis 1: Product / Build Integrity */}
        <div className="px-5 py-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-3.5 h-3.5 text-[#84A7FF] shrink-0" />
              <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-300">{bt("Build Evidence Profile")}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${buildTone.pill}`}
              >
                {bt(buildIntegrity.label)}
              </span>
              <span className={`font-mono tabular-nums text-sm font-bold ${buildTone.text}`}>
                {buildIntegrity.score ?? bt("Not scored")}
                {buildIntegrity.score !== null && <span className="text-[11px] font-normal text-slate-500">/100</span>}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${buildTone.bar}`}
                style={{ width: `${buildIntegrity.score ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
              <span>{bt("Vaporware Risk")}</span>
              <span>{bt("Mixed Evidence")}</span>
              <span>{bt("Verified Build")}</span>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-400">
            <BuildEvidence text={buildIntegrity.breakdown} />
          </div>
        </div>

        {/* Axis 2: Holder & Chain Hygiene */}
        <div className="px-5 py-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {holderPosture.tone === "rose" ? (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[#84A7FF] shrink-0" />
              )}
              <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-300">{bt("Holder & Chain Hygiene")}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${holderTone.pill}`}
              >
                {bt(holderPosture.label)}
              </span>
              <span className={`font-mono tabular-nums text-sm font-bold ${holderTone.text}`}>
                {holderPosture.score !== null ? holderPosture.score : bt("N/A")}
                {holderPosture.score !== null && (
                  <span className="text-[11px] font-normal text-slate-500">/100</span>
                )}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${holderTone.bar}`}
                style={{ width: `${holderPosture.score ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
              <span>{bt("Elevated Exposure")}</span>
              <span>{bt("Watchlist")}</span>
              <span>{bt("Clean Posture")}</span>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-400">
            <BuildEvidence text={holderPosture.breakdown} />
          </div>
        </div>
      </div>

      {/* Deployer Track Record Strip */}
      {deployerRecord && devTone && (
        <div
          data-testid="deployer-track-record"
          className="px-5 py-2.5 bg-[#090B10] flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-400">
              <Wallet className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>{bt("Deployer Track Record")}</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${devTone.pill}`}
            >
              {bt(deployerRecord.label)}
            </span>
            {deployerRecord.devAddress && (
              <>
                <a
                  href={`https://solscan.io/account/${deployerRecord.devAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[11px] text-[#84A7FF] hover:text-white transition-colors"
                >
                  {deployerRecord.devAddress.slice(0, 5)}…
                  {deployerRecord.devAddress.slice(-4)}
                </a>
                <Link
                  href={`/dev-lineage?wallet=${encodeURIComponent(deployerRecord.devAddress)}`}
                  className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 font-mono text-[10px] text-slate-300 hover:text-white transition-colors"
                >{bt("Trace Lineage ↗")}</Link>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
            <span className="text-slate-300">
              {deployerRecord.priorMintsCount}{" "}
              <span className="text-slate-500">
                {deployerRecord.priorMintsCount === 1 ? bt("mint") : bt("mints")}
              </span>
            </span>
            <span
              className={
                deployerRecord.alertCount > 0 ? "text-rose-400 font-semibold" : "text-slate-300"
              }
            >
              {deployerRecord.alertCount}{" "}
              <span className="font-normal text-slate-500">
                {deployerRecord.alertCount === 1 ? bt("alert") : bt("alerts")}
              </span>
            </span>
            {deployerRecord.burnsCount > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Flame className="w-3 h-3" />
                <span>
                  {deployerRecord.burnsCount}{" "}
                  {deployerRecord.burnsCount === 1 ? bt("burn") : bt("burns")}
                </span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
