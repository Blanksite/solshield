"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Layers,
  Loader2,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import type {
  PulseChainKey,
  PulseColumnId,
  PulseRadarSnapshot,
  PulseTokenCard,
} from "@/lib/buildcheck/pulse-radar";
import { formatCompactUsd } from "@/lib/buildcheck/war-room-metrics";
import ThemeToggleButton from "@/components/ThemeToggleButton";

interface BuildCheckPulseClientProps {
  initialSnapshot: PulseRadarSnapshot;
}

interface QuickScanResult {
  loading?: boolean;
  riskScore?: number;
  classification?: "SAFE" | "CAUTION" | "CRITICAL";
  mintRevoked?: boolean;
  freezeRevoked?: boolean;
  top5Pct?: number;
  error?: string;
}

const CHAIN_PILLS: Array<{ id: PulseChainKey; label: string }> = [
  { id: "solana", label: "Solana" },
  { id: "robinhood", label: "Robinhood L2" },
  { id: "base", label: "Base" },
  { id: "ethereum", label: "Ethereum" },
  { id: "bsc", label: "BNB Chain" },
  { id: "arbitrum", label: "Arbitrum" },
  { id: "all", label: "All Chains" },
];

const COLUMNS: Array<{
  id: PulseColumnId;
  title: string;
  subtitle: string;
  accent: string;
}> = [
  {
    id: "new",
    title: "New Launches",
    subtitle: "Freshly indexed pools & early pairs",
    accent: "text-sky-300 border-sky-500/35 bg-sky-500/10",
  },
  {
    id: "final_stretch",
    title: "Final Stretch",
    subtitle: "Heating up · mid liquidity & momentum",
    accent: "text-amber-300 border-amber-500/35 bg-amber-500/10",
  },
  {
    id: "migrated",
    title: "Migrated / Deep",
    subtitle: "Graduated DEX liquidity & sustained volume",
    accent: "text-emerald-300 border-emerald-500/35 bg-emerald-500/10",
  },
];

