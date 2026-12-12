"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Bell,
  Check,
  Copy,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { WalletLabel, useWalletLabel } from "@/components/tools/WalletLabel";
import {
  formatCardMaskedAddress,
  getCardBalanceDisplay,
  getWalletChainCardTheme,
} from "@/lib/wallet-card-themes";
import { CardSurfaceMotif, ContactlessSvg, EmvChipSvg } from "./CardVisualParts";
import {
  getWatchedWalletExplorerUrl,
  type TrackedWalletItem,
  type WatchedWalletActivitySnapshot,
} from "@/lib/wallet-watch-client";
import {
  formatTelegramWatchCmd,
  getWalletRoleMeta,
  WalletActivityTimeline,
} from "./WalletWatchPrimitives";
import styles from "./WalletCardDeck.module.css";

export interface PhysicalWalletCardProps {
  wallet: TrackedWalletItem;
  snapshot?: WatchedWalletActivitySnapshot | null;
  isNewMove?: boolean;
  selected?: boolean;
  interactiveTilt?: boolean;
  onSelect?: () => void;
}

export function PhysicalWalletCard({
  wallet,
  snapshot,
  isNewMove = false,
  selected = false,
  interactiveTilt = false,
  onSelect,
}: PhysicalWalletCardProps) {
  const theme = getWalletChainCardTheme(wallet.chain);
  const roleMeta = getWalletRoleMeta(wallet.tag);
  const balanceText = getCardBalanceDisplay(wallet, snapshot);
  const maskedAddr = formatCardMaskedAddress(wallet.address, wallet.chain);
  const hasDrift = wallet.chain !== "solana" && wallet.eip7702DriftDetected === true;
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 78, my: 20, sheen: 0.16 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveTilt) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: Number(((0.5 - py) * 11).toFixed(2)),
      ry: Number(((px - 0.5) * 11).toFixed(2)),
      mx: Math.round(px * 100),
      my: Math.round(py * 100),
      sheen: 0.34,
    });
  };

  const handlePointerLeave = () => {
    if (!interactiveTilt) return;
    setTilt({ rx: 0, ry: 0, mx: 78, my: 20, sheen: 0.16 });
  };

  const cardStyle = {
    "--card-bg": theme.backgroundCss,
    "--card-border": theme.borderCss,
    "--card-accent": theme.accentHex,
    "--card-glow": theme.glowColor,
    "--ink-primary": theme.inkPrimary,
    "--ink-secondary": theme.inkSecondary,
    "--pill-bg": theme.pillBg,
    "--pill-border": theme.pillBorder,
    "--pill-text": theme.pillText,
    "--rx": `${tilt.rx}deg`,
    "--ry": `${tilt.ry}deg`,
    "--mx": `${tilt.mx}%`,
    "--my": `${tilt.my}%`,
    "--sheen-opacity": String(tilt.sheen),
  } as React.CSSProperties;

  const face = (
    <div
      className={`${styles.cardFace} ${selected ? styles.cardFaceSelected : ""}`}
      style={cardStyle}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      data-chain={wallet.chain}
    >
      <CardSurfaceMotif motif={theme.motif} accent={theme.accentHex} className={styles.cardMotif} />
      <div className={styles.cardMonogram} aria-hidden="true">
        {theme.monogram}
      </div>
      <div className={styles.cardSheen} aria-hidden="true" />
      <div className={styles.cardShimmer} aria-hidden="true" />

      {/* Top Strip (always visible while stacked in Apple Wallet deck) */}
      <div className={`${styles.cardLayer} ${styles.cardTopRow}`}>
        <div className={styles.chainHeading}>
          <div className={styles.chainTitleRow}>
            <span className={styles.chainDot} aria-hidden="true" />
            <span className={styles.chainName}>{theme.networkLabel}</span>
          </div>
          <span className={styles.tierCode}>{theme.tierCode}</span>
        </div>

        <span className={styles.balancePill} title={balanceText}>
          {balanceText}
        </span>
      </div>

      {/* Middle Row: EMV Chip + Contactless + Live Security Beacons */}
      <div className={`${styles.cardLayer} ${styles.cardMidRow}`}>
        <div className={styles.chipGroup}>
          <EmvChipSvg variant={theme.chipVariant} />
          <ContactlessSvg />
        </div>
        <div className={styles.statusBadges}>
          {hasDrift && (
            <span className={`${styles.cardStatusPill} ${styles.statusDrift}`}>
              7702 DRIFT
            </span>
          )}
          {isNewMove && (
            <span className={`${styles.cardStatusPill} ${styles.statusLive}`}>
              NEW MOVE
            </span>
          )}
          {wallet.tokenSymbol && (
            <span className={`${styles.cardStatusPill} ${styles.statusToken}`}>
              ${wallet.tokenSymbol}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Row: Embossed Masked Address + Cardholder Label + Role */}
      <div className={`${styles.cardLayer} ${styles.cardBottom}`}>
        <div className={styles.embossedAddress}>{maskedAddr}</div>
        <div className={styles.cardFooterRow}>
          <div className={styles.holderBlock}>
            <span className={styles.holderCaption}>
              <WalletLabel value={"Watched Wallet"} />
            </span>
            <span className={styles.holderLabel}>{wallet.label}</span>
          </div>
          <span className={styles.roleTagOnCard}>
            <WalletLabel value={roleMeta.label} />
          </span>
        </div>
      </div>
    </div>
  );

  if (!onSelect) return face;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={styles.cardButton}
      aria-pressed={selected}
      aria-label={`${theme.networkLabel} — ${wallet.label}`}
    >
      {face}
    </button>
  );
}

