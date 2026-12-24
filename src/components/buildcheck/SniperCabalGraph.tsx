"use client";

import { BuildEvidence } from "@/components/buildcheck/BuildTechnicalText";
import { useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Network,
  Plus,
  ShieldAlert,
} from "lucide-react";
import type {
  HolderClusterNode,
  HoldersDeepAnalysis,
} from "@/lib/buildcheck/types";
import {
  addOrUpdateLocalWatchedWallet,
  getWatchedWalletExplorerUrl,
  makeWatchedWalletId,
  readLocalWatchedWallets,
  removeLocalWatchedWallet,
  WATCHLIST_CHANGED_EVENT,
  type WatchWalletChain,
} from "@/lib/wallet-watch-client";

interface SniperCabalGraphProps {
  mintAddress: string;
  symbol?: string | null;
  networkName?: string | null;
  holders: HoldersDeepAnalysis;
  onOpenWalletsToWatch?: () => void;
}

const ROLE_COLORS: Record<
  HolderClusterNode["role"],
  { fill: string; stroke: string; badge: string; label: string }
> = {
  cabal: {
    fill: "rgba(239, 68, 68, 0.24)",
    stroke: "#EF4444",
    badge: "text-rose-300 border-rose-500/40 bg-rose-500/15",
    label: "Linked Cabal",
  },
  sniper: {
    fill: "rgba(245, 158, 11, 0.22)",
    stroke: "#F59E0B",
    badge: "text-amber-300 border-amber-500/40 bg-amber-500/15",
    label: "Launch Sniper",
  },
  pool: {
    fill: "rgba(16, 185, 129, 0.2)",
    stroke: "#10B981",
    badge: "text-emerald-300 border-emerald-500/40 bg-emerald-500/15",
    label: "LP / Pool Vault",
  },
  burn: {
    fill: "rgba(16, 185, 129, 0.2)",
    stroke: "#10B981",
    badge: "text-emerald-300 border-emerald-500/40 bg-emerald-500/15",
    label: "Burned",
  },
  dev: {
    fill: "rgba(96, 165, 250, 0.24)",
    stroke: "#60A5FA",
    badge: "text-sky-300 border-sky-500/40 bg-sky-500/15",
    label: "Dev Wallet",
  },
  retail: {
    fill: "rgba(255, 255, 255, 0.08)",
    stroke: "#71717A",
    badge: "text-white/75 border-white/15 bg-white/[0.06]",
    label: "Holder",
  },
};

