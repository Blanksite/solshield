"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, ChevronRight, History, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import type { ChangeReport, MonitorPermission, PermissionChange, WalletChanges } from "@/lib/detox-monitor/changes";
import type { SiteLanguage } from "@/lib/site-language";
import { walletDetoxHref } from "@/lib/wallet-terminal-links";
import { monitorText, type DetoxMonitorKey } from "./DetoxMonitorCopy";
import { DETOX_REMINDERS } from "./WalletDetoxShell";
import ui from "./DetoxMonitor.module.css";
import styles from "./WalletChangesPanel.module.css";

type Wallet = {
  id: string; network: string; address: string; label: string;
  paused: boolean; reviewedAt: number | null; dueAt: number; changes?: WalletChanges;
};

type Props = {
  wallets: Wallet[];
  selected?: Wallet;
  networkLabel(network: string): string;
  emailVerified: boolean;
  busy: string | null;
  error: DetoxMonitorKey | null;
  onSelect(id: string): void;
  onCheck(id: string): void;
  onAlerts(id: string, enabled: boolean): void;
  onRefresh(): void;
};

const changeLabels = {
  added: "changeAdded", removed: "changeRemoved", increased: "changeIncreased",
  decreased: "changeDecreased", unlimited: "changeUnlimited", expiry: "changeExpiry",
} as const;

function formatAmount(value: MonitorPermission | undefined, lang: SiteLanguage, showExact: boolean) {
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  if (!value) return t("changeNone");
  if (value.unlimited && !showExact) return t("changeUnlimitedValue");
  const { amount, decimals } = value;
  if (amount === undefined) return t(value.unlimited ? "changeUnlimitedValue" : "changeActive");
  // Allowances can be 256-bit integers. Keep fractional digits exact, including a one-unit change.
  const numbers = new Intl.NumberFormat(lang);
  if (decimals === undefined) return numbers.format(BigInt(amount)) + " " + t("rawUnits");
  if (!decimals) return numbers.format(BigInt(amount));
  const digits = amount.padStart(decimals + 1, "0");
  const whole = numbers.format(BigInt(digits.slice(0, -decimals)));
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  const separator = numbers.formatToParts(1.1).find(p => p.type === "decimal")?.value;
  return fraction ? whole + separator + fraction : whole;
}

function ChangeRow({ change, lang }: { change: PermissionChange; lang: SiteLanguage }) {
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  const { before, after, kind } = change;
  const nowUnlimited = !!after?.unlimited && !before?.unlimited;
  const bothUnlimited = !!before?.unlimited && !!after?.unlimited;
  const previousExpiry = before?.expiry, nextExpiry = after?.expiry;
  const expiryDate = (seconds: number) => seconds > 253402300799
    ? t("distantExpiry") : new Date(seconds * 1000).toLocaleString(lang, { dateStyle: "medium", timeStyle: "medium" });
  const transition = (from: string, to: string) => <span className={styles.transition}>
    <span><span className="sr-only">{t("changeBefore")} </span>{from}</span>
    <ArrowRight size={15} aria-hidden="true" />
    <strong><span className="sr-only">{t("changeAfter")} </span>{to}</strong>
  </span>;
  return <li className={styles.row}>
    <div className={styles.description}>
      <strong className={nowUnlimited ? styles.warning : styles.kind}>
        {nowUnlimited && <TriangleAlert size={14} aria-hidden="true" />}
        {t(changeLabels[kind])}
      </strong>
      <bdi>{after?.label ?? before?.label}</bdi>
    </div>
    <div className={styles.values}>
      {kind !== "expiry" && transition(formatAmount(before, lang, bothUnlimited), formatAmount(after, lang, bothUnlimited))}
      {previousExpiry !== undefined && nextExpiry !== undefined && previousExpiry !== nextExpiry &&
        transition(expiryDate(previousExpiry), expiryDate(nextExpiry))}
    </div>
  </li>;
}

