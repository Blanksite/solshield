"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Check,
  Copy,
  ExternalLink,
  Layers,
  List,
  PencilLine,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ChainGlyphSvg } from "@/components/wallets/CardVisualParts";
import { CountUp } from "@/components/reactbits";
import {
  extractPresentCardChains,
  formatCardMaskedAddress,
  getReviewCountdown,
  getWalletChainCardTheme,
  resolveCardChainFromNetwork,
} from "@/lib/wallet-card-themes";
import type { ReminderPreferences } from "@/lib/detox-monitor/preferences";
import { walletDetoxHref } from "@/lib/wallet-terminal-links";
import type { WatchWalletChain } from "@/lib/wallet-watch-client";
import type { DetoxMonitorKey } from "./DetoxMonitorCopy";
import { DETOX_REMINDERS } from "./WalletDetoxShell";
import styles from "./DetoxMonitorCards.module.css";

export interface DetoxMonitorWalletRow {
  id: string;
  paused?: boolean;
  address: string;
  network: string;
  label: string;
  permissionCount: number;
  dueAt: number;
  reviewedAt: number | null;
  permissions: { key: string; label: string }[];
  activeCount: number | null;
  reminder: ReminderPreferences;
}

interface SharedCopyHelpers {
  t(key: DetoxMonitorKey): string;
  formatDate(ms: number): string;
  formatDuration(reminder: ReminderPreferences): string;
  networkLabel(network: string): string;
}

function formatCountdownLabel(
  dueAt: number,
  reviewedAt: number | null,
  t: (key: DetoxMonitorKey) => string,
  nowMs?: number
): { text: string; tone: "default" | "urgent" | "reviewed" } {
  const cd = getReviewCountdown(dueAt, reviewedAt, nowMs);
  if (cd.kind === "reviewed") return { text: t("reviewed"), tone: "reviewed" };
  if (cd.kind === "dueNow") return { text: t("dueNow"), tone: "urgent" };
  if (cd.kind === "tomorrow") return { text: t("tomorrow"), tone: "urgent" };
  return {
    text: t("daysLeft").replace("{days}", String(cd.days)),
    tone: cd.days <= 3 ? "urgent" : "default",
  };
}

function formatApprovalBadge(
  count: number,
  t: (key: DetoxMonitorKey) => string
): string {
  if (count <= 0) return t("cleanShort");
  if (count === 1) return t("approvalOne");
  return t("approvalsShort").replace("{count}", String(count));
}

function shortAddr(address: string): string {
  return address.length > 13 ? `${address.slice(0, 6)}…${address.slice(-5)}` : address;
}

/**
 * Computes visual Apple-Wallet slot positions (`0 .. N-1`) where the selected card
 * glides smoothly to the front slot (`N - 1`) and remaining cards stack neatly behind it.
 */
