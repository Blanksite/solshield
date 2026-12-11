"use client";

import { WalletLabel, useWalletLabel } from "@/components/tools/WalletLabel";
import { useToolText } from "@/components/tools/ToolText";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import {
  Activity,
  ArrowLeft,
  Bell,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  ClickSpark,
  CountUp,
  InteractiveDotGrid,
  Magnet,
  SpotlightCard,
} from "@/components/reactbits";
import {
  addOrUpdateLocalWatchedWallet,
  getChainDisplayName,
  getOrCreateLocalWatchlistSyncKey,
  getWatchedWalletExplorerUrl,
  normalizeWatchedAddressClient,
  readLocalWatchedWallets,
  removeLocalWatchedWallet,
  saveLocalWatchedWallets,
  WATCH_CHAIN_META,
  WATCHLIST_CHANGED_EVENT,
  type TrackedWalletItem,
  type WatchedWalletActivitySnapshot,
  type WatchWalletChain,
} from "@/lib/wallet-watch-client";
import {
  formatTelegramWatchCmd,
  getWalletRoleMeta,
  WalletActivityTimeline,
  WalletRoleAvatar,
} from "./WalletWatchPrimitives";
import {
  EmptyWalletPreviewDeck,
  WalletCardDeck,
} from "./WalletCardDeck";
import {
  extractPresentChains,
  getWalletChainCardTheme,
} from "@/lib/wallet-card-themes";

const TAG_PILL_OPTIONS: Array<{ id: TrackedWalletItem["tag"]; label: string }> = [
  { id: "early_buyer", label: "Early Buyer" },
  { id: "possible_mm", label: "Possible MM" },
  { id: "top_holder", label: "Top Holder" },
  { id: "cabal_linked", label: "Cabal Cluster" },
  { id: "dev_linked", label: "Dev / Creator" },
  { id: "custom", label: "Custom Watch" },
];

const DEMO_SAMPLE_WALLETS: Array<{
  address: string;
  chain: WatchWalletChain;
  label: string;
  tag: TrackedWalletItem["tag"];
  tokenSymbol: string;
  tokenAddress: string;
}> = [
  {
    address: "eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH",
    chain: "solana",
    label: "SHIELD Slot+0 Early Buyer",
    tag: "early_buyer",
    tokenSymbol: "SHIELD",
    tokenAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
  },
  {
    address: "0x5136067ccc0065c20ac16cd7191d08564e19d71e",
    chain: "robinhood",
    label: "Archivum Early Buyer (+7 blk)",
    tag: "early_buyer",
    tokenSymbol: "ARCH",
    tokenAddress: "0xda4283f14b487034b90d865aac489994f2c680c4",
  },
  {
    address: "0xa1247f9063ca97ffa7eea68b14c25b111f7d8ce5",
    chain: "robinhood",
    label: "Archivum Two-Way MM",
    tag: "possible_mm",
    tokenSymbol: "ARCH",
    tokenAddress: "0xda4283f14b487034b90d865aac489994f2c680c4",
  },
];

type ChainFilter = "all" | "solana" | "evm" | WatchWalletChain;
type WalletViewMode = "deck" | "grid" | "list";

interface WalletTierInfo {
  id: string;
  label: string;
  walletLinked: boolean;
  maxWatchedWallets: number;
  maxActivityBatch: number;
  eip7702DriftAlerts?: boolean;
  used: number;
  upgradeUrl: string;
}