interface WalletDetailContentProps {
  wallet: TrackedWalletItem;
  snapshot?: WatchedWalletActivitySnapshot | null;
  isNewMove: boolean;
  copiedKey: string | null;
  eip7702AlertsEnabled: boolean;
  onCopy: (key: string, text: string) => void;
  onRefreshSingle: (wallet: TrackedWalletItem) => void;
  onRemove: (wallet: TrackedWalletItem) => void;
  onCloseMobile?: () => void;
}

function WalletDetailContent({
  wallet,
  snapshot,
  isNewMove,
  copiedKey,
  eip7702AlertsEnabled,
  onCopy,
  onRefreshSingle,
  onRemove,
  onCloseMobile,
}: WalletDetailContentProps) {
  const walletLabel = useWalletLabel();
  const tgCommand = formatTelegramWatchCmd(wallet);
  const detoxUrl = `/wallet-detox?address=${encodeURIComponent(wallet.address)}&network=${wallet.chain === "solana" ? "sol:mainnet" : `evm:${wallet.chain}`}`;
  const incidentUrl = `/wallet-incident?q=${encodeURIComponent(wallet.address)}`;

  return (
    <>
      {onCloseMobile && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
            <WalletLabel value={"Wallet Card Details"} />
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg border border-white/15 bg-white/[0.05] text-slate-300 hover:text-white cursor-pointer"
            aria-label={walletLabel("Close card details")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className={styles.heroCardStage}>
        <PhysicalWalletCard
          wallet={wallet}
          snapshot={snapshot}
          isNewMove={isNewMove}
          selected
          interactiveTilt
        />
      </div>

      {/* Full Address & Security Badges */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#07080D]/80 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">
              <WalletLabel value={"Full On-Chain Address"} />
            </span>
            <span className="font-mono text-xs text-slate-200 break-all">
              {wallet.address}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onCopy(`deck-addr-${wallet.id}`, wallet.address)}
            className="px-2.5 py-1.5 rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-mono text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {copiedKey === `deck-addr-${wallet.id}` ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              <WalletLabel value={copiedKey === `deck-addr-${wallet.id}` ? "Copied" : "Copy"} />
            </span>
          </button>
        </div>

        {/* Summary & EIP-7702 status */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {wallet.chain !== "solana" &&
            (wallet.eip7702DriftDetected ? (
              <Link
                href={incidentUrl}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/20 border border-rose-500/50 font-mono text-[11px] font-semibold text-rose-200"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <WalletLabel value={"🚨 EIP-7702 DRIFT"} />
              </Link>
            ) : snapshot?.eip7702?.isDelegated || wallet.lastEip7702Delegate ? (
              <Link
                href={incidentUrl}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/45 font-mono text-[11px] text-amber-200"
              >
                7702:{" "}
                {snapshot?.eip7702?.knownDelegateName ??
                  `${(snapshot?.eip7702?.delegateAddress ?? wallet.lastEip7702Delegate ?? "").slice(0, 8)}…`}
              </Link>
            ) : wallet.eip7702Checked || snapshot?.eip7702?.checked ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/12 border border-emerald-500/35 font-mono text-[11px] text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                <WalletLabel value={"7702 Guard: Clean EOA"} />
              </span>
            ) : !eip7702AlertsEnabled ? (
              <Link
                href="/shield"
                className="px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/10 font-mono text-[11px] text-slate-400 hover:text-emerald-300"
              >
                <WalletLabel value={"7702 Drift Monitor · SCOUT+"} />
              </Link>
            ) : null)}

          {(snapshot?.tokenBalancePct ?? null) !== null && (
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/12 border border-emerald-500/35 font-mono text-[11px] text-emerald-300">
              <WalletLabel value={"Token"} /> {snapshot!.tokenBalancePct}%
            </span>
          )}

          {wallet.tokenSymbol && (
            <Link
              href={`/buildcheck?target=${encodeURIComponent(wallet.tokenAddress || wallet.tokenSymbol)}`}
              className="px-2.5 py-1 rounded-md bg-[#2934FF]/15 border border-[#2934FF]/40 font-mono text-[11px] text-[#BFD0FF] hover:text-white"
            >
              BuildCheck ${wallet.tokenSymbol} ↗
            </Link>
          )}
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          <WalletLabel
            value={
              snapshot?.latestSummary ||
              wallet.lastTxSummary ||
              "Click Refresh Live Activity to fetch current balance and recent moves."
            }
            source
          />
        </p>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRefreshSingle(wallet)}
            className="px-3 min-h-[36px] rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Activity className="w-3.5 h-3.5" />
            <span><WalletLabel value={"Check this wallet now"} /></span>
          </button>

          <Link
            href={detoxUrl}
            className="px-3 min-h-[36px] rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs font-mono inline-flex items-center gap-1.5 transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span><WalletLabel value={"Wallet Detox"} /></span>
          </Link>

          <Link
            href={incidentUrl}
            className="px-3 min-h-[36px] rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 text-xs font-mono inline-flex items-center gap-1.5 transition-colors"
          >
            <span><WalletLabel value={"Incident Trace"} /></span>
          </Link>

          <a
            href={getWatchedWalletExplorerUrl(wallet.address, wallet.chain)}
            target="_blank"
            rel="noreferrer"
            className="px-3 min-h-[36px] rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] text-[#84A7FF] text-xs font-mono inline-flex items-center gap-1.5 transition-colors"
          >
            <span><WalletLabel value={"Explorer"} /></span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <button
            type="button"
            onClick={() => onCopy(`deck-tg-${wallet.id}`, tgCommand)}
            className="px-3 min-h-[36px] rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedKey === `deck-tg-${wallet.id}` ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Bell className="w-3.5 h-3.5 text-[#84A7FF]" />
            )}
            <span>
              <WalletLabel value={copiedKey === `deck-tg-${wallet.id}` ? "Copied /watch" : "TG Alert Cmd"} />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onRemove(wallet)}
            className="px-3 min-h-[36px] rounded-lg border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors ml-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span><WalletLabel value={"Remove"} /></span>
          </button>
        </div>

        {snapshot && (
          <WalletActivityTimeline
            snapshot={snapshot}
            onRefreshSingle={() => onRefreshSingle(wallet)}
          />
        )}
      </div>
    </>
  );
}

