"use client";

import { BuildEvidence, useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  LayoutGrid,
  List,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from "lucide-react";
import type {
  BuildCheckFeedItem,
  BuildCheckFeedTally,
} from "@/lib/buildcheck/archive-store";
import { formatRelativeTime } from "@/lib/buildcheck/war-room-metrics";
import { LanguageSelect, useSiteLanguage } from "@/components/SiteLanguage";
import { pageCopy } from "@/lib/buildcheck/page-copy";
import ThemeToggleButton from "@/components/ThemeToggleButton";

interface BuildCheckFeedClientProps {
  initialItems: BuildCheckFeedItem[];
  initialTotal: number;
  initialTally: BuildCheckFeedTally;
}

const VERDICT_BADGE_STYLES: Record<string, string> = {
  VERIFIED_BUILD: "bg-emerald-500/12 text-emerald-300 border-emerald-500/35",
  PARTIAL_PROOF: "bg-sky-500/12 text-sky-300 border-sky-500/35",
  UNPROVEN_HYPE: "bg-amber-500/12 text-amber-300 border-amber-500/35",
  INSUFFICIENT_EVIDENCE: "bg-white/[0.05] text-slate-300 border-white/15",
  CLAIM_CONTRADICTED: "bg-rose-500/12 text-rose-300 border-rose-500/35",
  CRITICAL_RISK: "bg-rose-500/20 text-rose-200 border-rose-500/50",
};

const SORT_TABS = [
  { id: "latest", label: "latestScans" },
  { id: "asks", label: "mostChecked" },
  { id: "highest", label: "highest" },
  { id: "critical", label: "criticalSort" },
] as const;

const PRESETS = [
  { id: "any", label: "any" },
  { id: "verified", label: "partial" },
  { id: "fair_holders", label: "fair" },
  { id: "hide_critical", label: "hideCritical" },
] as const;

export function BuildCheckFeedClient({
  initialItems,
  initialTotal,
  initialTally,
}: BuildCheckFeedClientProps) {
  const { bt, locale } = useBuildText();
  const { lang } = useSiteLanguage();
  const copy = pageCopy[lang];
  const [items, setItems] = useState<BuildCheckFeedItem[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [tally, setTally] = useState<BuildCheckFeedTally>(initialTally);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [chain, setChain] = useState("all");
  const [verdict, setVerdict] = useState("all");
  const [preset, setPreset] = useState<"any" | "verified" | "fair_holders" | "hide_critical">("any");
  const [sort, setSort] = useState<"latest" | "asks" | "highest" | "critical">("latest");
  const [view, setView] = useState<"table" | "cards">("table");
  const [limit, setLimit] = useState(30);
  const [loading, setLoading] = useState(false);

  const fetchFeed = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const params = new URLSearchParams({
          sort,
          kind,
          chain,
          verdict,
          preset,
          limit: String(limit),
        });
        if (q.trim()) params.set("q", q.trim());
        const res = await fetch(`/api/buildcheck/feed?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok: boolean;
          items?: BuildCheckFeedItem[];
          total?: number;
          tally?: BuildCheckFeedTally;
        };
        if (data.ok && Array.isArray(data.items)) {
          setItems(data.items);
          setTotal(data.total ?? data.items.length);
          if (data.tally) setTally(data.tally);
        }
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [q, kind, chain, verdict, preset, sort, limit]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchFeed();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchFeed]);

  // Auto-poll every 20s when on Latest with no active text query
  useEffect(() => {
    if (sort !== "latest" || q.trim()) return;
    const interval = setInterval(() => {
      void fetchFeed({ silent: true });
    }, 20_000);
    return () => clearInterval(interval);
  }, [sort, q, fetchFeed]);

  return (
    <main className="solshield-subpage min-h-screen bg-[#07090F] text-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/buildcheck"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>BuildCheck</span>
            </Link>
            <span className="text-slate-700">/</span>
            <span className="text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
              {copy.publicFeed}
            </span>
          </div>

          <nav className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <Link
              href="/buildcheck"
              className="px-3 py-1.5 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white font-semibold transition-colors"
            >
              {copy.newCheck}
            </Link>
            <Link
              href="/buildcheck/pulse"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
              <span>{copy.pulse}</span>
            </Link>
            <Link
              href="/buildcheck/deployers"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Wallet className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>{copy.deployers}</span>
            </Link>
            <LanguageSelect />
            <ThemeToggleButton />
          </nav>
        </div>

        {/* Hero & Live Tally */}
        <header className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-[#93C5FD]">
              <ShieldCheck className="w-4 h-4" />
              <span>{copy.ledger}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {copy.feedTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              {copy.feedLead}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-xs shrink-0">
            <div className="px-3 py-2 rounded-lg bg-[#090B10] border border-white/[0.07]">
              <div className="text-[10px] uppercase text-slate-500">{copy.archived}</div>
              <div className="text-base font-bold text-white tabular-nums">
                {tally.totalReports.toLocaleString(locale)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-[#090B10] border border-white/[0.07]">
              <div className="text-[10px] uppercase text-slate-500">{copy.unique}</div>
              <div className="text-base font-bold text-[#93C5FD] tabular-nums">
                {tally.uniqueTargets.toLocaleString(locale)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-[#090B10] border border-white/[0.07]">
              <div className="text-[10px] uppercase text-slate-500">{copy.lastDay}</div>
              <div className="text-base font-bold text-emerald-400 tabular-nums">
                {tally.last24h.toLocaleString(locale)}
              </div>
            </div>
          </div>
        </header>

        {/* Controls */}
        <section className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Sort Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              {SORT_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSort(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border ${
                    sort === tab.id
                      ? "bg-[#2934FF]/20 border-[#2934FF]/50 text-white"
                      : "bg-[#090B10] border-white/[0.07] text-slate-400 hover:text-white"
                  }`}
                >
                  {copy[tab.label]}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchFeed()}
                className="px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] text-xs font-mono text-slate-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>{copy.refresh}</span>
              </button>
              <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#090B10] p-0.5">
                <button
                  type="button"
                  onClick={() => setView("table")}
                  aria-label={copy.table}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    view === "table" ? "bg-[#2934FF]/30 text-white" : "text-slate-400"
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setView("cards")}
                  aria-label={copy.cards}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    view === "cards" ? "bg-[#2934FF]/30 text-white" : "text-slate-400"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Filters Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={copy.search}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] focus:border-[#2934FF]/60 outline-none text-xs text-slate-100 placeholder:text-slate-500 font-mono"
              />
            </div>

            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              aria-label={copy.kind}
              className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] text-xs font-mono text-slate-200 outline-none"
            >
              <option value="all">{copy.allTypes}</option>
              <option value="token">{copy.tokens}</option>
              <option value="github_repo">{copy.repos}</option>
              <option value="website">{copy.sites}</option>
              <option value="x">{copy.xposts}</option>
            </select>

            <select
              value={chain}
              onChange={(e) => setChain(e.target.value)}
              aria-label={copy.filterChain}
              className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] text-xs font-mono text-slate-200 outline-none"
            >
              <option value="all">{copy.allChains}</option>
              <option value="solana">Solana</option>
              <option value="robinhood">Robinhood Chain L2</option>
              <option value="base">Base</option>
              <option value="ethereum">Ethereum</option>
              <option value="bsc">BNB Chain</option>
              <option value="arbitrum">Arbitrum</option>
              <option value="offchain">{copy.off}</option>
            </select>

            <select
              value={verdict}
              onChange={(e) => setVerdict(e.target.value)}
              aria-label={copy.verdictFilter}
              className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] text-xs font-mono text-slate-200 outline-none"
            >
              <option value="all">{copy.allVerdicts}</option>
              <option value="VERIFIED_BUILD">{bt("VERIFIED BUILD")}</option>
              <option value="PARTIAL_PROOF">{bt("PARTIAL PROOF")}</option>
              <option value="UNPROVEN_HYPE">{bt("UNPROVEN HYPE")}</option>
              <option value="INSUFFICIENT_EVIDENCE">{bt("INSUFFICIENT EVIDENCE")}</option>
              <option value="CLAIM_CONTRADICTED">{bt("CLAIM CONTRADICTED")}</option>
              <option value="CRITICAL_RISK">{bt("CRITICAL RISK")}</option>
            </select>
          </div>

          {/* Quick Read Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1">
              {copy.quick}
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-mono border cursor-pointer transition-colors ${
                  preset === p.id
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-[#090B10] border-white/[0.07] text-slate-400 hover:text-slate-200"
                }`}
              >
                {copy[p.label]}
              </button>
            ))}
          </div>
        </section>

        {/* Results */}
        {items.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-10 text-center space-y-3">
            <Activity className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm text-slate-300 font-medium">
              {copy.feedEmpty}
            </p>
            <p className="text-xs text-slate-500">
              {copy.feedHint}
            </p>
            <Link
              href="/buildcheck"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold"
            >
              <span>{copy.first}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        ) : view === "table" ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#090B10] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">{copy.target}</th>
                  <th className="py-3 px-3">{copy.verdict}</th>
                  <th className="py-3 px-3 text-right">{bt("Build")}</th>
                  <th className="py-3 px-3 text-right">{copy.holders}</th>
                  <th className="py-3 px-3 text-right">{bt("1-Clip")}</th>
                  <th className="py-3 px-4">{copy.summary}</th>
                  <th className="py-3 px-3 text-right">{copy.asks}</th>
                  <th className="py-3 px-4 text-right">{copy.age}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {items.map((item) => {
                  const badgeStyle =
                    VERDICT_BADGE_STYLES[item.displayVerdict] ||
                    VERDICT_BADGE_STYLES.UNPROVEN_HYPE;
                  const title =
                    item.symbol
                      ? `$${item.symbol.replace(/^\$/, "")}`
                      : item.name || item.address || item.id;
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-white/[0.025] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <Link
                          href={item.seoPath}
                          className="group block space-y-0.5 max-w-[220px]"
                        >
                          <div className="font-semibold text-white group-hover:text-[#93C5FD] truncate flex items-center gap-1.5">
                            <span className="truncate">{bt(title)}</span>
                            <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[9px] font-mono uppercase text-slate-400 shrink-0">
                              {item.chain}
                            </span>
                          </div>
                          {item.address && (
                            <div className="font-mono text-[10px] text-slate-500 truncate">
                              {item.address}
                            </div>
                          )}
                        </Link>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${badgeStyle}`}
                        >
                          {bt(item.displayLabel)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200">
                        {item.buildScore}/100
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-300">
                        {item.holderScore !== null ? `${item.holderScore}/100` : "—"}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {item.oneClipWorstDropPct !== null ? (
                          <span
                            className={
                              item.oneClipWorstDropPct >= 50
                                ? "text-rose-400"
                                : item.oneClipWorstDropPct >= 20
                                  ? "text-amber-300"
                                  : "text-emerald-400"
                            }
                          >
                            -{item.oneClipWorstDropPct}%
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <Link
                          href={item.seoPath}
                          className="text-slate-300 hover:text-white line-clamp-2"
                        >
                          <BuildEvidence text={item.headline} />
                        </Link>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400">
                        {item.asksCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-400 whitespace-nowrap" suppressHydrationWarning>
                        {formatRelativeTime(item.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => {
              const badgeStyle =
                VERDICT_BADGE_STYLES[item.displayVerdict] ||
                VERDICT_BADGE_STYLES.UNPROVEN_HYPE;
              const title = item.symbol
                ? `$${item.symbol.replace(/^\$/, "")}`
                : item.name || item.address || item.id;
              return (
                <Link
                  key={item.id}
                  href={item.seoPath}
                  className="rounded-xl border border-white/[0.08] hover:border-[#2934FF]/50 bg-[#0D1017] overflow-hidden flex flex-col justify-between transition-colors"
                >
                  {item.coverScreenshotPath && (
                    <div className="aspect-video w-full bg-[#07090F] overflow-hidden border-b border-white/[0.06]">
                      <img
                        src={item.coverScreenshotPath}
                        alt={title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="p-4 space-y-2.5 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{bt(title)}</div>
                        <div className="font-mono text-[10px] uppercase text-slate-500">
                          {item.chain} · {item.targetKind.replace("_", " ")}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border shrink-0 ${badgeStyle}`}
                      >
                        {bt(item.displayLabel)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 line-clamp-2"><BuildEvidence text={item.headline} /></p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] font-mono text-[11px] text-slate-400">
                      <span>{bt("Build ")}<strong className="text-white">{item.buildScore}</strong>
                        {item.holderScore !== null && (
                          <>
                            {" "}{bt("· Holders ")}<strong className="text-white">{item.holderScore}</strong>
                          </>
                        )}
                      </span>
                      {item.oneClipWorstDropPct !== null && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <TrendingDown className="w-3 h-3" />-{item.oneClipWorstDropPct}%
                        </span>
                      )}
                      <span suppressHydrationWarning>{formatRelativeTime(item.createdAt)}</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Show More */}
        {items.length < total && limit < 90 && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setLimit((prev) => Math.min(90, prev + 30))}
              className="px-5 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] border border-white/12 text-xs font-mono text-slate-200 cursor-pointer transition-colors"
            >
              {copy.more}{items.length} / {total})
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