function computeShuffleSlots(
  items: readonly { id: string }[],
  activeId: string | null
): Map<string, { slotIndex: number; isFront: boolean; scale: number }> {
  const total = items.length;
  const resolvedActive =
    activeId && items.some((i) => i.id === activeId)
      ? activeId
      : items[total - 1]?.id ?? null;

  const rearItems = items.filter((i) => i.id !== resolvedActive);
  const map = new Map<string, { slotIndex: number; isFront: boolean; scale: number }>();

  rearItems.forEach((item, idx) => {
    const depthFromFront = total - 1 - idx;
    const scale = Number(Math.max(0.92, 1 - depthFromFront * 0.022).toFixed(3));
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
}

/* ---------- Physical Chain Card for Wallet Detox Monitor ---------- */
export function DetoxPhysicalCard({
  wallet,
  selected = false,
  interactiveTilt = false,
  nowMs,
  t,
  formatDuration,
  networkLabel,
  onSelect,
}: {
  wallet: DetoxMonitorWalletRow;
  selected?: boolean;
  interactiveTilt?: boolean;
  nowMs?: number;
  t(key: DetoxMonitorKey): string;
  formatDuration(reminder: ReminderPreferences): string;
  networkLabel(network: string): string;
  onSelect?: () => void;
}) {
  const chain = resolveCardChainFromNetwork(wallet.network);
  const theme = getWalletChainCardTheme(chain);
  const maskedAddr = formatCardMaskedAddress(wallet.address, chain);
  const count = wallet.activeCount ?? wallet.permissionCount;
  const approvalText = formatApprovalBadge(count, t);
  const countdown = formatCountdownLabel(wallet.dueAt, wallet.reviewedAt, t, nowMs);
  const scopeText = wallet.reminder.scope === "unlimited" ? t("unlimitedShort") : t("allShort");
  const scheduleBadge = `${formatDuration(wallet.reminder)} · ${scopeText}`;
  const displayName = wallet.label || shortAddr(wallet.address);

  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 78, my: 20, sheen: 0.16 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveTilt) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: Number(((0.5 - py) * 10).toFixed(2)),
      ry: Number(((px - 0.5) * 10).toFixed(2)),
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
      data-chain={chain}
    >
      <img
        src={theme.artworkUrl}
        alt=""
        className={styles.cardArtImg}
        loading="eager"
        decoding="async"
        draggable={false}
      />
      <div className={styles.cardArtScrim} aria-hidden="true" />
      <div className={styles.cardSheen} aria-hidden="true" />
      <div className={styles.cardShimmer} aria-hidden="true" />

      {/* Top Strip: always visible while stacked in Apple Wallet / Worthful deck */}
      <div className={`${styles.cardLayer} ${styles.cardTopRow}`}>
        <div className={styles.chainIdentity}>
          <span className={styles.chainEmblem} aria-hidden="true">
            <ChainGlyphSvg chain={chain} size={14} />
          </span>
          <div className={styles.chainHeading}>
            <span className={styles.chainName}>{networkLabel(wallet.network)}</span>
            <span className={styles.tierSub}>{displayName}</span>
          </div>
        </div>

        <span className={styles.topPill}>{approvalText}</span>
      </div>

      {/* Bottom Row: Embossed Masked Address + Schedule + Due Countdown */}
      <div className={`${styles.cardLayer} ${styles.cardBottom}`}>
        <div className={styles.embossedAddress}>{maskedAddr}</div>
        <div className={styles.cardFooterRow}>
          <span className={styles.scheduleMeta}>{scheduleBadge}</span>
          <span
            className={`${styles.countdownPill} ${
              countdown.tone === "urgent"
                ? styles.countdownUrgent
                : countdown.tone === "reviewed"
                  ? styles.countdownReviewed
                  : ""
            }`}
          >
            {countdown.text}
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
      aria-label={`${networkLabel(wallet.network)} — ${displayName}`}
    >
      {face}
    </button>
  );
}

/* ---------- Interactive 3-Card Worthful Preview Stack (Signed-Out & Empty) ---------- */
const PREVIEW_BASE_MS = Date.UTC(2026, 11, 12, 12, 0, 0);

const PREVIEW_SAMPLE_ROWS: DetoxMonitorWalletRow[] = [
  {
    id: "preview-bsc",
    address: "0x8a427f9063ca97ffa7eea68b14c25b111f7d9c21",
    network: "bsc",
    label: "BNB DeFi Vault",
    permissionCount: 2,
    dueAt: PREVIEW_BASE_MS + 6 * 86_400_000,
    reviewedAt: null,
    permissions: [
      { key: "bsc-1", label: "PancakeSwap Router · Unlimited USDT" },
      { key: "bsc-2", label: "Venus Core Pool · Unlimited USDC" },
    ],
    activeCount: null,
    reminder: { interval: 30, unit: "days", scope: "unlimited" },
  },
  {
    id: "preview-base",
    address: "0x5136067ccc0065c20ac16cd7191d08564e19d71e",
    network: "base",
    label: "Base Trading",
    permissionCount: 1,
    dueAt: PREVIEW_BASE_MS + 1 * 86_400_000,
    reviewedAt: null,
    permissions: [
      { key: "base-1", label: "Aerodrome Universal Router · Unlimited USDC" },
    ],
    activeCount: null,
    reminder: { interval: 2, unit: "weeks", scope: "all" },
  },
  {
    id: "preview-sol",
    address: "eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH",
    network: "solana",
    label: "Main Solana Wallet",
    permissionCount: 0,
    dueAt: PREVIEW_BASE_MS + 14 * 86_400_000,
    reviewedAt: null,
    permissions: [],
    activeCount: null,
    reminder: { interval: 30, unit: "days", scope: "all" },
  },
];