function Comparison({ data, lang, date, wallet }: { data: WalletChanges; lang: SiteLanguage; date: Intl.DateTimeFormat; wallet: Wallet }) {
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const report = data.history.find(item => item.checkedAt === checkedAt) ?? data.history[0];
  const count = (item: ChangeReport) => t(item.changes.length === 0 ? "changesNone" :
    item.changes.length === 1 ? "changeOne" : "changeCount").replace("{count}", String(item.changes.length));

  if (!report) return <p role="status" className={styles.empty}>
    {data.lastCheckedAt === null ? t("changesStart") :
      t("changesSaved").replace("{date}", date.format(data.lastCheckedAt))}
  </p>;

  const renderChange = (change: PermissionChange) => <ChangeRow key={change.after?.key ?? change.before?.key}
    change={change} lang={lang} />;
  return <div className={styles.comparison}>
    <div className={styles.resultHead}>
      <div role="status" aria-atomic="true">
        <div className={styles.result}>
          <strong>{count(report)}</strong>
          <span>{t("changeUnchanged").replace("{count}", String(report.unchanged))}</span>
        </div>
        <div className={styles.period}>
          <time dateTime={new Date(report.previousAt).toISOString()}>{date.format(report.previousAt)}</time>
          <ArrowRight size={13} aria-hidden="true" />
          <time dateTime={new Date(report.checkedAt).toISOString()}>{date.format(report.checkedAt)}</time>
        </div>
      </div>
      {data.history.length > 1 && <label className={styles.history}>
        {t("changeHistory")}
        <select value={report.checkedAt} onChange={event => setCheckedAt(Number(event.target.value))}>
          {data.history.map((entry, index) => <option key={entry.checkedAt} value={entry.checkedAt}>
            {index === 0 ? t("changesLatest") : date.format(entry.checkedAt) + " · " + count(entry)}
          </option>)}
        </select>
      </label>}
    </div>
    {report.changes.length > 0 && <ul>{report.changes.slice(0, 3).map(renderChange)}</ul>}
    {report.changes.length > 3 && <details key={report.checkedAt} className={styles.more}>
      <summary>{t("changesMore").replace("{count}", String(report.changes.length - 3))}</summary>
      <ul>{report.changes.slice(3).map(renderChange)}</ul>
    </details>}
    {report.changes.some(change => change.after) && <Link prefetch={false} href={walletDetoxHref(wallet)} className={styles.review}>
      {t("reviewApprovals")} <ArrowRight size={15} aria-hidden="true" />
    </Link>}
  </div>;
}

export default function WalletChangesPanel({
  wallets, selected, networkLabel, emailVerified, busy, error, onSelect, onCheck, onAlerts, onRefresh,
}: Props) {
  const { lang } = useSiteLanguage();
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
  const data = selected?.changes;
  const checking = busy === "check-changes:" + selected?.id;
  const saving = busy === "change-alerts:" + selected?.id;
  const needsVerification = !emailVerified || error === "changesVerify";
  const due = selected && selected.dueAt <= Date.now();

  return <section className={styles.panel} aria-labelledby="wallet-changes" aria-busy={checking || saving}>
    <div className={styles.head}>
      <h2 id="wallet-changes"><History size={19} aria-hidden="true" />{t("walletChanges")}</h2>
      {data && <span>{t("changesScope")} · {t("historyDays").replace("{days}", String(data.historyDays))}</span>}
    </div>
    {!selected ? <p className={styles.empty}>{t("changesEmpty")}</p> : <>
      <div className={styles.tools}>
        <select aria-label={t("walletSlotLabel")} title={selected.address} value={selected.id}
          disabled={!!busy} onChange={event => onSelect(event.target.value)}>
          {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>
            {networkLabel(wallet.network)} · {wallet.address.slice(0, 6)}…{wallet.address.slice(-5)}
            {wallet.label && " · " + wallet.label}
          </option>)}
        </select>
        {!selected.paused && <button type="button" className={ui.primary} disabled={!!busy} onClick={() => onCheck(selected.id)}>
          {checking ? <LoaderCircle size={16} className={ui.spin} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
          {t(checking ? "checkingChanges" : "checkChanges")}
        </button>}
      </div>
      {error && <div className={ui.danger} role="alert">{t(error)}
        {error === "changesConflict" && <button type="button" className={ui.textButton} onClick={onRefresh} disabled={!!busy}>
          {t("refresh")}
        </button>}
      </div>}
      {selected.paused ? <p className={styles.empty}>{t("paused")}</p> : !data ?
        <p className={styles.empty}>{t("changesStart")}</p> : <>
          <Comparison key={selected.id + ":" + data.lastCheckedAt} data={data} lang={lang} date={date} wallet={selected} />
          {selected.reviewedAt !== null || due ? <p className={styles.manual}>{t("changesManual")}</p> :
            <div className={styles.alerts}>
              <div>
                <strong id="change-alerts"><Bell size={15} aria-hidden="true" />{t("changeAlerts")}</strong>
                <p id="change-alerts-help">{t("changeAlertHint").replace("{hours}", String(data.intervalHours))
                  .replace("{date}", new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(selected.dueAt))}</p>
                {data.alerts && <p role="status">{data.nextCheckAt === null ? t("changeNoNext") :
                  t("changeNext").replace("{date}", date.format(data.nextCheckAt))}</p>}
                {needsVerification && <Link className={ui.textLink} href={DETOX_REMINDERS}>
                  {t("changeVerifyLink")} <ChevronRight size={15} aria-hidden="true" />
                </Link>}
              </div>
              {(!needsVerification || data.alerts) && <button type="button" role="switch" aria-checked={data.alerts}
                aria-labelledby="change-alerts" aria-describedby="change-alerts-help" disabled={!!busy}
                className={styles.toggle} onClick={() => onAlerts(selected.id, !data.alerts)}>
                {saving ? <LoaderCircle className={ui.spin} size={18} aria-hidden="true" /> : <span />}
              </button>}
            </div>}
        </>}
    </>}
  </section>;
}
