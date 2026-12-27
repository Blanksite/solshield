"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { useToolText as useOldText } from "@/components/tools/ToolText";
import { useToolText } from "@/components/ToolText";
import React, { useState } from "react";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Loader2,
  Network,
  Search,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import {
  CobaltSphere3D,
  DecryptedText,
  InteractiveDotGrid,
  SpotlightCard,
} from "@/components/reactbits";
import type {
  DevLineageReport,
  FundingEdge,
  LineageLevel,
  LineageNode,
} from "@/lib/dev-lineage";
import type { Line } from "@/lib/terminal-text";

const SAMPLES = [
  { label: "$SHIELD", address: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx" },
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

function shortAddress(addr: string, head = 6, tail = 4): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

/** Grey means we don't know. Green is only for a real answer, never for missing data. */
const LEVELS: Record<LineageLevel, { card: string; title: string; glow: string }> = {
  HIGH_RISK: { card: "border-orange-500/50 bg-orange-500/10", title: "text-orange-400", glow: "rgba(249,115,22,0.1)" },
  SUSPICIOUS: { card: "border-yellow-500/50 bg-yellow-500/10", title: "text-yellow-400", glow: "rgba(234,179,8,0.1)" },
  NO_PATTERN: { card: "border-emerald-500/40 bg-emerald-500/10", title: "text-emerald-400", glow: "rgba(16,185,129,0.1)" },
  UNKNOWN: { card: "border-zinc-600/60 bg-zinc-800/40", title: "text-zinc-100", glow: "rgba(161,161,170,0.08)" },
};

/* ── Lineage Tree Visualization ───────────────────────────── */

function LineageTreeNode({
  node,
  edges,
  allNodes,
  isRoot,
  ancestors = new Set([node.wallet]),
}: {
  node: LineageNode;
  edges: FundingEdge[];
  allNodes: LineageNode[];
  isRoot: boolean;
  ancestors?: ReadonlySet<string>;
}) {
  const { lang } = useSiteLanguage();
  const [expanded, setExpanded] = useState(isRoot);
  const childEdges = edges.filter((e) => e.to === node.wallet);
  const seenChildWallets = new Set<string>();
  const childNodes = childEdges
    .filter((e) => !ancestors.has(e.from))
    .filter((e) => {
      if (seenChildWallets.has(e.from)) return false;
      seenChildWallets.add(e.from);
      return true;
    })
    .map((e) => allNodes.find((n) => n.wallet === e.from))
    .filter(Boolean) as LineageNode[];

  return (
    <div className="ml-4 border-l border-zinc-700/50 pl-4">
      <button
        onClick={() => setExpanded(!expanded)}
        className={`flex flex-wrap items-center gap-2 py-2 px-3 rounded-lg w-full text-left transition-colors ${
          isRoot
            ? "bg-zinc-800/80 border border-zinc-600/50"
            : "hover:bg-zinc-800/40"
        }`}
      >
        <span className="flex-shrink-0">
          {node.isCex ? (
            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
              CEX
            </span>
          ) : node.totalDeployedTokenCount >= 3 ? (
            <ShieldAlert className="w-4 h-4 text-red-400" />
          ) : node.totalDeployedTokenCount > 0 ? (
            <AlertTriangle className="w-4 h-4 text-yellow-400" />
          ) : (
            <Wallet className="w-4 h-4 text-zinc-400" />
          )}
        </span>

        <span className="font-mono text-xs text-zinc-300">
          {node.cexLabel || shortAddress(node.wallet)}
        </span>

        {node.totalDeployedTokenCount > 0 && (
          <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">
            {node.totalDeployedTokenCount}{" "}<WalletLabel value={"token"} />{node.totalDeployedTokenCount > 1 ? "s" : ""}
          </span>
        )}

        {node.solBalance > 0 && (
          <span className="text-xs text-zinc-500">
            {node.solBalance.toLocaleString(lang, { minimumFractionDigits: 4, maximumFractionDigits: 4 })} SOL
          </span>
        )}

        <span className="ml-auto text-zinc-500">
          {childNodes.length > 0 &&
            (expanded ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            ))}
        </span>
      </button>

      {expanded && node.deployedTokens.length > 0 && (
        <div className="ml-6 mt-1 space-y-1">
          {node.deployedTokens.map((t, i) => (
            <div
              key={i}
              className="flex items-center gap-2 text-sm text-zinc-400 py-0.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-yellow-500/60" />
              <span className="font-mono">{shortAddress(t.mint)}</span>
              <span className="text-zinc-500">
                {t.deployPlatform}
                {t.deployBlockTime
                  ? ` · ${new Date(t.deployBlockTime * 1000).toLocaleDateString()}`
                  : ""}
              </span>
              <a
                href={`https://solscan.io/token/${t.mint}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ))}
        </div>
      )}

      {expanded &&
        childNodes.map((child) => {
          const nextAncestors = new Set(ancestors);
          nextAncestors.add(child.wallet);
          return (
            <LineageTreeNode
              key={child.wallet}
              node={child}
              edges={edges}
              allNodes={allNodes}
              isRoot={false}
              ancestors={nextAncestors}
            />
          );
        })}

      {expanded && childEdges.length > 0 && (
        <div className="ml-6 mt-1 space-y-0.5">
          {childEdges.map((e, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center gap-1 text-xs text-zinc-500"
            >
              <GitBranch className="w-3 h-3 text-zinc-600" />
              <span>{e.amountSol.toLocaleString(lang, { minimumFractionDigits: 4, maximumFractionDigits: 4 })} SOL</span>
              <span><WalletLabel value={"from"} />{" "}{e.cexLabel || shortAddress(e.from)}</span>
              {e.blockTime && (
                <span>
                  · {new Date(e.blockTime * 1000).toLocaleDateString()}
                </span>
              )}
              <a
                href={`https://solscan.io/tx/${e.txSignature}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300"
              >
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const VENICE_MASK = 'url("/venice-logo.svg") center / contain no-repeat';
const VeniceMark = () => <span className="h-6 w-6 shrink-0 bg-current" style={{ mask: VENICE_MASK, WebkitMask: VENICE_MASK }} aria-hidden="true" />;

/* ── Main Panel ───────────────────────────────────────────── */

interface DevLineagePanelProps {
  initialAddress?: string;
}

export default function DevLineagePanel({
  initialAddress,
}: DevLineagePanelProps) {
  const translate = useOldText();
  const t = useToolText();
  const say = ([text, ...values]: Line) => t(text, ...values);
  const { lang } = useSiteLanguage();
  const [address, setAddress] = useState(initialAddress || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<DevLineageReport | null>(null);

  async function runAnalysis(walletAddr?: string) {
    const target = walletAddr || address;
    if (!target.trim()) return;
    setLoading(true);
    setError(null);
    setReport(null);

    try {
      const res = await fetch(
        `/api/dev-lineage?lang=${lang}&address=${encodeURIComponent(target.trim())}`,
        { credentials: "same-origin", cache: "no-store" }
      );
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setError(data.error || "We couldn’t look this up right now. Try again in a minute.");
        return;
      }

      setReport(data.report);
    } catch {
      setError("We couldn’t look this up right now. Try again in a minute.");
    } finally {
      setLoading(false);
    }
  }

  const root = report?.lineageNodes.find((node) => node.depth === 0);

  return (
    <div className="solshield-subpage min-h-screen bg-zinc-950 text-zinc-100 relative overflow-hidden">
      {/* Background Grid */}
      <div className="fixed inset-0 pointer-events-none opacity-[0.03]">
        <InteractiveDotGrid
          className="opacity-30"
          baseColor="rgba(161, 161, 170, 0.25)"
          activeColor="rgba(168, 85, 247, 0.6)"
        />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-40 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/60">
        <div className="max-w-5xl mx-auto flex items-center gap-3 px-4 py-3">
          <Link
            href="/"
            className="text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2">
            <Network className="w-5 h-5 text-purple-400" />
            <h1 className="text-sm font-semibold tracking-tight">
              <DecryptedText
                text={translate("Dev Lineage & Cabal Tree")}
                sequential
                speed={30}
              />
            </h1>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-semibold"><VeniceMark /> <span className="hidden sm:inline">Built in Venice</span></span>
            <ThemeToggleButton />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6 relative z-10">
        {/* Input Section */}
        <SpotlightCard
          spotlightColor="rgba(168,85,247,0.08)"
          className="rounded-2xl border border-zinc-800/60 bg-zinc-900/60 p-6 backdrop-blur-sm"
        >
          <div className="space-y-3">
            <p className="text-base leading-relaxed text-zinc-300">
              {t("Paste a Solana token. See which wallet made it and how many tokens that wallet has made before.")}{" "}
              {t("You can also paste the wallet itself. We only read.")}
            </p>

            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && runAnalysis()}
                  aria-label={t("Token or wallet address")}
                  placeholder={t("Token or wallet address")}
                  className="w-full pl-10 pr-4 py-2.5 bg-zinc-800/60 border border-zinc-700/50 rounded-lg text-sm font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-1 focus:ring-purple-500/40 focus:border-purple-500/40 transition-all"
                  spellCheck={false}
                />
              </div>
              <button
                onClick={() => runAnalysis()}
                disabled={loading || !address.trim()}
                className="w-full sm:w-auto justify-center px-5 py-2.5 bg-purple-600 hover:bg-purple-500 disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg text-sm font-medium transition-colors flex items-center gap-2 flex-shrink-0"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Network className="w-4 h-4" />
                )}
                {t("Check the maker")}
              </button>
            </div>

            {/* Sample Wallets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-base text-zinc-400">{t("Examples:")}</span>
              {SAMPLES.map((s) => (
                <button
                  key={s.address}
                  onClick={() => {
                    setAddress(s.address);
                    runAnalysis(s.address);
                  }}
                  disabled={loading}
                  className="px-3 py-2 text-sm bg-zinc-800/60 border border-zinc-700/40 rounded-md text-zinc-400 hover:text-zinc-200 hover:border-purple-500/30 transition-colors disabled:opacity-50"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </SpotlightCard>

        {/* Error Banner */}
        {error && (
          <div className="flex items-center gap-2 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-lg">
            <ShieldAlert className="w-4 h-4 text-red-400 flex-shrink-0" />
            <p className="text-base text-red-300">{t(error)}</p>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="flex flex-col items-center justify-center py-16 space-y-4">
            <CobaltSphere3D className="w-20 h-20" />
            <p className="text-base text-zinc-300">{t("Looking up who made it. This can take up to 30 seconds.")}</p>
          </div>
        )}

        {/* Results */}
        {report && !loading && (
          <div className="space-y-6">
            <SpotlightCard spotlightColor={LEVELS[report.level].glow} className={`rounded-2xl border p-6 sm:p-8 backdrop-blur-sm ${LEVELS[report.level].card}`}>
              {report.token && (
                <p className="mb-2 text-base text-zinc-300">
                  {[report.token.name, report.token.symbol && report.token.symbol !== report.token.name ? `(${report.token.symbol})` : null].filter(Boolean).join(" ") || shortAddress(report.token.mint)}
                  {report.token.createdAt && <span className="block text-zinc-400">{t("Made on {0}", new Date(report.token.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }))}</span>}
                </p>
              )}
              <h2 className={`text-2xl sm:text-3xl font-bold tracking-tight text-balance ${LEVELS[report.level].title}`}>{say(report.title)}</h2>

              {report.points.length > 0 && (
                <ul className="mt-6 space-y-2.5 text-base leading-relaxed text-zinc-200">
                  {report.points.map((point, i) => <li key={i} className="flex gap-3"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 bg-current" aria-hidden="true" />{say(point)}</li>)}
                </ul>
              )}

              <p className="mt-6">
                <a href={`https://solscan.io/account/${report.targetWallet}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 py-2 text-base text-zinc-200 underline underline-offset-4 hover:text-white">
                  {t(report.token ? "See the wallet that made it" : "See this wallet")} <span className="font-mono text-sm">{shortAddress(report.targetWallet)}</span> <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </p>
            </SpotlightCard>

            {report.summary && (
              <SpotlightCard spotlightColor="rgba(168,85,247,0.06)" className="rounded-2xl border border-zinc-800/60 bg-zinc-900/60 p-6 sm:p-8 backdrop-blur-sm">
                <h3 className="flex items-center gap-2.5 text-base font-semibold"><VeniceMark /> Venice AI</h3>
                <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-zinc-200"><WalletLabel value={report.summary} sourceLang={report.summaryLanguage} source /></p>
              </SpotlightCard>
            )}

            {report.advice.length > 0 && (
              <section className="px-1">
                <h3 className="text-lg font-semibold">{t("What to do now")}</h3>
                <ul className="mt-3 space-y-2.5 text-base leading-relaxed text-zinc-300">
                  {report.advice.map((item, i) => <li key={i} className="flex gap-3"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 bg-purple-400" aria-hidden="true" />{say(item)}</li>)}
                </ul>
              </section>
            )}

            {root && (report.fundingEdges.length > 0 || root.deployedTokens.length > 0) && (
              <SpotlightCard spotlightColor="rgba(168,85,247,0.06)" className="rounded-2xl border border-zinc-800/60 bg-zinc-900/60 p-6 backdrop-blur-sm">
                <h3 className="text-lg font-semibold">{t("Where its money came from, and the tokens it made")}</h3>
                <p className="mt-1 mb-4 text-base text-zinc-400">{t("Only the part we could read.")}</p>
                <div className="max-h-[500px] overflow-y-auto scrollbar-thin scrollbar-track-zinc-900 scrollbar-thumb-zinc-700">
                  <LineageTreeNode node={root} edges={report.fundingEdges} allNodes={report.lineageNodes} isRoot />
                </div>
              </SpotlightCard>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800/40 mt-16">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-4">
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-zinc-500">
            <Link href="/" className="hover:text-zinc-400 transition-colors">
              {translate("Home")}
            </Link>
            <Link
              href="/buildcheck"
              className="hover:text-zinc-400 transition-colors"
            >
              BuildCheck
            </Link>
            <Link
              href="/wallet-detox"
              className="hover:text-zinc-400 transition-colors"
            >
              Wallet Detox
            </Link>
            <Link
              href="/privacy"
              className="hover:text-zinc-400 transition-colors"
            ><WalletLabel value={"Privacy"} /></Link>
          </div>
          <span className="inline-flex items-center gap-2 text-base font-semibold text-zinc-200"><VeniceMark /> Built in Venice</span>
        </div>
      </footer>
    </div>
  );
}