export interface WalletCardDeckProps {
  wallets: TrackedWalletItem[];
  snapshots: Record<string, WatchedWalletActivitySnapshot>;
  newMovesById: Record<string, boolean>;
  copiedKey: string | null;
  layoutMode: "deck" | "grid";
  eip7702AlertsEnabled: boolean;
  onCopy: (key: string, text: string) => void;
  onRefreshSingle: (wallet: TrackedWalletItem) => void;
  onRemove: (wallet: TrackedWalletItem) => void;
}

export function WalletCardDeck({
  wallets,
  snapshots,
  newMovesById,
  copiedKey,
  layoutMode,
  eip7702AlertsEnabled,
  onCopy,
  onRefreshSingle,
  onRemove,
}: WalletCardDeckProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    wallets[wallets.length - 1]?.id ?? null
  );
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  useEffect(() => {
    if (!wallets.length) {
      setSelectedId(null);
      setMobileSheetOpen(false);
      return;
    }
    if (!selectedId || !wallets.some((w) => w.id === selectedId)) {
      setSelectedId(wallets[wallets.length - 1].id);
    }
  }, [wallets, selectedId]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSheetOpen]);

  const activeWallet =
    wallets.find((w) => w.id === selectedId) ??
    wallets[wallets.length - 1] ??
    null;

  const slotMap = useMemo(() => {
    const total = wallets.length;
    const resolvedActive = activeWallet?.id ?? null;
    const rear = wallets.filter((w) => w.id !== resolvedActive);
    const map = new Map<string, { slotIndex: number; isFront: boolean; scale: number }>();
    rear.forEach((item, idx) => {
      const depth = total - 1 - idx;
      const scale = Number(Math.max(0.92, 1 - depth * 0.022).toFixed(3));
      map.set(item.id, { slotIndex: idx, isFront: false, scale });
    });
    if (resolvedActive) {
      map.set(resolvedActive, {
        slotIndex: Math.max(0, total - 1),
        isFront: true,
        scale: 1,
      });
    }
    return map;
  }, [wallets, activeWallet?.id]);

  const handleSelectCard = (wallet: TrackedWalletItem, isFront: boolean) => {
    setSelectedId(wallet.id);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      if (isFront || wallets.length === 1) {
        setMobileSheetOpen(true);
      }
    }
  };

  if (!activeWallet) return null;

  if (layoutMode === "grid") {
    return (
      <div>
        <div className={styles.gridShowcase}>
          {wallets.map((w, idx) => (
            <div
              key={w.id}
              className={styles.gridItem}
              style={{ "--card-index": idx } as React.CSSProperties}
            >
              <PhysicalWalletCard
                wallet={w}
                snapshot={snapshots[w.id]}
                isNewMove={Boolean(newMovesById[w.id])}
                selected={w.id === activeWallet.id}
                interactiveTilt
                onSelect={() => {
                  setSelectedId(w.id);
                  setMobileSheetOpen(true);
                }}
              />
            </div>
          ))}
        </div>

        {/* Selected Inspector below grid on desktop */}
        <div className="hidden lg:block px-5 pb-5">
          <div key={activeWallet.id} className={styles.inspectorPanel}>
            <WalletDetailContent
              wallet={activeWallet}
              snapshot={snapshots[activeWallet.id]}
              isNewMove={Boolean(newMovesById[activeWallet.id])}
              copiedKey={copiedKey}
              eip7702AlertsEnabled={eip7702AlertsEnabled}
              onCopy={onCopy}
              onRefreshSingle={onRefreshSingle}
              onRemove={onRemove}
            />
          </div>
        </div>

        {mobileSheetOpen && (
          <div
            className={styles.mobileBackdrop}
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileSheetOpen(false);
            }}
          >
            <div className={styles.mobileSheet} role="dialog" aria-modal="true">
              <div className={styles.sheetHandle} />
              <WalletDetailContent
                wallet={activeWallet}
                snapshot={snapshots[activeWallet.id]}
                isNewMove={Boolean(newMovesById[activeWallet.id])}
                copiedKey={copiedKey}
                eip7702AlertsEnabled={eip7702AlertsEnabled}
                onCopy={onCopy}
                onRefreshSingle={onRefreshSingle}
                onRemove={(w) => {
                  onRemove(w);
                  setMobileSheetOpen(false);
                }}
                onCloseMobile={() => setMobileSheetOpen(false)}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={styles.stage}>
      {/* Left: Apple Wallet / Worthful Stacked Card Deck */}
      <div className={styles.deckColumn}>
        <div className={styles.deckMetaRow}>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#84A7FF]" />
            <WalletLabel value={"Tap any card to inspect live moves"} />
          </span>
          <span>
            {wallets.length} <WalletLabel value={"cards"} />
          </span>
        </div>

        <div
          className={styles.shuffleStage}
          role="list"
          style={{ "--card-count": wallets.length } as React.CSSProperties}
        >
          <div className={styles.shuffleSizer} aria-hidden="true" />
          {wallets.map((w, idx) => {
            const slot = slotMap.get(w.id) ?? {
              slotIndex: idx,
              isFront: idx === wallets.length - 1,
              scale: 1,
            };
            return (
              <div
                key={w.id}
                role="listitem"
                className={`${styles.shuffleCardSlot} ${!slot.isFront ? styles.shuffleCardRear : ""}`}
                style={
                  {
                    "--slot-index": slot.slotIndex,
                    "--slot-scale": slot.scale,
                    "--slot-z": slot.slotIndex + 1,
                  } as React.CSSProperties
                }
              >
                <div
                  className={styles.shuffleDealIn}
                  style={{ "--deal-index": idx } as React.CSSProperties}
                >
                  <PhysicalWalletCard
                    wallet={w}
                    snapshot={snapshots[w.id]}
                    isNewMove={Boolean(newMovesById[w.id])}
                    selected={slot.isFront}
                    interactiveTilt={slot.isFront}
                    onSelect={() => handleSelectCard(w, slot.isFront)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right (Desktop): Live Frosted Card Detail Sheet */}
      <div className="hidden lg:block">
        <div key={activeWallet.id} className={styles.inspectorPanel}>
          <WalletDetailContent
            wallet={activeWallet}
            snapshot={snapshots[activeWallet.id]}
            isNewMove={Boolean(newMovesById[activeWallet.id])}
            copiedKey={copiedKey}
            eip7702AlertsEnabled={eip7702AlertsEnabled}
            onCopy={onCopy}
            onRefreshSingle={onRefreshSingle}
            onRemove={onRemove}
          />
        </div>
      </div>

      {/* Mobile: Slide-Up Frosted Glass Detail Sheet */}
      {mobileSheetOpen && (
        <div
          className={styles.mobileBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false);
          }}
        >
          <div className={styles.mobileSheet} role="dialog" aria-modal="true">
            <div className={styles.sheetHandle} />
            <WalletDetailContent
              wallet={activeWallet}
              snapshot={snapshots[activeWallet.id]}
              isNewMove={Boolean(newMovesById[activeWallet.id])}
              copiedKey={copiedKey}
              eip7702AlertsEnabled={eip7702AlertsEnabled}
              onCopy={onCopy}
              onRefreshSingle={onRefreshSingle}
              onRemove={(w) => {
                onRemove(w);
                setMobileSheetOpen(false);
              }}
              onCloseMobile={() => setMobileSheetOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY_PREVIEW_ITEMS: TrackedWalletItem[] = [
  {
    id: "preview-eth",
    address: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
    chain: "ethereum",
    label: "Mainnet Treasury Vault",
    tag: "top_holder",
    lastNativeBalance: "14.28 ETH",
    addedAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "preview-rh",
    address: "0xa1247f9063ca97ffa7eea68b14c25b111f7d8ce5",
    chain: "robinhood",
    label: "Robinhood L2 Liquidity",
    tag: "possible_mm",
    tokenSymbol: "ARCH",
    lastNativeBalance: "4.62 ETH",
    addedAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "preview-sol",
    address: "eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH",
    chain: "solana",
    label: "SolShield Guard Vault",
    tag: "early_buyer",
    tokenSymbol: "SHIELD",
    lastNativeBalance: "48.90 SOL",
    addedAt: "2026-12-01T00:00:00Z",
  },
];

export function EmptyWalletPreviewDeck() {
  return (
    <div className={styles.previewFan} aria-hidden="true">
      <div className={`${styles.previewCard} ${styles.previewLeft}`}>
        <PhysicalWalletCard wallet={EMPTY_PREVIEW_ITEMS[0]} />
      </div>
      <div className={`${styles.previewCard} ${styles.previewRight}`}>
        <PhysicalWalletCard wallet={EMPTY_PREVIEW_ITEMS[1]} />
      </div>
      <div className={`${styles.previewCard} ${styles.previewCenter}`}>
        <PhysicalWalletCard wallet={EMPTY_PREVIEW_ITEMS[2]} selected />
      </div>
    </div>
  );
}