export default function WalletTrackerPanel() {
  const walletLabel = useWalletLabel();
  const translate = useToolText();
  const [wallets, setWallets] = useState<TrackedWalletItem[]>([]);
  const [tierInfo, setTierInfo] = useState<WalletTierInfo | null>(null);
  const [tierLimitReached, setTierLimitReached] = useState(false);
  const [snapshots, setSnapshots] = useState<Record<string, WatchedWalletActivitySnapshot>>({});
  const [newMovesById, setNewMovesById] = useState<Record<string, boolean>>({});
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [addressInput, setAddressInput] = useState("");
  const [chainInput, setChainInput] = useState<WatchWalletChain>("robinhood");
  const [tokenInput, setTokenInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [tagInput, setTagInput] = useState<TrackedWalletItem["tag"]>("early_buyer");
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [chainFilter, setChainFilter] = useState<ChainFilter>("all");
  const [viewMode, setViewMode] = useState<WalletViewMode>("deck");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const syncLocal = () => setWallets(readLocalWatchedWallets());
    syncLocal();

    const syncKey = getOrCreateLocalWatchlistSyncKey();
    if (syncKey) {
      const localEmpty = readLocalWatchedWallets().length === 0;
      void fetch("/api/wallet-tracker", {
        credentials: "same-origin",
        headers: { "X-SolShield-Sync-Key": syncKey },
      })
        .then((r) => r.json())
        .then((data: { ok?: boolean; wallets?: TrackedWalletItem[]; tierInfo?: WalletTierInfo }) => {
          if (data?.tierInfo) {
            setTierInfo(data.tierInfo);
          }
          if (localEmpty && data.ok && Array.isArray(data.wallets) && data.wallets.length > 0) {
            saveLocalWatchedWallets(data.wallets);
            setWallets(data.wallets);
          }
        })
        .catch(() => {});
    }

    window.addEventListener(WATCHLIST_CHANGED_EVENT, syncLocal);
    return () => window.removeEventListener(WATCHLIST_CHANGED_EVENT, syncLocal);
  }, []);

  const refreshLiveActivity = async (targetList?: TrackedWalletItem[]) => {
    const maxBatch = tierInfo?.maxActivityBatch ?? 2;
    const list = (targetList || wallets).slice(0, maxBatch);
    if (list.length === 0) return;
    setIsRefreshingAll(true);
    try {
      const res = await fetch("/api/wallet-tracker", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "activity",
          wallets: list.map((w) => ({
            address: w.address,
            chain: w.chain,
            tokenAddress: w.tokenAddress || null,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        snapshots?: WatchedWalletActivitySnapshot[];
        tierInfo?: WalletTierInfo;
      };
      if (json.tierInfo) {
        setTierInfo(json.tierInfo);
      }
      if (json.ok && Array.isArray(json.snapshots)) {
        const nextSnapshots: Record<string, WatchedWalletActivitySnapshot> = {};
        const nextNewMoves: Record<string, boolean> = {};
        const updatedList = readLocalWatchedWallets().map((w) => {
          const snap = json.snapshots!.find(
            (s) =>
              s.chain === w.chain &&
              s.address.toLowerCase() === w.address.toLowerCase()
          );
          if (!snap) return w;
          nextSnapshots[w.id] = snap;
          if (w.lastTxHash && snap.latestTxHash && w.lastTxHash !== snap.latestTxHash) {
            nextNewMoves[w.id] = true;
          }
          const eipChecked = Boolean(snap.eip7702?.checked);
          const nextDelegate = eipChecked ? (snap.eip7702?.delegateAddress ?? null) : (w.lastEip7702Delegate ?? null);
          const driftDetected =
            eipChecked &&
            w.eip7702Checked === true &&
            (w.lastEip7702Delegate ?? null) !== nextDelegate;
          if (driftDetected) {
            nextNewMoves[w.id] = true;
          }
          return {
            ...w,
            lastCheckedAt: snap.checkedAt,
            lastTxHash: snap.latestTxHash || w.lastTxHash || null,
            lastTxSummary: snap.latestSummary || w.lastTxSummary || null,
            lastNativeBalance: snap.nativeBalance || w.lastNativeBalance || null,
            lastNonce: snap.nonce ?? w.lastNonce ?? null,
            ...(eipChecked
              ? {
                  eip7702Checked: true,
                  lastEip7702Delegate: nextDelegate,
                  eip7702DriftDetected: driftDetected || w.eip7702DriftDetected === true,
                }
              : {}),
          };
        });
        saveLocalWatchedWallets(updatedList);
        setSnapshots((prev) => ({ ...prev, ...nextSnapshots }));
        setNewMovesById((prev) => ({ ...prev, ...nextNewMoves }));
      }
    } catch {
      // Preserve existing state
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleAddressChange = (val: string) => {
    setAddressInput(val);
    setFormError(null);
    const trimmed = val.trim();
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      setChainInput("solana");
    } else if (trimmed.startsWith("0x") && chainInput === "solana") {
      setChainInput("robinhood");
    }
  };

  const handleAddWallet = (e: React.FormEvent) => {
    e.preventDefault();
    setTierLimitReached(false);
    const norm = normalizeWatchedAddressClient(addressInput, chainInput);
    if (!norm.valid) {
      setFormError(norm.error || "Please enter a valid Solana or EVM wallet address.");
      return;
    }

    const current = readLocalWatchedWallets();
    const alreadyExists = current.some(
      (w) => w.chain === norm.chain && w.address.toLowerCase() === norm.address.toLowerCase()
    );
    const maxWallets = tierInfo?.maxWatchedWallets ?? 2;
    if (!alreadyExists && current.length >= maxWallets) {
      setTierLimitReached(true);
      setFormError(
        `${tierInfo?.label ?? "Public Shield"} (${tierInfo?.id ?? "FREE"}) allows up to ${maxWallets} watched wallets. Hold $SHIELD and verify read-only at /shield to unlock up to 50 slots.`
      );
      return;
    }

    const updated = addOrUpdateLocalWatchedWallet({
      address: norm.address,
      chain: norm.chain,
      label: labelInput.trim() || undefined,
      tag: tagInput,
      tokenAddress: tokenInput.trim() || null,
    });
    setAddressInput("");
    setTokenInput("");
    setLabelInput("");
    setFormError(null);
    void refreshLiveActivity(updated.slice(0, 1));
  };

  const handleLoadSamples = () => {
    setFormError(null);
    setTierLimitReached(false);
    const maxWallets = tierInfo?.maxWatchedWallets ?? 2;
    const samplesToLoad = DEMO_SAMPLE_WALLETS.slice(0, Math.min(DEMO_SAMPLE_WALLETS.length, maxWallets));
    let latest: TrackedWalletItem[] = [];
    for (const s of [...samplesToLoad].reverse()) {
      latest = addOrUpdateLocalWatchedWallet(s);
    }
    void refreshLiveActivity(latest.slice(0, samplesToLoad.length));
  };

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const chainSummary = useMemo(() => {
    return {
      total: wallets.length,
      solana: wallets.filter((w) => w.chain === "solana").length,
      evm: wallets.filter((w) => w.chain !== "solana").length,
      newMoves: Object.values(newMovesById).filter(Boolean).length,
    };
  }, [wallets, newMovesById]);

  const presentChains = useMemo(() => extractPresentChains(wallets), [wallets]);

  const filteredWallets = useMemo(() => {
    let list = wallets;
    if (chainFilter === "solana") list = list.filter((w) => w.chain === "solana");
    else if (chainFilter === "evm") list = list.filter((w) => w.chain !== "solana");
    else if (chainFilter !== "all") list = list.filter((w) => w.chain === chainFilter);

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (w) =>
          w.address.toLowerCase().includes(q) ||
          w.label.toLowerCase().includes(q) ||
          (w.tokenSymbol || "").toLowerCase().includes(q) ||
          w.chain.toLowerCase().includes(q)
      );
    }
    return list;
  }, [wallets, chainFilter, searchQuery]);

  return (
    <ClickSpark sparkColor="#2934FF" sparkSize={10} sparkRadius={18} sparkCount={8}>
      <div className="solshield-subpage min-h-screen bg-[#07080D] text-white selection:bg-[#2934FF] selection:text-white relative overflow-x-clip">
        <InteractiveDotGrid
          className="opacity-30"
          baseColor="rgba(148, 163, 184, 0.25)"
          activeColor="rgba(41, 52, 255, 0.7)"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 -top-40 h-[460px] z-0"
          style={{
            background:
              "radial-gradient(62% 56% at 50% 0%, rgba(41, 52, 255, 0.22) 0%, rgba(79, 70, 229, 0.06) 48%, rgba(7, 8, 13, 0) 100%)",
          }}
        />

        {/* Sticky Top Header */}
        <header className="border-b border-white/[0.08] bg-[#0A0C12]/92 backdrop-blur-xl sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <Magnet padding={20} magnetStrength={4}>
                <Link
                  href="/buildcheck"
                  className="inline-flex items-center gap-1 text-xs sm:text-sm text-slate-300 hover:text-white transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>BuildCheck</span>
                </Link>
              </Magnet>
              <span className="text-white/20 shrink-0">/</span>
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <img
                  src="/logo.png?v=2"
                  alt={walletLabel("SolShield Logo")}
                  className="w-7 h-7 rounded-md border border-white/15 shrink-0 hidden sm:block"
                />
                <Eye className="w-3.5 h-3.5 text-[#84A7FF] shrink-0 sm:hidden" />
                <span className="font-semibold tracking-tight text-xs sm:text-base truncate">
                  <span className="hidden sm:inline">{translate("Wallets to Watch")}</span>
                  <span className="sm:hidden">{translate("Watchlist")}</span>
                </span>
              </div>
              <Link
                href="/wallet-detox"
                className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs text-emerald-300/90 hover:text-white border border-emerald-500/25 hover:border-emerald-400/50 bg-emerald-500/[0.06] transition-colors"
              >
                Wallet Detox
              </Link>
              <Link
                href="/dev-lineage"
                className="hidden lg:inline-flex items-center px-2.5 py-1 rounded-md text-xs text-purple-300/90 hover:text-white border border-purple-500/25 hover:border-purple-400/50 bg-purple-500/[0.06] transition-colors"
              ><WalletLabel value={"Dev Lineage"} /></Link>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void refreshLiveActivity()}
                disabled={isRefreshingAll || wallets.length === 0}
                className="px-2.5 sm:px-3.5 min-h-[36px] sm:min-h-[38px] rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 transition-colors shadow-[0_6px_18px_rgba(41,52,255,0.28)]"
              >
                {isRefreshingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>
                  <span className="hidden sm:inline">{translate("Refresh Live Activity")}</span>
                  <span className="sm:hidden">{translate("Refresh")}</span>
                </span>
              </button>
              <ThemeToggleButton className="h-[36px] w-[36px] sm:h-[38px] sm:w-[38px]" />
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-7 sm:py-9 space-y-6 relative z-10">
          {/* Hero Command Header + Quick Actions */}
          <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full border border-[#2934FF]/35 bg-[#2934FF]/10 text-[11px] font-mono text-[#BFD0FF]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>SOLANA · ETHEREUM · BASE · ROBINHOOD L2</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-[1.15] text-white">
                {translate("Multi-Chain Wallet Watchlist & Activity Feed")}
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                {translate("Monitor possible Market Makers, early buyers, devs, and whale holders across EVM and Solana — inspect live buy/sell flows or push 24/7 alerts into Telegram.")}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleLoadSamples}
                className="px-3.5 min-h-[40px] rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#84A7FF]" />
                <span>{translate("Load Sample Wallets")}</span>
              </button>
              <a
                href="https://t.me/UseSolShieldBot"
                target="_blank"
                rel="noreferrer"
                className="px-3.5 min-h-[40px] rounded-lg border border-[#2934FF]/40 bg-[#2934FF]/12 hover:bg-[#2934FF]/22 text-xs font-medium text-[#BFD0FF] inline-flex items-center gap-1.5 transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{translate("Telegram /watch Alerts")}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </section>

          {/* Telemetry KPI Strip */}
          <SpotlightCard
            className="rounded-xl border border-white/[0.09] bg-[#0C0F16]/90 backdrop-blur"
            spotlightColor="rgba(41, 52, 255, 0.16)"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
              <div className="px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    {translate("Watched Wallets")}
                  </span>
                  <Link
                    href="/shield"
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                  >
                    {tierInfo?.id ?? "FREE"}
                  </Link>
                </div>
                <span className="mt-1 block font-mono tabular-nums text-2xl font-semibold text-white">
                  <CountUp to={chainSummary.total} durationMs={650} />
                  <span className="text-sm font-normal text-slate-500">
                    /{tierInfo?.maxWatchedWallets ?? 2}
                  </span>
                </span>
              </div>
              <div className="px-5 py-4">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                  {translate("Solana Targets")}
                </span>
                <span className="mt-1 block font-mono tabular-nums text-2xl font-semibold text-[#84A7FF]">
                  <CountUp to={chainSummary.solana} durationMs={650} />
                </span>
              </div>
              <div className="px-5 py-4">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                  {translate("EVM Targets")}
                </span>
                <span className="mt-1 block font-mono tabular-nums text-2xl font-semibold text-emerald-300">
                  <CountUp to={chainSummary.evm} durationMs={650} />
                </span>
              </div>
              <div className="px-5 py-4">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                  {translate("New Moves Detected")}
                </span>
                <span className="mt-1 block font-mono tabular-nums text-2xl font-semibold text-amber-300">
                  <CountUp to={chainSummary.newMoves} durationMs={650} />
                </span>
              </div>
            </div>
          </SpotlightCard>

          {/* Polished Track New Wallet Console (Pill Controls, zero ugly native dropdowns) */}
          <SpotlightCard
            className="rounded-xl border border-white/[0.09] bg-[#0C0F16]/95 p-5 space-y-4"
            spotlightColor="rgba(41, 52, 255, 0.14)"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#84A7FF]" />
                <span>{translate("Add Wallet to Watchlist")}</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                {translate("Auto-detects Solana Base58 vs EVM 0x addresses")}
              </span>
            </div>

            <form onSubmit={handleAddWallet} className="space-y-3.5">
              {/* Address + Label + Token + Submit */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <div className="md:col-span-5">
                  <input
                    type="text"
                    value={addressInput}
                    onChange={(e) => handleAddressChange(e.target.value)}
                    placeholder={translate("Paste Solana or EVM (0x...) wallet address")}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#07080D] border border-white/[0.12] focus:border-[#2934FF]/75 outline-none text-xs font-mono text-white placeholder:text-slate-500"
                  />
                </div>
                <div className="md:col-span-3">
                  <input
                    type="text"
                    value={labelInput}
                    onChange={(e) => setLabelInput(e.target.value)}
                    placeholder={translate("Label (e.g. MM Bot #1)")}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#07080D] border border-white/[0.12] focus:border-[#2934FF]/75 outline-none text-xs text-white placeholder:text-slate-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={translate("Token CA (optional)")}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#07080D] border border-white/[0.1] focus:border-[#2934FF]/75 outline-none text-xs font-mono text-slate-200 placeholder:text-slate-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    className="w-full min-h-[40px] rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{translate("Add Wallet")}</span>
                  </button>
                </div>
              </div>

              {/* Clean Segmented Chain & Role Pills */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-mono text-slate-500 mr-1"><WalletLabel value={"Chain:"} /></span>
                  {Object.values(WATCH_CHAIN_META).map((meta) => {
                    const active = chainInput === meta.key;
                    return (
                      <button
                        key={meta.key}
                        type="button"
                        onClick={() => setChainInput(meta.key)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                          active
                            ? "border-[#2934FF]/65 bg-[#2934FF]/22 text-white"
                            : "border-white/[0.08] bg-[#07080D] text-slate-400 hover:text-white hover:border-white/20"
                        }`}
                      >
                        {meta.shortName}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-mono text-slate-500 mr-1"><WalletLabel value={"Role:"} /></span>
                  {TAG_PILL_OPTIONS.map((opt) => {
                    const active = tagInput === opt.id;
                    const roleMeta = getWalletRoleMeta(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTagInput(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                          active
                            ? roleMeta.badgeCls
                            : "border-white/[0.08] bg-[#07080D] text-slate-400 hover:text-white hover:border-white/20"
                        }`}
                      >
                        <WalletLabel value={opt.label} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>

            {formError && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300 flex flex-wrap items-center justify-between gap-2">
                <span><WalletLabel value={formError} /></span>
                {tierLimitReached && (
                  <Link
                    href="/shield"
                    className="px-2.5 py-1 rounded-md bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 font-mono font-semibold hover:bg-emerald-500/30 transition-colors shrink-0"
                  ><WalletLabel value={"Verify $SHIELD Tier →"} /></Link>
                )}
              </div>
            )}
          </SpotlightCard>

          {/* Active Watchlist Feed */}
          <section className="rounded-xl border border-white/[0.09] bg-[#0C0F16]/95 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-white/[0.015] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-200 mr-2"><WalletLabel value={"Active Watchlist Feed ("} />{filteredWallets.length})
                </span>
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "solana", label: "Solana" },
                    { id: "evm", label: "EVM" },
                  ] as const
                ).map((cf) => (
                  <button
                    key={cf.id}
                    type="button"
                    onClick={() => setChainFilter(cf.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-colors ${
                      chainFilter === cf.id
                        ? "border-[#2934FF]/55 bg-[#2934FF]/20 text-white"
                        : "border-white/[0.08] bg-[#07080D] text-slate-400 hover:text-white"
                    }`}
                  >
                    <WalletLabel value={cf.label} />
                  </button>
                ))}
                {presentChains
                  .filter((c) => c !== "solana")
                  .map((chainKey) => {
                    const theme = getWalletChainCardTheme(chainKey);
                    const active = chainFilter === chainKey;
                    return (
                      <button
                        key={chainKey}
                        type="button"
                        onClick={() => setChainFilter(active ? "all" : chainKey)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-colors ${
                          active
                            ? "border-[#2934FF]/55 bg-[#2934FF]/20 text-white"
                            : "border-white/[0.08] bg-[#07080D] text-slate-400 hover:text-white"
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: theme.accentHex }}
                          aria-hidden="true"
                        />
                        <span>{theme.networkLabel}</span>
                      </button>
                    );
                  })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#07080D] p-0.5"
                  role="group"
                  aria-label={walletLabel("Wallet view mode")}
                >
                  {(
                    [
                      { id: "deck", label: "Card Deck", icon: Layers },
                      { id: "grid", label: "Card Grid", icon: LayoutGrid },
                      { id: "list", label: "List Feed", icon: List },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    const active = viewMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setViewMode(mode.id)}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                          active
                            ? "bg-[#2934FF] text-white font-semibold"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span><WalletLabel value={mode.label} /></span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={translate("Search label, ticker, or wallet...")}
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#07080D] border border-white/[0.09] focus:border-[#2934FF]/60 outline-none text-xs font-mono text-white placeholder:text-slate-500"
                  />
                </div>
              </div>
            </div>

            {filteredWallets.length === 0 ? (
              <div className="p-8 sm:p-10 text-center space-y-5">
                {wallets.length === 0 ? (
                  <EmptyWalletPreviewDeck />
                ) : (
                  <div className="w-11 h-11 rounded-2xl border border-[#2934FF]/35 bg-[#2934FF]/12 flex items-center justify-center mx-auto text-[#84A7FF]">
                    <Wallet className="w-5 h-5" />
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">
                    {wallets.length === 0
                      ? <WalletLabel value={"Your Multi-Chain Watchlist Is Empty"} />
                      : <WalletLabel value={"No watched wallets match your filter"} />}
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    {wallets.length === 0
                      ? <WalletLabel value={"Paste any Solana or EVM wallet above, load live example wallets ($ARCH + $SHIELD), or click Watch Wallet inside any BuildCheck audit."} />
                      : <WalletLabel value={"Clear the chain filter or search query to view all watched wallets."} />}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {wallets.length === 0 && (
                    <button
                      type="button"
                      onClick={handleLoadSamples}
                      className="px-4 min-h-[38px] rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span><WalletLabel value={"Load Live Example Wallets"} /></span>
                    </button>
                  )}
                  <Link
                    href="/buildcheck"
                    className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white"
                  >
                    <span><WalletLabel value={"Open BuildCheck Auditor"} /></span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ) : viewMode !== "list" ? (
              <WalletCardDeck
                wallets={filteredWallets}
                snapshots={snapshots}
                newMovesById={newMovesById}
                copiedKey={copiedKey}
                layoutMode={viewMode}
                eip7702AlertsEnabled={Boolean(tierInfo?.eip7702DriftAlerts)}
                onCopy={handleCopy}
                onRefreshSingle={(w) => void refreshLiveActivity([w])}
                onRemove={(w) => removeLocalWatchedWallet(w.address, w.chain)}
              />
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {filteredWallets.map((w) => {
                  const snap = snapshots[w.id];
                  const roleMeta = getWalletRoleMeta(w.tag);
                  const isNewMove = Boolean(newMovesById[w.id]);
                  const tgCommand = formatTelegramWatchCmd(w);

                  return (
                    <div
                      key={w.id}
                      className="p-5 hover:bg-white/[0.015] transition-colors"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <WalletRoleAvatar role={w.tag} />

                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.1] font-mono text-[11px] text-slate-200">
                                {getChainDisplayName(w.chain)}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${roleMeta.badgeCls}`}
                              >
                                <WalletLabel value={roleMeta.label} />
                              </span>
                              <span className="text-xs sm:text-sm font-medium text-white">
                                {w.label}
                              </span>
                              {w.tokenSymbol && (
                                <Link
                                  href={`/buildcheck?target=${encodeURIComponent(w.tokenAddress || w.tokenSymbol)}`}
                                  className="px-1.5 py-0.5 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 hover:border-[#60A5FA]/70 font-mono text-[10px] text-[#BFD0FF] transition-colors"
                                  title={walletLabel("Open token audit in BuildCheck")}
                                >
                                  ${w.tokenSymbol}
                                </Link>
                              )}
                              {isNewMove && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 font-mono text-[10px] text-emerald-300"><WalletLabel value={"NEW ACTIVITY"} /></span>
                              )}
                              {w.chain !== "solana" &&
                                (w.eip7702DriftDetected ? (
                                  <Link
                                    href={`/wallet-incident`}
                                    className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 font-mono text-[10px] font-semibold text-rose-200 hover:bg-rose-500/30 transition-colors"
                                    title={walletLabel("EIP-7702 delegation bytecode changed since baseline")}
                                  ><WalletLabel value={"🚨 EIP-7702 DRIFT"} /></Link>
                                ) : snap?.eip7702?.isDelegated || w.lastEip7702Delegate ? (
                                  <Link
                                    href="/wallet-incident"
                                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/45 font-mono text-[10px] text-amber-200 hover:bg-amber-500/25 transition-colors"
                                    title={snap?.eip7702?.summary || "Active EIP-7702 SetCode delegation"}
                                  >
                                    7702: {snap?.eip7702?.knownDelegateName ?? `${(snap?.eip7702?.delegateAddress ?? w.lastEip7702Delegate ?? "").slice(0, 8)}…`}
                                  </Link>
                                ) : w.eip7702Checked || snap?.eip7702?.checked ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 font-mono text-[10px] text-emerald-300"><WalletLabel value={"7702 Guard: Clean EOA"} /></span>
                                ) : !tierInfo?.eip7702DriftAlerts ? (
                                  <Link
                                    href="/shield"
                                    className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/10 font-mono text-[10px] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/35 transition-colors"
                                    title={walletLabel("Unlock automatic EIP-7702 delegation drift monitoring with SCOUT+ ($SHIELD)")}
                                  ><WalletLabel value={"7702 Drift Monitor · SCOUT+"} /></Link>
                                ) : null)}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs sm:text-sm text-slate-200 break-all">
                                {w.address}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`addr-${w.id}`, w.address)}
                                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                                aria-label={walletLabel("Copy address")}
                              >
                                {copiedKey === `addr-${w.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <a
                                href={getWatchedWalletExplorerUrl(w.address, w.chain)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#84A7FF] hover:text-white"
                              >
                                <span><WalletLabel value={"Explorer"} /></span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              {w.tokenAddress && !w.tokenSymbol && (
                                <Link
                                  href={`/buildcheck?target=${encodeURIComponent(w.tokenAddress)}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white"
                                >
                                  <span><WalletLabel value={"Audit Token"} /></span>
                                  <ExternalLink className="w-3 h-3" />
                                </Link>
                              )}
                            </div>

                            <p className="text-xs text-slate-400">
                              <WalletLabel value={snap?.latestSummary ||
                                w.lastTxSummary ||
                                "Click Refresh Live Activity to fetch current balance and recent moves."} source />
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 shrink-0 pl-12 lg:pl-0">
                          <div className="text-left lg:text-right pr-2">
                            <span className="text-[10px] uppercase tracking-wide text-slate-500 block"><WalletLabel value={"Native Balance"} /></span>
                            <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-white">
                              {snap?.nativeBalance || w.lastNativeBalance || "—"}
                            </span>
                            {(snap?.tokenBalancePct ?? null) !== null && (
                              <span className="block font-mono tabular-nums text-[11px] text-emerald-300"><WalletLabel value={"Token"} />{" "}{snap!.tokenBalancePct}%
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleCopy(`tg-${w.id}`, tgCommand)}
                            title={`Copy Telegram command: ${tgCommand}`}
                            className="px-2.5 min-h-[36px] rounded-lg border border-white/12 bg-white/[0.03] hover:bg-white/[0.08] text-[11px] font-mono text-slate-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {copiedKey === `tg-${w.id}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Bell className="w-3 h-3 text-[#84A7FF]" />
                            )}
                            <span>
                              {copiedKey === `tg-${w.id}` ? <WalletLabel value={"Copied /watch"} /> : <WalletLabel value={"TG Alert Cmd"} />}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void refreshLiveActivity([w])}
                            className="p-2 rounded-lg border border-white/12 bg-white/[0.03] hover:bg-white/[0.08] text-slate-300 hover:text-white cursor-pointer transition-colors"
                            title={walletLabel("Check this wallet now")}
                          >
                            <Activity className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => removeLocalWatchedWallet(w.address, w.chain)}
                            className="p-2 rounded-lg border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 cursor-pointer transition-colors"
                            title={walletLabel("Remove from watchlist")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {snap && (
                        <WalletActivityTimeline
                          snapshot={snap}
                          onRefreshSingle={() => void refreshLiveActivity([w])}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    </ClickSpark>
  );
}