export function DetoxPreviewCardStack({
  t,
  formatDuration,
  networkLabel,
}: {
  t(key: DetoxMonitorKey): string;
  formatDuration(reminder: ReminderPreferences): string;
  networkLabel(network: string): string;
}) {
  const [activeId, setActiveId] = useState<string>(PREVIEW_SAMPLE_ROWS[2].id);
  const [previewSheetOpen, setPreviewSheetOpen] = useState(false);

  const slotMap = useMemo(
    () => computeShuffleSlots(PREVIEW_SAMPLE_ROWS, activeId),
    [activeId]
  );

  const activeRow =
    PREVIEW_SAMPLE_ROWS.find((r) => r.id === activeId) ?? PREVIEW_SAMPLE_ROWS[2];

  useEffect(() => {
    if (!previewSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewSheetOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewSheetOpen]);

  return (
    <div className={styles.previewWrap}>
      <div className={styles.previewHeader}>
        <span className={styles.previewTag}>
          <Sparkles size={11} aria-hidden="true" />
          {t("previewBadge")}
        </span>
        <span className={styles.previewCaption}>{t("previewCaption")}</span>
      </div>

      <div
        className={styles.shuffleStage}
        style={{ "--card-count": PREVIEW_SAMPLE_ROWS.length } as React.CSSProperties}
      >
        <div className={styles.shuffleSizer} aria-hidden="true" />
        {PREVIEW_SAMPLE_ROWS.map((row, idx) => {
          const slot = slotMap.get(row.id) ?? {
            slotIndex: idx,
            isFront: idx === PREVIEW_SAMPLE_ROWS.length - 1,
            scale: 1,
          };
          return (
            <div
              key={row.id}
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
                <DetoxPhysicalCard
                  wallet={row}
                  selected={slot.isFront}
                  interactiveTilt={slot.isFront}
                  nowMs={PREVIEW_BASE_MS}
                  t={t}
                  formatDuration={formatDuration}
                  networkLabel={networkLabel}
                  onSelect={() => {
                    if (slot.isFront) {
                      setPreviewSheetOpen(true);
                    } else {
                      setActiveId(row.id);
                    }
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {previewSheetOpen && (
        <div
          className={styles.mobileBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewSheetOpen(false);
          }}
        >
          <div className={styles.mobileSheet} role="dialog" aria-modal="true" aria-label={t("walletDetails")}>
            <div className={styles.sheetHandle} />
            <div className={styles.sheetTopBar}>
              <span className={styles.sheetTitle}>{t("walletDetails")}</span>
              <button
                type="button"
                className={styles.sheetCloseBtn}
                onClick={() => setPreviewSheetOpen(false)}
                aria-label={t("closeSheet")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.previewNoticeBanner}>{t("previewNotice")}</div>

            <div className={styles.detailHeroCard}>
              <DetoxPhysicalCard
                wallet={activeRow}
                selected
                interactiveTilt
                nowMs={PREVIEW_BASE_MS}
                t={t}
                formatDuration={formatDuration}
                networkLabel={networkLabel}
              />
            </div>

            <details className={styles.permissionsBox} open>
              <summary>
                {t("baseline")} · {activeRow.permissionCount}
              </summary>
              {activeRow.permissions.length > 0 ? (
                <ul>
                  {activeRow.permissions.map((p) => (
                    <li key={p.key}>{p.label}</li>
                  ))}
                </ul>
              ) : (
                <p>{t("noRecords")}</p>
              )}
            </details>

            <div className={styles.detailActionRow}>
              <Link href={walletDetoxHref(activeRow)} className={styles.detailPrimaryLink}>
                <span>{t("openDetox")}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Interactive Worthful "Bills" Stacked Reminders Preview (Signed-Out Reminders Tab) ---------- */
const PREVIEW_REMINDERS_ORDER = [
  PREVIEW_SAMPLE_ROWS[1], // Base · Tomorrow
  PREVIEW_SAMPLE_ROWS[0], // BNB · 6 days left
  PREVIEW_SAMPLE_ROWS[2], // Solana · 14 days left
];

export function DetoxPreviewRemindersStack({
  t,
  formatDuration,
  networkLabel,
}: {
  t(key: DetoxMonitorKey): string;
  formatDuration(reminder: ReminderPreferences): string;
  networkLabel(network: string): string;
}) {
  const [previewRowId, setPreviewRowId] = useState<string | null>(null);
  const activeRow =
    PREVIEW_REMINDERS_ORDER.find((r) => r.id === previewRowId) ?? null;

  useEffect(() => {
    if (!previewRowId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewRowId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewRowId]);

  return (
    <div className={styles.previewWrap}>
      <div className={styles.previewHeader}>
        <span className={styles.previewTag}>
          <Sparkles size={11} aria-hidden="true" />
          {t("previewBadge")}
        </span>
        <span className={styles.previewCaption}>{t("upcomingSchedule")}</span>
      </div>
      <div className={styles.billsStack}>
        {PREVIEW_REMINDERS_ORDER.map((w, idx) => {
          const chain = resolveCardChainFromNetwork(w.network);
          const theme = getWalletChainCardTheme(chain);
          const count = w.activeCount ?? w.permissionCount;
          const countdown = formatCountdownLabel(w.dueAt, w.reviewedAt, t, PREVIEW_BASE_MS);
          const scopeText = w.reminder.scope === "unlimited" ? t("unlimitedShort") : t("allShort");
          const rowStyle = {
            "--card-bg": `linear-gradient(95deg, rgba(6, 9, 18, 0.82) 0%, rgba(6, 9, 18, 0.48) 55%, rgba(6, 9, 18, 0.72) 100%), url("${theme.artworkUrl}") center/cover no-repeat`,
            "--card-border": theme.borderCss,
            "--ink-primary": theme.inkPrimary,
            "--ink-secondary": theme.inkSecondary,
          } as React.CSSProperties;

          return (
            <div
              key={w.id}
              className={styles.billSlot}
              style={{ "--card-index": idx, zIndex: idx + 1 } as React.CSSProperties}
            >
              <button
                type="button"
                className={styles.billButton}
                style={rowStyle}
                onClick={() => setPreviewRowId(w.id)}
              >
                <div className={styles.billLeft}>
                  <span className={styles.billIconBadge} aria-hidden="true">
                    <ChainGlyphSvg chain={chain} size={17} />
                  </span>
                  <div className={styles.billCopy}>
                    <span className={styles.billTitle}>{w.label}</span>
                    <span className={styles.billSubtitle}>
                      {networkLabel(w.network)} · {formatDuration(w.reminder)} · {scopeText}
                    </span>
                  </div>
                </div>
                <div className={styles.billRight}>
                  <span className={styles.billValue}>{formatApprovalBadge(count, t)}</span>
                  <span className={styles.billCountdown}>{countdown.text}</span>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      {activeRow && (
        <div
          className={styles.mobileBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewRowId(null);
          }}
        >
          <div className={styles.mobileSheet} role="dialog" aria-modal="true" aria-label={t("walletDetails")}>
            <div className={styles.sheetHandle} />
            <div className={styles.sheetTopBar}>
              <span className={styles.sheetTitle}>{t("walletDetails")}</span>
              <button
                type="button"
                className={styles.sheetCloseBtn}
                onClick={() => setPreviewRowId(null)}
                aria-label={t("closeSheet")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.previewNoticeBanner}>{t("previewNotice")}</div>

            <div className={styles.detailHeroCard}>
              <DetoxPhysicalCard
                wallet={activeRow}
                selected
                interactiveTilt
                nowMs={PREVIEW_BASE_MS}
                t={t}
                formatDuration={formatDuration}
                networkLabel={networkLabel}
              />
            </div>

            <details className={styles.permissionsBox} open>
              <summary>
                {t("baseline")} · {activeRow.permissionCount}
              </summary>
              {activeRow.permissions.length > 0 ? (
                <ul>
                  {activeRow.permissions.map((p) => (
                    <li key={p.key}>{p.label}</li>
                  ))}
                </ul>
              ) : (
                <p>{t("noRecords")}</p>
              )}
            </details>

            <div className={styles.detailActionRow}>
              <Link href={walletDetoxHref(activeRow)} className={styles.detailPrimaryLink}>
                <span>{t("openDetox")}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Shared Frosted Wallet Detail Content (Desktop Inspector & Mobile Bottom Sheet) ---------- */
export function DetoxWalletDetailSheetContent({
  wallet,
  t,
  formatDate,
  formatDuration,
  networkLabel,
  busy,
  editing,
  confirmingRemove,
  editFormSlot,
  removeConfirmSlot,
  onStartEdit,
  onStartRemove,
  onCloseMobile,
}: SharedCopyHelpers & {
  wallet: DetoxMonitorWalletRow;
  busy: string | null;
  editing: boolean;
  confirmingRemove: boolean;
  editFormSlot: React.ReactNode;
  removeConfirmSlot: React.ReactNode;
  onStartEdit: () => void;
  onStartRemove: () => void;
  onCloseMobile?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const scopeKey: DetoxMonitorKey =
    wallet.reminder.scope === "unlimited" ? "unlimitedApprovals" : "allApprovals";

  const copyAddr = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <>
      {onCloseMobile && (
        <div className={styles.sheetTopBar}>
          <span className={styles.sheetTitle}>{t("walletDetails")}</span>
          <button
            type="button"
            className={styles.sheetCloseBtn}
            onClick={onCloseMobile}
            aria-label={t("closeSheet")}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className={styles.detailHeroCard}>
        <DetoxPhysicalCard
          wallet={wallet}
          selected
          interactiveTilt
          t={t}
          formatDuration={formatDuration}
          networkLabel={networkLabel}
        />
      </div>

      {wallet.paused && (
        <div className={styles.detailStatTile}>
          <strong>{t("paused")}</strong>
        </div>
      )}

      <div className={styles.addressBox}>
        <Link className={styles.addressText} href={walletDetoxHref(wallet)}>
          {wallet.address}
        </Link>
        <button type="button" className={styles.copyBtn} onClick={copyAddr}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{t(copied ? "copied" : "copyAddress")}</span>
        </button>
      </div>

      <div className={styles.detailStatsGrid}>
        <div className={styles.detailStatTile}>
          <span>{t("recorded")}</span>
          <strong>{wallet.permissionCount}</strong>
        </div>
        <div className={styles.detailStatTile}>
          <span>{t(wallet.reviewedAt ? "reviewed" : "due")}</span>
          <strong>
            <time dateTime={new Date(wallet.reviewedAt ?? wallet.dueAt).toISOString()}>
              {formatDate(wallet.reviewedAt ?? wallet.dueAt)}
            </time>
          </strong>
        </div>
      </div>

      <div className={styles.detailStatTile}>
        <span>{t("remindersTab")}</span>
        <strong>
          {formatDuration(wallet.reminder)} · {t(scopeKey)}
        </strong>
      </div>

      <details className={styles.permissionsBox} open={wallet.permissions.length > 0 && wallet.permissions.length <= 4}>
        <summary>
          {t(wallet.reviewedAt ? "active" : "baseline")} · {wallet.activeCount ?? wallet.permissionCount}
        </summary>
        {wallet.permissions.length > 0 ? (
          <ul>
            {wallet.permissions.map((p) => (
              <li key={p.key}>{p.label}</li>
            ))}
          </ul>
        ) : (
          <p>{t(wallet.reviewedAt ? "noneAtReview" : "noRecords")}</p>
        )}
      </details>

      <div className={styles.detailActionRow}>
        <Link href={walletDetoxHref(wallet)} className={styles.detailPrimaryLink}>
          <span>{t("openDetox")}</span>
          <ExternalLink size={14} aria-hidden="true" />
        </Link>
        {!wallet.paused && wallet.reviewedAt === null && !editing && (
          <button
            type="button"
            disabled={!!busy}
            className={styles.detailSecondaryBtn}
            onClick={onStartEdit}
          >
            <PencilLine size={14} aria-hidden="true" />
            <span>{t("editReminder")}</span>
          </button>
        )}
        {!confirmingRemove && (
          <button
            type="button"
            disabled={!!busy}
            className={styles.detailDangerBtn}
            onClick={onStartRemove}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>{t("remove")}</span>
          </button>
        )}
      </div>

      {editing && editFormSlot}
      {confirmingRemove && removeConfirmSlot}
    </>
  );
}

/* ---------- Worthful Mobile-First Watchlist Summary + Stacked Card Deck ---------- */
export function DetoxWatchlistSummary({
  wallets,
  limit,
  email,
  emailVerified,
  viewMode,
  adding,
  full,
  busy,
  t,
  formatDate,
  onAddClick,
  onViewModeChange,
}: {
  wallets: DetoxMonitorWalletRow[];
  limit: number;
  email: string | null;
  emailVerified: boolean;
  viewMode: "deck" | "list";
  adding: boolean;
  full: boolean;
  busy: string | null;
  t(key: DetoxMonitorKey): string;
  formatDate(ms: number): string;
  onAddClick: () => void;
  onViewModeChange: (mode: "deck" | "list") => void;
}) {
  const activeWallets = wallets.filter((w) => !w.paused);
  const totalPermissions = wallets.reduce(
    (sum, w) => sum + (w.activeCount ?? w.permissionCount),
    0
  );
  const pending = activeWallets.filter((w) => w.reviewedAt === null);
  const earliestDue = pending.length
    ? Math.min(...pending.map((w) => w.dueAt))
    : null;

  const emailChipClass = email
    ? emailVerified
      ? styles.statusChipOn
      : styles.statusChipPending
    : styles.statusChipMuted;
  const emailChipKey: DetoxMonitorKey = email
    ? emailVerified
      ? "emailOn"
      : "emailPending"
    : "emailOff";

  return (
    <section className={styles.summaryCard} aria-label={t("wallets")}>
      <div className={styles.summaryTop}>
        <span className={styles.summaryEyebrow}>{t("wallets")}</span>
        <Link href={DETOX_REMINDERS} className={`${styles.statusChip} ${emailChipClass}`}>
          <Bell size={12} aria-hidden="true" />
          <span>{t(emailChipKey)}</span>
        </Link>
      </div>

      <div className={styles.heroMetricRow}>
        <div className={styles.heroNumber}>
          <CountUp to={activeWallets.length} durationMs={550} />
          <span className={styles.heroDenom}>/ {limit}</span>
        </div>
        {pending.length > 0 && (
          <span className={styles.heroPill}>
            <CountUp to={pending.length} durationMs={550} /> {t("scheduledCount").toLowerCase()}
          </span>
        )}
      </div>

      <div className={styles.metricRows}>
        <div className={styles.metricRow}>
          <span>{t("trackedPermissions")}</span>
          <strong><CountUp to={totalPermissions} durationMs={550} /></strong>
        </div>
        <div className={styles.metricRow}>
          <span>{t("pendingReviews")}</span>
          <strong><CountUp to={pending.length} durationMs={550} /></strong>
        </div>
        <div className={styles.metricRow}>
          <span>{t("nextReview")}</span>
          <strong>{earliestDue ? formatDate(earliestDue) : "—"}</strong>
        </div>
      </div>

      <div className={styles.summaryActions}>
        {!adding && !full ? (
          <button
            type="button"
            disabled={!!busy}
            className={styles.addWalletPill}
            onClick={onAddClick}
          >
            <Plus size={15} aria-hidden="true" />
            <span>{t("add")}</span>
          </button>
        ) : (
          <span />
        )}

        {wallets.length > 0 && (
          <div className={styles.viewSwitch} role="group" aria-label={t("wallets")}>
            <button
              type="button"
              className={`${styles.viewSwitchBtn} ${viewMode === "deck" ? styles.viewSwitchBtnActive : ""}`}
              aria-pressed={viewMode === "deck"}
              onClick={() => onViewModeChange("deck")}
            >
              <Layers size={14} aria-hidden="true" />
              <span>{t("cardDeck")}</span>
            </button>
            <button
              type="button"
              className={`${styles.viewSwitchBtn} ${viewMode === "list" ? styles.viewSwitchBtnActive : ""}`}
              aria-pressed={viewMode === "list"}
              onClick={() => onViewModeChange("list")}
            >
              <List size={14} aria-hidden="true" />
              <span>{t("listView")}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function DetoxWatchlistDeck({
  wallets,
  t,
  formatDate,
  formatDuration,
  networkLabel,
  busy,
  editingId,
  confirmRemovalId,
  renderEditForm,
  renderRemoveConfirm,
  onStartEdit,
  onStartRemove,
}: SharedCopyHelpers & {
  wallets: DetoxMonitorWalletRow[];
  busy: string | null;
  editingId: string | null;
  confirmRemovalId: string | null;
  renderEditForm: (w: DetoxMonitorWalletRow) => React.ReactNode;
  renderRemoveConfirm: (w: DetoxMonitorWalletRow) => React.ReactNode;
  onStartEdit: (w: DetoxMonitorWalletRow) => void;
  onStartRemove: (w: DetoxMonitorWalletRow) => void;
}) {
  const [chainFilter, setChainFilter] = useState<"all" | WatchWalletChain>("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    wallets[wallets.length - 1]?.id ?? null
  );
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const presentChains = useMemo(
    () => extractPresentCardChains(wallets.map((w) => w.network)),
    [wallets]
  );

  const filteredWallets = useMemo(() => {
    if (chainFilter === "all") return wallets;
    return wallets.filter((w) => resolveCardChainFromNetwork(w.network) === chainFilter);
  }, [wallets, chainFilter]);

  useEffect(() => {
    if (chainFilter !== "all" && !presentChains.includes(chainFilter)) {
      setChainFilter("all");
    }
  }, [presentChains, chainFilter]);

  useEffect(() => {
    if (!filteredWallets.length) {
      setSelectedId(null);
      setMobileSheetOpen(false);
      return;
    }
    if (!selectedId || !filteredWallets.some((w) => w.id === selectedId)) {
      setSelectedId(filteredWallets[0].id);
    }
  }, [filteredWallets, selectedId]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSheetOpen]);

  const activeWallet =
    filteredWallets.find((w) => w.id === selectedId) ??
    filteredWallets[filteredWallets.length - 1] ??
    null;

  const slotMap = useMemo(
    () => computeShuffleSlots(filteredWallets, activeWallet?.id ?? null),
    [filteredWallets, activeWallet?.id]
  );

  const handleCardTap = (wallet: DetoxMonitorWalletRow, isFront: boolean) => {
    setSelectedId(wallet.id);
    if (typeof window !== "undefined" && window.innerWidth < 900) {
      if (isFront || filteredWallets.length === 1) {
        setMobileSheetOpen(true);
      }
    }
  };

  return (
    <div>
      {presentChains.length > 1 && (
        <div className={styles.chainFilters} role="group" aria-label={t("net")}>
          <button
            type="button"
            className={`${styles.chainChip} ${chainFilter === "all" ? styles.chainChipActive : ""}`}
            onClick={() => setChainFilter("all")}
          >
            {t("allChains")}
          </button>
          {presentChains.map((chain) => {
            const theme = getWalletChainCardTheme(chain);
            const active = chainFilter === chain;
            return (
              <button
                key={chain}
                type="button"
                className={`${styles.chainChip} ${active ? styles.chainChipActive : ""}`}
                onClick={() => setChainFilter(active ? "all" : chain)}
              >
                <span
                  className={styles.chainChipDot}
                  style={{ backgroundColor: theme.accentHex }}
                  aria-hidden="true"
                />
                <span>{theme.networkLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      {!activeWallet ? (
        <p className={styles.deckHint} style={{ padding: "18px 4px" }}>
          {t("noFilterMatch")}
        </p>
      ) : (
        <div className={styles.deckLayout}>
          <div className={styles.deckColumn}>
            <div className={styles.deckHint}>
              <span>{t("tapCardHint")}</span>
              <strong>{filteredWallets.length}</strong>
            </div>

            <div
              className={styles.shuffleStage}
              role="list"
              style={{ "--card-count": filteredWallets.length } as React.CSSProperties}
            >
              <div className={styles.shuffleSizer} aria-hidden="true" />
              {filteredWallets.map((w, idx) => {
                const slot = slotMap.get(w.id) ?? {
                  slotIndex: idx,
                  isFront: idx === filteredWallets.length - 1,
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
                      <DetoxPhysicalCard
                        wallet={w}
                        selected={slot.isFront}
                        interactiveTilt={slot.isFront}
                        t={t}
                        formatDuration={formatDuration}
                        networkLabel={networkLabel}
                        onSelect={() => handleCardTap(w, slot.isFront)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={styles.desktopInspector}>
            <div key={activeWallet.id} className={styles.inspectorCard}>
              <DetoxWalletDetailSheetContent
                wallet={activeWallet}
                t={t}
                formatDate={formatDate}
                formatDuration={formatDuration}
                networkLabel={networkLabel}
                busy={busy}
                editing={editingId === activeWallet.id}
                confirmingRemove={confirmRemovalId === activeWallet.id}
                editFormSlot={renderEditForm(activeWallet)}
                removeConfirmSlot={renderRemoveConfirm(activeWallet)}
                onStartEdit={() => onStartEdit(activeWallet)}
                onStartRemove={() => onStartRemove(activeWallet)}
              />
            </div>
          </div>
        </div>
      )}

      {mobileSheetOpen && activeWallet && (
        <div
          className={`${styles.mobileBackdrop} ${styles.mobileBackdropOnly}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false);
          }}
        >
          <div className={styles.mobileSheet} role="dialog" aria-modal="true" aria-label={t("walletDetails")}>
            <div className={styles.sheetHandle} />
            <DetoxWalletDetailSheetContent
              wallet={activeWallet}
              t={t}
              formatDate={formatDate}
              formatDuration={formatDuration}
              networkLabel={networkLabel}
              busy={busy}
              editing={editingId === activeWallet.id}
              confirmingRemove={confirmRemovalId === activeWallet.id}
              editFormSlot={renderEditForm(activeWallet)}
              removeConfirmSlot={renderRemoveConfirm(activeWallet)}
              onStartEdit={() => onStartEdit(activeWallet)}
              onStartRemove={() => onStartRemove(activeWallet)}
              onCloseMobile={() => setMobileSheetOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Worthful "Bills" Stacked Color-Coded Reminder Cards (Reminders Tab) ---------- */
export function DetoxRemindersScheduleStack({
  wallets,
  email,
  emailVerified,
  t,
  formatDate,
  formatDuration,
  networkLabel,
  busy,
  editingId,
  confirmRemovalId,
  renderEditForm,
  renderRemoveConfirm,
  onStartEdit,
  onStartRemove,
}: SharedCopyHelpers & {
  wallets: DetoxMonitorWalletRow[];
  email: string | null;
  emailVerified: boolean;
  busy: string | null;
  editingId: string | null;
  confirmRemovalId: string | null;
  renderEditForm: (w: DetoxMonitorWalletRow) => React.ReactNode;
  renderRemoveConfirm: (w: DetoxMonitorWalletRow) => React.ReactNode;
  onStartEdit: (w: DetoxMonitorWalletRow) => void;
  onStartRemove: (w: DetoxMonitorWalletRow) => void;
}) {
  const [sheetWalletId, setSheetWalletId] = useState<string | null>(null);

  const sortedWallets = useMemo(() => {
    return [...wallets].sort((a, b) => {
      if ((a.reviewedAt === null) !== (b.reviewedAt === null)) {
        return a.reviewedAt === null ? -1 : 1;
      }
      return a.dueAt - b.dueAt;
    });
  }, [wallets]);

  const pending = sortedWallets.filter((w) => !w.paused && w.reviewedAt === null);
  const reviewedCount = sortedWallets.filter((w) => w.reviewedAt !== null).length;
  const earliestDue = pending.length ? pending[0].dueAt : null;
  const activeWallet = sortedWallets.find((w) => w.id === sheetWalletId) ?? null;

  useEffect(() => {
    if (!sheetWalletId) return;
    if (!sortedWallets.some((w) => w.id === sheetWalletId)) {
      setSheetWalletId(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetWalletId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetWalletId, sortedWallets]);

  const emailChipClass = email
    ? emailVerified
      ? styles.statusChipOn
      : styles.statusChipPending
    : styles.statusChipMuted;
  const emailChipKey: DetoxMonitorKey = email
    ? emailVerified
      ? "verified"
      : "pending"
    : "emailOff";

  return (
    <>
      <section className={styles.summaryCard} aria-label={t("upcomingSchedule")}>
        <div className={styles.summaryTop}>
          <span className={styles.summaryEyebrow}>{t("upcomingSchedule")}</span>
          <span className={`${styles.statusChip} ${emailChipClass}`}>
            {emailVerified && <Check size={12} aria-hidden="true" />}
            <span>{t(emailChipKey)}</span>
          </span>
        </div>

        <div className={styles.heroMetricRow}>
          <div className={styles.heroNumber}><CountUp to={pending.length} durationMs={550} /></div>
          <span className={styles.heroPill}>
            <CountUp to={reviewedCount} durationMs={550} /> {t("reviewedCount").toLowerCase()}
          </span>
        </div>

        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>{t("scheduledCount")}</span>
            <strong>{pending.length}</strong>
          </div>
          <div className={styles.metricRow}>
            <span>{t("reviewedCount")}</span>
            <strong>{reviewedCount}</strong>
          </div>
          <div className={styles.metricRow}>
            <span>{t("nextReview")}</span>
            <strong>{earliestDue ? formatDate(earliestDue) : "—"}</strong>
          </div>
        </div>
      </section>

      {sortedWallets.length > 0 && (
        <section className={styles.billsSection} aria-label={t("upcomingSchedule")}>
          <div className={styles.billsHeadingRow}>
            <h3>{t("upcomingSchedule")}</h3>
            <span>{sortedWallets.length}</span>
          </div>

          <div className={styles.billsStack} role="list">
            {sortedWallets.map((w, idx) => {
              const chain = resolveCardChainFromNetwork(w.network);
              const theme = getWalletChainCardTheme(chain);
              const count = w.activeCount ?? w.permissionCount;
              const countdown = formatCountdownLabel(w.dueAt, w.reviewedAt, t);
              const scopeText = w.reminder.scope === "unlimited" ? t("unlimitedShort") : t("allShort");
              const rowStyle = {
                "--card-bg": `linear-gradient(95deg, rgba(6, 9, 18, 0.82) 0%, rgba(6, 9, 18, 0.48) 55%, rgba(6, 9, 18, 0.72) 100%), url("${theme.artworkUrl}") center/cover no-repeat`,
                "--card-border": theme.borderCss,
                "--ink-primary": theme.inkPrimary,
                "--ink-secondary": theme.inkSecondary,
              } as React.CSSProperties;

              return (
                <div
                  key={w.id}
                  role="listitem"
                  className={styles.billSlot}
                  style={{ "--card-index": idx, zIndex: idx + 1 } as React.CSSProperties}
                >
                  <button
                    type="button"
                    className={styles.billButton}
                    style={rowStyle}
                    onClick={() => setSheetWalletId(w.id)}
                  >
                    <div className={styles.billLeft}>
                      <span className={styles.billIconBadge} aria-hidden="true">
                        <ChainGlyphSvg chain={chain} size={17} />
                      </span>
                      <div className={styles.billCopy}>
                        <span className={styles.billTitle}>{w.label || shortAddr(w.address)}</span>
                        <span className={styles.billSubtitle}>
                          {networkLabel(w.network)} · {formatDuration(w.reminder)} · {scopeText}
                        </span>
                      </div>
                    </div>
                    <div className={styles.billRight}>
                      <span className={styles.billValue}>{formatApprovalBadge(count, t)}</span>
                      <span className={styles.billCountdown}>{countdown.text}</span>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeWallet && (
        <div
          className={styles.mobileBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheetWalletId(null);
          }}
        >
          <div className={styles.mobileSheet} role="dialog" aria-modal="true" aria-label={t("walletDetails")}>
            <div className={styles.sheetHandle} />
            <DetoxWalletDetailSheetContent
              wallet={activeWallet}
              t={t}
              formatDate={formatDate}
              formatDuration={formatDuration}
              networkLabel={networkLabel}
              busy={busy}
              editing={editingId === activeWallet.id}
              confirmingRemove={confirmRemovalId === activeWallet.id}
              editFormSlot={renderEditForm(activeWallet)}
              removeConfirmSlot={renderRemoveConfirm(activeWallet)}
              onStartEdit={() => onStartEdit(activeWallet)}
              onStartRemove={() => onStartRemove(activeWallet)}
              onCloseMobile={() => setSheetWalletId(null)}
            />
          </div>
        </div>
      )}
    </>
  );
}