export function SniperCabalGraph({
  mintAddress,
  symbol,
  networkName,
  holders,
  onOpenWalletsToWatch,
}: SniperCabalGraphProps) {
  const { bt, locale } = useBuildText();
  const safeNodes = Array.isArray(holders.nodes) ? holders.nodes : [];
  const safeClusters = Array.isArray(holders.clusters) ? holders.clusters : [];
  const safeChecks = Array.isArray(holders.checks) ? holders.checks : [];
  const safeDist = {
    insidersPct: holders.distribution?.insidersPct ?? 0,
    snipersPct: holders.distribution?.snipersPct ?? 0,
    burnedOrLockedPct: holders.distribution?.burnedOrLockedPct ?? 0,
    devPct: holders.distribution?.devPct ?? 0,
    retailPct: holders.distribution?.retailPct ?? 100,
  };
  const snipersUnmeasured = safeChecks.some((c) => c.label === "Launch snipers" && c.value === "Not measured");
  const safeFlagsCount = holders.flagsCount ?? safeChecks.filter((c) => c.status === "flag").length;
  const safeWatchCount = holders.watchCount ?? safeChecks.filter((c) => c.status === "watch").length;
  const safeClearCount = holders.clearCount ?? safeChecks.filter((c) => c.status === "clear").length;
  const isEvmMint = mintAddress.startsWith("0x");
  const inferredChain: WatchWalletChain = (() => {
    const raw = (holders.walletsToWatch?.[0]?.chainKey || networkName || "").toLowerCase();
    if (raw.includes("robinhood")) return "robinhood";
    if (raw.includes("base")) return "base";
    if (raw.includes("arbitrum")) return "arbitrum";
    if (raw.includes("optimism")) return "optimism";
    if (raw.includes("polygon")) return "polygon";
    if (raw.includes("bsc")) return "bsc";
    if (raw.includes("eth")) return "ethereum";
    return isEvmMint ? "robinhood" : "solana";
  })();

  const [watchedIds, setWatchedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const refresh = () => {
      setWatchedIds(new Set(readLocalWatchedWallets().map((w) => w.id)));
    };
    refresh();
    window.addEventListener(WATCHLIST_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(WATCHLIST_CHANGED_EVENT, refresh);
  }, []);

  const [selectedNode, setSelectedNode] = useState<HolderClusterNode | null>(
    () =>
      safeNodes.find((n) => n.role === "cabal" || n.role === "sniper") ||
      safeNodes[0] ||
      null
  );
  const [showChecks, setShowChecks] = useState(true);

  const layout = useMemo(() => {
    const cx = 320;
    const cy = 175;
    const visibleNodes = safeNodes.slice(0, 14);
    const placedNodes = visibleNodes.map((node, idx) => {
      const angle = (idx / Math.max(visibleNodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const radius =
        node.role === "pool" || node.role === "burn"
          ? 92
          : node.role === "cabal" || node.role === "sniper"
            ? 122
            : 136;
      return {
        node,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * (radius * 0.85),
        r: Math.max(9, Math.min(20, 8 + node.pct * 0.45)),
      };
    });

    // Place unique shared funders near the outer edge of their cluster
    const funders = Array.from(
      new Set(
        placedNodes
          .filter((p) => p.node.funder && (p.node.role === "cabal" || p.node.role === "sniper"))
          .map((p) => p.node.funder!)
      )
    ).slice(0, 4);

    const funderHubs = funders.map((funder) => {
      const children = placedNodes.filter((p) => p.node.funder === funder);
      const avgX = children.reduce((s, c) => s + c.x, 0) / Math.max(children.length, 1);
      const avgY = children.reduce((s, c) => s + c.y, 0) / Math.max(children.length, 1);
      const dx = avgX - cx;
      const dy = avgY - cy;
      const len = Math.hypot(dx, dy) || 1;
      return {
        funder,
        x: Math.max(36, Math.min(604, cx + (dx / len) * 165)),
        y: Math.max(26, Math.min(324, cy + (dy / len) * 145)),
        children,
      };
    });

    return { cx, cy, placedNodes, funderHubs };
  }, [safeNodes]);

  const verdictBadgeClass =
    holders.verdict === "OK" || String(holders.verdict) === "Distributed"
      ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
      : holders.verdict === "SKETCHY"
        ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
        : "border-rose-500/35 bg-rose-500/15 text-rose-300";

  const verdictDisplayLabel =
    holders.verdict === "OK" || String(holders.verdict) === "Distributed"
      ? "CLEAN POSTURE"
      : holders.verdict === "SKETCHY"
        ? "WATCHLIST"
        : "ELEVATED EXPOSURE";

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`px-2.5 py-1 rounded-md border font-mono text-xs font-semibold ${verdictBadgeClass}`}>
            {verdictDisplayLabel} · {holders.score} / 100
          </span>
          {safeDist.insidersPct > 0 ? (
            <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 font-mono text-[11px] text-rose-300">{bt("CABAL ")}{safeDist.insidersPct}%
            </span>
          ) : null}
          {holders.totalHolders !== null ? (
            <span className="font-mono text-xs text-white/50">
              {holders.totalHolders.toLocaleString(locale)}{bt(" total holders")}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-white/55">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" />{bt(" Cabal")}</span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" />{bt(" Sniper")}</span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />{bt(" LP/Burn")}</span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-zinc-400" />{bt(" Retail")}</span>
        </div>
      </div>

      {/* Stacked Supply Distribution Bar */}
      <div className="space-y-2">
        <div className="h-3 w-full rounded-full overflow-hidden bg-white/[0.06] flex">
          {safeDist.insidersPct > 0 ? (
            <div
              style={{ width: `${Math.min(100, safeDist.insidersPct)}%` }}
              className="bg-rose-500 h-full"
              title={`Insiders / Cabal ${safeDist.insidersPct}%`}
            />
          ) : null}
          {safeDist.snipersPct > 0 ? (
            <div
              style={{ width: `${Math.min(100, safeDist.snipersPct)}%` }}
              className="bg-amber-400 h-full"
              title={bt(`Launch Snipers ${safeDist.snipersPct}%`)}
            />
          ) : null}
          {safeDist.burnedOrLockedPct > 0 ? (
            <div
              style={{ width: `${Math.min(100, safeDist.burnedOrLockedPct)}%` }}
              className="bg-emerald-500 h-full"
              title={`Burned / Locked ${safeDist.burnedOrLockedPct}%`}
            />
          ) : null}
          {safeDist.devPct > 0 ? (
            <div
              style={{ width: `${Math.min(100, safeDist.devPct)}%` }}
              className="bg-sky-400 h-full"
              title={`Dev ${safeDist.devPct}%`}
            />
          ) : null}
          <div className="bg-zinc-600/70 h-full flex-1" title={bt("Retail / Remaining Holders")} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 rounded-xl border border-white/[0.08] bg-[#090B10] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] text-xs">
          <div className="px-3.5 py-2.5">
            <span className="text-slate-400 block text-[11px]">{bt("Insiders / Cabal")}</span>
            <span className="font-mono tabular-nums text-rose-300 font-semibold">
              {safeDist.insidersPct}%
            </span>
          </div>
          <div className="px-3.5 py-2.5">
            <span className="text-slate-400 block text-[11px]">{bt("Launch Snipers")}</span>
            <span className="font-mono tabular-nums text-amber-300 font-semibold">
              {snipersUnmeasured ? bt("Not measured") : `${safeDist.snipersPct}%`}
            </span>
          </div>
          <div className="px-3.5 py-2.5">
            <span className="text-slate-400 block text-[11px]">{bt("Burned / Locked")}</span>
            <span className="font-mono tabular-nums text-emerald-300 font-semibold">
              {safeDist.burnedOrLockedPct}%
            </span>
          </div>
          <div className="px-3.5 py-2.5">
            <span className="text-slate-400 block text-[11px]">{bt("Dev / Retail")}</span>
            <span className="font-mono tabular-nums text-white font-semibold">
              {safeDist.devPct}% / {safeDist.retailPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Cluster Topology SVG + Node Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#07090D] p-2 relative overflow-hidden">
          {layout.placedNodes.length === 0 ? (
            <div className="h-[320px] flex flex-col items-center justify-center text-xs text-white/45 gap-2">
              <Network className="w-6 h-6 text-white/25" />
              <span>{bt("Top holder clustering unavailable on this mint.")}</span>
            </div>
          ) : (
            <svg viewBox="0 0 640 350" className="w-full h-[320px] select-none">
              <defs>
                <radialGradient id="cabalCenterGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(41,52,255,0.34)" />
                  <stop offset="100%" stopColor="rgba(41,52,255,0)" />
                </radialGradient>
              </defs>
              <circle cx={layout.cx} cy={layout.cy} r={115} fill="url(#cabalCenterGlow)" />

              {/* Edges: Holder -> Mint */}
              {layout.placedNodes.map(({ node, x, y }) => {
                const isSuspicious = node.role === "cabal" || node.role === "sniper";
                return (
                  <line
                    key={`edge-${node.tokenAccount}`}
                    x1={layout.cx}
                    y1={layout.cy}
                    x2={x}
                    y2={y}
                    stroke={
                      isSuspicious
                        ? "rgba(239, 68, 68, 0.35)"
                        : node.role === "pool" || node.role === "burn"
                          ? "rgba(16, 185, 129, 0.32)"
                          : "rgba(255, 255, 255, 0.1)"
                    }
                    strokeWidth={isSuspicious ? 1.6 : 1}
                    strokeDasharray={isSuspicious ? "4 3" : undefined}
                  />
                );
              })}

              {/* Funder -> Cabal Co-Funded Edges */}
              {layout.funderHubs.map((hub) => (
                <g key={`funder-${hub.funder}`}>
                  {hub.children.map((child) => (
                    <line
                      key={`fe-${hub.funder}-${child.node.address}`}
                      x1={hub.x}
                      y1={hub.y}
                      x2={child.x}
                      y2={child.y}
                      stroke="rgba(244, 63, 94, 0.65)"
                      strokeWidth={1.5}
                    />
                  ))}
                  <rect
                    x={hub.x - 28}
                    y={hub.y - 10}
                    width={56}
                    height={20}
                    rx={6}
                    fill="#1C1016"
                    stroke="#F43F5E"
                    strokeWidth={1}
                  />
                  <text
                    x={hub.x}
                    y={hub.y + 3}
                    textAnchor="middle"
                    fill="#FDA4AF"
                    fontSize="8.5"
                    fontFamily="monospace"
                  >
                    FND {hub.funder.slice(0, 4)}
                  </text>
                </g>
              ))}

              {/* Holder Nodes */}
              {layout.placedNodes.map(({ node, x, y, r }) => {
                const style = ROLE_COLORS[node.role];
                const isSelected = selectedNode?.address === node.address;
                return (
                  <g
                    key={`node-${node.tokenAccount}`}
                    className="cursor-pointer"
                    onClick={() => setSelectedNode(node)}
                  >
                    {isSelected ? (
                      <circle
                        cx={x}
                        cy={y}
                        r={r + 5}
                        fill="none"
                        stroke="#84A7FF"
                        strokeWidth={1.5}
                        strokeDasharray="3 2"
                      />
                    ) : null}
                    <circle
                      cx={x}
                      cy={y}
                      r={r}
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth={isSelected ? 2.2 : 1.4}
                    />
                    <text
                      x={x}
                      y={y + 3}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="8.5"
                      fontFamily="monospace"
                    >
                      {node.pct >= 1 ? `${node.pct.toFixed(1)}%` : `${node.pct}%`}
                    </text>
                  </g>
                );
              })}

              {/* Center Mint Node */}
              <circle
                cx={layout.cx}
                cy={layout.cy}
                r={26}
                fill="#111633"
                stroke="#2934FF"
                strokeWidth={2}
              />
              <text
                x={layout.cx}
                y={layout.cy + 3}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="10"
                fontWeight="600"
                fontFamily="monospace"
              >
                ${(symbol || mintAddress.slice(0, 4)).slice(0, 7)}
              </text>
            </svg>
          )}
        </div>

        {/* Selected Node Inspector & Detected Clusters */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {selectedNode ? (
            <div className="p-4 rounded-xl border border-white/[0.08] bg-[#090B10] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                    ROLE_COLORS[selectedNode.role].badge
                  }`}
                >
                  {bt(ROLE_COLORS[selectedNode.role].label)}
                </span>
                <div className="flex items-center gap-2.5">
                  <a
                    href={getWatchedWalletExplorerUrl(selectedNode.address, inferredChain)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-[#84A7FF] hover:text-white"
                  >
                    {isEvmMint ? bt("Explorer") : "Solscan"} <ExternalLink className="w-3 h-3" />
                  </a>
                  {selectedNode.role !== "pool" && selectedNode.role !== "burn" && (
                    (() => {
                      const watchId = makeWatchedWalletId(selectedNode.address, inferredChain);
                      const isWatched = watchedIds.has(watchId);
                      const tagMap =
                        selectedNode.role === "cabal"
                          ? "cabal_linked"
                          : selectedNode.role === "sniper"
                            ? "early_buyer"
                            : selectedNode.role === "dev"
                              ? "dev_linked"
                              : "top_holder";
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            if (isWatched) {
                              removeLocalWatchedWallet(selectedNode.address, inferredChain);
                            } else {
                              addOrUpdateLocalWatchedWallet({
                                address: selectedNode.address,
                                chain: inferredChain,
                                tag: tagMap,
                                tokenSymbol: symbol,
                                tokenAddress: mintAddress,
                                label: `${symbol ? `$${symbol} · ` : ""}${ROLE_COLORS[selectedNode.role].label}`,
                              });
                            }
                          }}
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            isWatched
                              ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
                              : "border-[#2934FF]/50 bg-[#2934FF]/20 text-white hover:bg-[#2934FF]/35"
                          }`}
                        >
                          {isWatched ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>{bt("Watching")}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" />
                              <span>{bt("Watch")}</span>
                            </>
                          )}
                        </button>
                      );
                    })()
                  )}
                </div>
              </div>
              <div className="font-mono text-xs text-white break-all">
                {selectedNode.address}
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs border-t border-white/[0.06]">
                <div>
                  <span className="text-slate-400 block text-[11px]">{bt("Supply Share")}</span>
                  <span className="font-mono tabular-nums text-white font-semibold">{selectedNode.pct}%</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">{bt("Wallet Age")}</span>
                  <span className={`font-mono tabular-nums ${selectedNode.isFresh ? "text-amber-300" : "text-slate-200"}`}>
                    {selectedNode.txCount === 0
                      ? bt("Vault/Program")
                      : selectedNode.isFresh
                        ? bt(`Fresh (${selectedNode.txCount} txs)`)
                        : bt("60+ txs")}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-400 block text-[11px]">{bt("Traced Funder / First Slot")}</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {selectedNode.funder
                      ? `${selectedNode.funder.slice(0, 12)}...`
                      : bt("Self / Multi-hop")}
                    {selectedNode.firstSlot ? ` · Slot ${selectedNode.firstSlot}` : ""}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {safeClusters.length > 0 ? (
            <div className="p-3.5 rounded-xl border border-rose-500/25 bg-[#160D11] space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
                <ShieldAlert className="w-3.5 h-3.5" />{bt(" Linked Clusters Detected")}</div>
              {safeClusters.map((cl) => (
                <div
                  key={cl.clusterId}
                  className="text-xs border-t border-white/[0.07] pt-2 first:border-t-0 first:pt-0"
                >
                  <div className="flex items-center justify-between text-slate-200 font-mono text-[11px]">
                    <span>{bt(cl.label)}</span>
                    <span className="text-rose-300 font-semibold">{cl.combinedPct}%</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl border border-emerald-500/20 bg-[#0B1410] text-xs text-emerald-200/90 space-y-2">
              <p>
                {isEvmMint
                  ? bt("No same-block buyer bundles detected in recent EVM transfers.")
                  : bt("No co-funded cabal clusters detected among top 10 non-pool wallets.")}
              </p>
              {onOpenWalletsToWatch && (holders.walletsToWatch?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={onOpenWalletsToWatch}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#84A7FF] hover:text-white cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{bt("View ")}{holders.walletsToWatch!.length}{bt(" traced Wallets to Watch (")}{holders.possibleMmCount ?? 0}{bt(" possible MM · ")}{holders.earlyBuyersCount ?? 0}{bt(" early buyers)")}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Expandable "What We Checked" Audit Checklist */}
      <div className="rounded-xl border border-white/[0.08] bg-[#090B10] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowChecks((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-slate-200 hover:bg-white/[0.02] cursor-pointer"
        >
          <span>{bt("What we checked (")}{safeFlagsCount}{bt(" flags · ")}{safeWatchCount}{bt(" watch ·")}{" "}
            {safeClearCount}{bt(" clear)")}</span>
          {showChecks ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>
        {showChecks && safeChecks.length > 0 ? (
          <div className="px-4 pb-3 divide-y sm:divide-y-0 grid grid-cols-1 sm:grid-cols-2 gap-x-6 border-t border-white/[0.06] pt-2">
            {safeChecks.map((chk, idx) => (
              <div
                key={`${chk.label}-${idx}`}
                className="flex items-center justify-between gap-2 py-2 border-b border-white/[0.04] text-xs"
              >
                <span className="flex items-center gap-2 text-slate-200">
                  {chk.status === "flag" ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : chk.status === "watch" ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  {bt(chk.label)}
                </span>
                {chk.value ? (
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    <BuildEvidence text={chk.value} />
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