function formatAge(ageMinutes: number | null): string {
  if (ageMinutes === null) return "—";
  if (ageMinutes < 60) return `${ageMinutes}m`;
  const h = Math.floor(ageMinutes / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function formatPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val > 0 ? "+" : ""}${val.toFixed(1)}%`;
}

export function BuildCheckPulseClient({
  initialSnapshot,
}: BuildCheckPulseClientProps) {
  const [chain, setChain] = useState<PulseChainKey>(initialSnapshot.chain);
  const [snapshot, setSnapshot] = useState<PulseRadarSnapshot>(initialSnapshot);
  const [query, setQuery] = useState("");
  const [hideThinLiq, setHideThinLiq] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [quickScans, setQuickScans] = useState<Record<string, QuickScanResult>>({});

  const loadSnapshot = useCallback(
    async (targetChain: PulseChainKey, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const res = await fetch(
          `/api/buildcheck/pulse?chain=${encodeURIComponent(targetChain)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean } & PulseRadarSnapshot;
        if (data.ok && data.columns) {
          setSnapshot(data);
        }
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadSnapshot(chain);
  }, [chain, loadSnapshot]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadSnapshot(chain, { silent: true });
    }, 15_000);
    return () => clearInterval(timer);
  }, [autoRefresh, chain, loadSnapshot]);

  async function runQuickRiskScan(card: PulseTokenCard) {
    if (card.chain !== "solana") return;
    setQuickScans((prev) => ({ ...prev, [card.id]: { loading: true } }));
    try {
      const res = await fetch("/api/scan-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mintAddress: card.address }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        report?: {
          riskScore: number;
          classification: "SAFE" | "CAUTION" | "CRITICAL";
          mintAuthority: string | null;
          freezeAuthority: string | null;
          top5Pct: number;
        };
      };
      if (!res.ok || !data.report) {
        setQuickScans((prev) => ({
          ...prev,
          [card.id]: { error: data.error || "Scan unavailable" },
        }));
        return;
      }
      setQuickScans((prev) => ({
        ...prev,
        [card.id]: {
          riskScore: data.report!.riskScore,
          classification: data.report!.classification,
          mintRevoked: data.report!.mintAuthority === null,
          freezeRevoked: data.report!.freezeAuthority === null,
          top5Pct: data.report!.top5Pct,
        },
      }));
    } catch {
      setQuickScans((prev) => ({
        ...prev,
        [card.id]: { error: "Quick scan failed" },
      }));
    }
  }

  const filteredColumns = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filterList = (list: PulseTokenCard[]) =>
      list.filter((card) => {
        if (hideThinLiq && (card.liqHealth === "LOW_LIQ" || card.liqHealth === "THIN_LIQ")) {
          return false;
        }
        if (!q) return true;
        return (
          card.symbol.toLowerCase().includes(q) ||
          card.name.toLowerCase().includes(q) ||
          card.address.toLowerCase().includes(q)
        );
      });

    return {
      new: filterList(snapshot.columns.new),
      final_stretch: filterList(snapshot.columns.final_stretch),
      migrated: filterList(snapshot.columns.migrated),
    };
  }, [snapshot, query, hideThinLiq]);

  return (
    <main className="solshield-subpage min-h-screen bg-[#07090F] text-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/buildcheck"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>BuildCheck</span>
            </Link>
            <span className="text-slate-700">/</span>
            <span className="text-xs font-mono uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5" />
              <span>Pulse Launch Radar</span>
            </span>
          </div>

          <nav className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <Link
              href="/buildcheck/feed"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>Audit Feed</span>
            </Link>
            <Link
              href="/buildcheck/deployers"
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 inline-flex items-center gap-1.5"
            >
              <Wallet className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>Deployers</span>
            </Link>
            <ThemeToggleButton />
          </nav>
        </div>

        {/* Header */}
        <header className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Radio className="w-5 h-5 text-emerald-400" />
              <span>BuildCheck Pulse — Live Launch &amp; Migration Radar</span>
            </h1>
            <p className="text-xs text-slate-400">
              Scout fresh launches, heating pairs, and graduated pools across Solana, Robinhood Chain L2, and major EVM networks — then launch a full forensic BuildCheck in one click.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs shrink-0">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                autoRefresh
                  ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-300"
                  : "bg-[#090B10] border-white/10 text-slate-400"
              }`}
            >
              {autoRefresh ? "Live · Every 15s" : "Auto-Refresh Paused"}
            </button>
            <button
              type="button"
              onClick={() => void loadSnapshot(chain)}
              className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-white/10 text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        {/* Chain & Filter Bar */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHAIN_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setChain(pill.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer transition-colors ${
                  chain === pill.id
                    ? "bg-[#2934FF]/25 border-[#2934FF]/60 text-white"
                    : "bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-white"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter ticker or CA..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0D1017] border border-white/[0.08] focus:border-[#2934FF]/60 outline-none text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setHideThinLiq((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer transition-colors ${
                hideThinLiq
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                  : "bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-white"
              }`}
            >
              Hide Thin/Low Liq
            </button>
          </div>
        </section>

        {/* 3-Column Radar Board */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {COLUMNS.map((col) => {
            const list = filteredColumns[col.id];
            return (
              <div
                key={col.id}
                data-testid={`pulse-column-${col.id}`}
                className="rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-hidden flex flex-col"
              >
                <div className="px-4 py-3 border-b border-white/[0.07] bg-[#090B10] flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">{col.title}</h2>
                    <p className="text-[11px] text-slate-500">{col.subtitle}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-mono tabular-nums border ${col.accent}`}
                  >
                    {list.length}
                  </span>
                </div>

                <div className="divide-y divide-white/[0.05] max-h-[75vh] overflow-y-auto">
                  {list.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 font-mono">
                      No pools currently in this column for {chain}.
                    </div>
                  ) : (
                    list.map((card) => {
                      const qScan = quickScans[card.id];
                      const txTotal = (card.buys1h ?? 0) + (card.sells1h ?? 0);
                      const buyShare =
                        txTotal > 0 ? Math.round(((card.buys1h ?? 0) / txTotal) * 100) : null;
                      return (
                        <article
                          key={card.id}
                          className="p-3.5 space-y-2.5 hover:bg-white/[0.02] transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {card.imageUrl ? (
                                <img
                                  src={card.imageUrl}
                                  alt={card.symbol}
                                  className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0 bg-[#07090F]"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg border border-white/10 bg-[#12162A] flex items-center justify-center font-mono text-[10px] font-bold text-[#93C5FD] shrink-0">
                                  {card.symbol.slice(0, 3).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-sm text-white truncate">
                                    ${card.symbol.replace(/^\$/, "")}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                    {formatAge(card.ageMinutes)}
                                  </span>
                                  <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[9px] font-mono uppercase text-slate-400 shrink-0">
                                    {card.chain}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {card.name}
                                </div>
                              </div>
                            </div>

                            <div className="text-right font-mono shrink-0">
                              <div className="text-xs font-semibold text-white tabular-nums">
                                {formatCompactUsd(card.marketCapUsd)}
                              </div>
                              <div
                                className={`text-[10px] tabular-nums ${
                                  card.momentum === "PUMPING"
                                    ? "text-emerald-400"
                                    : card.momentum === "FALLING"
                                      ? "text-rose-400"
                                      : "text-slate-400"
                                }`}
                              >
                                {card.priceChange5m !== null
                                  ? `5m ${formatPct(card.priceChange5m)}`
                                  : `1h ${formatPct(card.priceChange1h)}`}
                              </div>
                            </div>
                          </div>

                          {/* Metrics + Badges */}
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-300 tabular-nums">
                              Liq {formatCompactUsd(card.liquidityUsd)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-300 tabular-nums">
                              1h Vol {formatCompactUsd(card.volume1hUsd)}
                            </span>
                            {buyShare !== null && (
                              <span
                                className={`px-1.5 py-0.5 rounded bg-white/[0.04] tabular-nums ${
                                  buyShare >= 55
                                    ? "text-emerald-300"
                                    : buyShare <= 40
                                      ? "text-rose-300"
                                      : "text-slate-300"
                                }`}
                              >
                                {buyShare}% buys
                              </span>
                            )}
                            {card.liqHealth === "LOW_LIQ" && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300">
                                LOW LIQ
                              </span>
                            )}
                            {card.liqHealth === "THIN_LIQ" && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                                THIN LIQ
                              </span>
                            )}
                            {card.momentum === "PUMPING" && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 inline-flex items-center gap-0.5">
                                <Flame className="w-2.5 h-2.5" />
                                PUMPING
                              </span>
                            )}
                          </div>

                          {/* Archived BuildCheck Badge (if already audited) */}
                          {card.existingAudit && (
                            <Link
                              href={card.existingAudit.seoPath}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#2934FF]/12 border border-[#2934FF]/35 text-[11px] font-mono hover:bg-[#2934FF]/20 transition-colors"
                            >
                              <span className="inline-flex items-center gap-1 text-[#BFD0FF]">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>{card.existingAudit.displayLabel}</span>
                              </span>
                              <span className="text-slate-300 tabular-nums">
                                Build {card.existingAudit.buildScore}/100 ↗
                              </span>
                            </Link>
                          )}

                          {/* On-demand Quick Scan result */}
                          {qScan && !qScan.loading && (
                            <div className="px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-white/[0.08] font-mono text-[10px] flex flex-wrap items-center justify-between gap-2">
                              {qScan.error ? (
                                <span className="text-rose-400">{qScan.error}</span>
                              ) : (
                                <>
                                  <span
                                    className={
                                      qScan.classification === "CRITICAL"
                                        ? "text-rose-400 font-semibold"
                                        : qScan.classification === "CAUTION"
                                          ? "text-amber-300"
                                          : "text-emerald-300"
                                    }
                                  >
                                    {qScan.classification} (Risk {qScan.riskScore}/100)
                                  </span>
                                  <span className="text-slate-400">
                                    Mint: {qScan.mintRevoked ? "OK" : "ACTIVE"} · Freeze:{" "}
                                    {qScan.freezeRevoked ? "OK" : "ACTIVE"} · Top5:{" "}
                                    {qScan.top5Pct}%
                                  </span>
                                </>
                              )}
                            </div>
                          )}

                          {/* Actions */}
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/buildcheck?target=${encodeURIComponent(card.address)}`}
                                className="px-2.5 py-1 rounded-md bg-[#2934FF] hover:bg-[#1E28E6] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                              >
                                <span>BuildCheck</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </Link>
                              {card.chain === "solana" && (
                                <button
                                  type="button"
                                  disabled={qScan?.loading}
                                  onClick={() => void runQuickRiskScan(card)}
                                  className="px-2 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[11px] font-mono text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  {qScan?.loading ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Zap className="w-3 h-3 text-amber-300" />
                                  )}
                                  <span>Fast Risk</span>
                                </button>
                              )}
                            </div>

                            {card.pairUrl && (
                              <a
                                href={card.pairUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] font-mono text-slate-500 hover:text-slate-300 inline-flex items-center gap-0.5"
                              >
                                <span>Pool</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </section>

        <footer className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-slate-500" />
            <span>
              Market pools sourced from {snapshot.sources.join(", ")}. Always run a full BuildCheck before interacting.
            </span>
          </span>
          <span>Updated {new Date(snapshot.updatedAt).toUTCString()}</span>
        </footer>
      </div>
    </main>
  );
}
