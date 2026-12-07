"use client";

import { useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  GitBranch,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { DeployerBoardEntry } from "@/lib/buildcheck/archive-store";
import { formatRelativeTime } from "@/lib/buildcheck/war-room-metrics";
import { LanguageSelect, useSiteLanguage } from "@/components/SiteLanguage";
import { pageCopy } from "@/lib/buildcheck/page-copy";
import ThemeToggleButton from "@/components/ThemeToggleButton";

interface BuildCheckDeployersClientProps {
  initialItems: DeployerBoardEntry[];
}

export function BuildCheckDeployersClient({
  initialItems,
}: BuildCheckDeployersClientProps) {
  const { bt } = useBuildText();
  const { lang } = useSiteLanguage();
  const copy = pageCopy[lang];
  const [items, setItems] = useState<DeployerBoardEntry[]>(initialItems);
  const [sort, setSort] = useState<"checked" | "verified" | "flagged">("checked");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/buildcheck/deployers?sort=${sort}&limit=50`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((data: { ok?: boolean; items?: DeployerBoardEntry[] }) => {
        if (active && data.ok && Array.isArray(data.items)) {
          setItems(data.items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sort]);

  return (
    <main className="solshield-subpage min-h-screen bg-[#07090F] text-slate-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/buildcheck/feed"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{copy.feed}</span>
            </Link>
            <span className="text-slate-700">/</span>
            <span className="text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
              {copy.leaderboard}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <Link
              href="/buildcheck/pulse"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
              <span>{copy.pulse}</span>
            </Link>
            <Link
              href="/dev-lineage"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>{copy.lineage}</span>
            </Link>
            <LanguageSelect />
            <ThemeToggleButton />
          </div>
        </div>

        <header className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-6 space-y-2">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-[#93C5FD]">
            <Wallet className="w-4 h-4" />
            <span>{copy.index}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            {copy.devTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
            {copy.devLead}
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "checked", label: copy.mostChecked },
              { id: "verified", label: copy.mostVerified },
              { id: "flagged", label: copy.mostFlagged },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSort(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer transition-colors ${
                sort === tab.id
                  ? "bg-[#2934FF]/20 border-[#2934FF]/50 text-white"
                  : "bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-white"
              }`}
            >
              {bt(tab.label)}
            </button>
          ))}
          {loading && (
            <span className="text-[11px] font-mono text-slate-500 ml-2">
              {copy.refreshing}
            </span>
          )}
        </div>

        {items.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-10 text-center space-y-3">
            <Wallet className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm text-slate-300">
              {copy.noDev}
            </p>
            <p className="text-xs text-slate-500">
              {copy.howDev}
            </p>
            <Link
              href="/buildcheck"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold"
            >
              <span>{copy.auditToken}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#090B10] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">{copy.deployerWallet}</th>
                  <th className="py-3 px-4">{copy.record}</th>
                  <th className="py-3 px-3 text-right">{copy.verified}</th>
                  <th className="py-3 px-3 text-right">{copy.flagged}</th>
                  <th className="py-3 px-3 text-right">{copy.checked}</th>
                  <th className="py-3 px-4">{copy.latest}</th>
                  <th className="py-3 px-4 text-right">{copy.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {items.map((dev, idx) => {
                  const verifiedPct =
                    dev.checkedCount > 0
                      ? Math.round((dev.verifiedCount / dev.checkedCount) * 100)
                      : 0;
                  const flaggedPct =
                    dev.checkedCount > 0
                      ? Math.round((dev.flaggedCount / dev.checkedCount) * 100)
                      : 0;
                  return (
                    <tr
                      key={dev.address}
                      className="hover:bg-white/[0.025] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono text-slate-200">
                          {dev.address.slice(0, 6)}…{dev.address.slice(-6)}
                        </div>
                        <div className="text-[10px] font-mono uppercase text-slate-500" suppressHydrationWarning>
                          {dev.chain} · {formatRelativeTime(dev.lastSeenAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 min-w-[140px]">
                        <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden flex">
                          {verifiedPct > 0 && (
                            <div
                              className="bg-emerald-400 h-full"
                              style={{ width: `${verifiedPct}%` }}
                            />
                          )}
                          {flaggedPct > 0 && (
                            <div
                              className="bg-rose-500 h-full"
                              style={{ width: `${flaggedPct}%` }}
                            />
                          )}
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-slate-400 flex items-center gap-2">
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            <ShieldCheck className="w-3 h-3" />
                            {verifiedPct}%
                          </span>
                          {flaggedPct > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-rose-400">
                              <ShieldAlert className="w-3 h-3" />
                              {flaggedPct}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-300">
                        {dev.verifiedCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-300">
                        {dev.flaggedCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-white font-semibold">
                        {dev.checkedCount}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {dev.latestReportId ? (
                          <Link
                            href={`/buildcheck/c/${encodeURIComponent(dev.latestReportId)}`}
                            className="text-[#93C5FD] hover:text-white"
                          >
                            {dev.latestSymbol
                              ? `$${dev.latestSymbol.replace(/^\$/, "")}`
                              : dev.latestMint?.slice(0, 8) || dev.latestReportId}
                          </Link>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Link
                          href={`/dev-lineage?wallet=${encodeURIComponent(dev.address)}`}
                          className="px-2.5 py-1 rounded-md bg-[#2934FF]/15 hover:bg-[#2934FF]/30 border border-[#2934FF]/40 text-[#BFD0FF] font-mono text-[11px] inline-flex items-center gap-1 transition-colors"
                        >
                          <GitBranch className="w-3 h-3" />
                          <span>{copy.trace}</span>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
