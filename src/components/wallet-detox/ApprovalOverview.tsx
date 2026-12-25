"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronRight, ScanSearch, Wallet } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import type { WalletDetoxReport } from "@/lib/wallet-detox";
import type { EvmDetoxReport } from "@/lib/evm-detox";
import { hasFlawOnly } from "@/lib/compromised-spenders";
import { monitorText, type DetoxMonitorKey } from "./DetoxMonitorCopy";
import { DETOX_WATCHLIST } from "./WalletDetoxShell";
import styles from "./ApprovalOverview.module.css";

type Report = WalletDetoxReport | EvmDetoxReport;

function abbreviate(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export default function ApprovalOverview({ report, onFind, onSelect }: {
  report: Report | null;
  onFind(): void;
  onSelect(key: string): void;
}) {
  const { lang } = useSiteLanguage();
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  const [unlimitedOnly, setUnlimitedOnly] = useState(false);
  const evm = report && "chainFamily" in report ? report : null;
  const solana = report && "cluster" in report ? report : null;
  const network = evm?.networkName ?? (solana?.cluster === "devnet" ? "Solana Devnet" : "Solana");
  const approvals = evm ? evm.findings.map(item => ({
    id: item.id,
    asset: item.tokenSymbol || abbreviate(item.tokenAddress),
    title: item.spenderLabel || abbreviate(item.spenderAddress),
    unlimited: item.isUnlimited,
    exploited: Boolean(item.exploited),
    flawOnly: Boolean(item.exploited && hasFlawOnly(item.exploited)),
  })) : (solana?.findings ?? []).filter(item => item.delegate && item.delegatedAmountRaw && item.delegatedAmountRaw !== "0").map(item => ({
    id: item.tokenAccount,
    asset: item.symbol || abbreviate(item.mint),
    title: item.name || item.symbol || abbreviate(item.mint),
    unlimited: item.isUnlimitedAllowance,
    exploited: false,
    flawOnly: false,
  }));
  const unlimited = approvals.filter(item => item.unlimited);
  const items = unlimitedOnly ? unlimited : approvals;
  const atRisk = (evm?.findings ?? []).filter(item => item.exploited);
  const incident = (atRisk.find(item => item.exploited?.onThisNetwork) ?? atRisk[0])?.exploited;
  const exploitedNote = incident && t(hasFlawOnly(incident) ? "exploitedFlaw" : incident.onThisNetwork ? "exploitedCopy" : "exploitedElsewhere")
    .replace("{name}", incident.label)
    .replace("{date}", new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(incident.reportedOn)))
    .replace("{networks}", incident.exploitedOn.join(", "))
    .replace("{network}", network)
    .replace("{assets}", atRisk.filter(item => item.exploited?.label === incident.label)
      .map(item => item.tokenSymbol || abbreviate(item.tokenAddress)).join(", "));
  const indexNote = evm?.approvalIndex && t(({
    complete: "indexComplete", partial: "indexPartial", unavailable: "indexUnavailable", unsupported: "indexUnsupported",
  } as const)[evm.approvalIndex.status]).replace("{network}", network);
  const headline = !report ? t("scanHeading") : !report.scanComplete ? t("partialTitle")
    : unlimited.length === 1 ? t("reviewOne") : unlimited.length > 1 ? t("reviewCount").replace("{count}", String(unlimited.length))
    : approvals.length ? t("approvalCount").replace("{count}", String(approvals.length)) : t("noApprovals");
  const note = !report ? t("scanHint") : !report.scanComplete ? t("partialCopy")
    : unlimited.length ? t("unlimitedHint").replace("{asset}", unlimited[0].asset) : null;
  const watchHref = report && solana?.cluster !== "devnet"
    ? DETOX_WATCHLIST + "&" + new URLSearchParams({ address: report.walletAddress, network: evm?.chainKey ?? "solana" })
    : null;

  return <>
    <h1 className={styles.title}>{t("walletApprovals")}</h1>
    {report && <div className={styles.walletTools}>
      <button type="button" className={styles.walletLine} onClick={onFind}>
        <Wallet size={16} aria-hidden="true" />{abbreviate(report.walletAddress)} <span>· {network}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {watchHref && <Link href={watchHref}>{t("watchThisWallet")}</Link>}
    </div>}
    <section className={`${styles.summary} ${incident ? styles.alert : ""}`} aria-labelledby="approval-summary" role={incident ? "alert" : undefined}>
      <div className={styles.summaryBody}><div>
        <h2 id="approval-summary">{incident ? t("exploitedTitle") : headline}</h2>
        {(exploitedNote || note) && <p>{exploitedNote || note}</p>}
        {incident && <a className={styles.incidentLink} href={incident.reportUrl} target="_blank" rel="noreferrer">{t("exploitedReport")}</a>}
      </div><img src="/images/wallet-detox/approval-wallet.webp" width={640} height={640} alt="" fetchPriority="high" /></div>
      {!report
        ? <button type="button" className={styles.summaryAction} onClick={onFind}>{t("findWallet")} <ScanSearch size={18} aria-hidden="true" /></button>
        : incident ? <button type="button" className={styles.summaryAction} onClick={() => onSelect(atRisk[0].id)}>
          {t("exploitedAction")} <ArrowRight size={18} aria-hidden="true" />
        </button>
        : approvals.length > 0 && <a className={styles.summaryAction} href="#app-approvals" onClick={() => setUnlimitedOnly(unlimited.length > 0)}>
          {t("reviewApprovals")} <ArrowRight size={18} aria-hidden="true" />
        </a>}
    </section>
    {indexNote && <p className={styles.indexNote}>{indexNote}</p>}
    {report && approvals.length > 0 && <section className={styles.approvalList} id="app-approvals" aria-labelledby="app-approvals-title">
      <div className={styles.listHead}>
        <h2 id="app-approvals-title">{t("appApprovals")}</h2>
        <select aria-label={t("scope")} value={unlimitedOnly ? "unlimited" : "all"} onChange={event => setUnlimitedOnly(event.target.value === "unlimited")}>
          <option value="all">{t("allShort")}</option>
          <option value="unlimited">{t("unlimitedShort")}</option>
        </select>
      </div>
      {items.length ? <ul>{items.map(item => <li key={item.id}>
        <button type="button" className={styles.approvalRow} onClick={() => onSelect(item.id)}>
          <span className={styles.assetIcon}><Wallet size={18} aria-hidden="true" /></span>
          <span className={styles.rowCopy}><strong>{item.title}</strong><small>{item.asset} · {network}</small></span>
          <span className={item.exploited ? styles.exploited : item.unlimited ? styles.unlimited : styles.limited}>
            {t(item.flawOnly ? "unsafeShort" : item.exploited ? "exploitedShort" : item.unlimited ? "unlimitedShort" : "limitedShort")}
          </span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </li>)}</ul> : <p className={styles.empty}>{t("noneUnlimited")}</p>}
    </section>}
  </>;
}
