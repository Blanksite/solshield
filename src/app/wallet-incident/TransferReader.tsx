"use client";

import type { IncidentReport, IncidentTransfer } from "@/lib/wallet-incident";
import TransferAmount from "./TransferAmount";
import { useWalletCopy } from "./WalletText";

import { useId, useState } from "react";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import s from "./transfer-reader.module.css";

export type TransferReaderItem = {
  key: string;
  signature: string;
  transfer: IncidentTransfer;
  time: number | null;
  perspective?: string;
};

type Props = {
  items: TransferReaderItem[];
  report: Pick<IncidentReport, "network" | "networkLabel" | "nativeSymbol" | "explorerBase">;
  title: string;
};

const utcOptions: Intl.DateTimeFormatOptions = {
  day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC", hourCycle: "h23",
};

function addressLabel(address: string, expanded: boolean) {
  return expanded || address.length <= 18 ? address : address.slice(0, 7) + "…" + address.slice(-6);
}

export default function TransferReader({ items, report, title }: Props) {
  const { lang, t } = useWalletCopy();
  const id = useId();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [fullAddresses, setFullAddresses] = useState(false);
  const index = selectedKey === null ? 0 : Math.max(0, items.findIndex(item => item.key === selectedKey));
  const item = items[index];
  if (!item) return null;

  const { source, destination } = item.transfer;
  const base = report.explorerBase.replace(/\/+$/, "");
  const recorded = item.time === null ? null : new Date(item.time * 1000);
  const timestamp = recorded && Number.isFinite(recorded.getTime()) ? recorded : null;

  return <section className={s.reader} aria-labelledby={id + "-title"}>
    <header className={s.header}>
      <h3 id={id + "-title"}>{title}</h3>
      <span className={s.network}>{report.networkLabel}</span>
    </header>
    <div className={s.readout}>
      <div className={s.amountLine}>
        <div>
          <span className={s.field}>{t("Amount transferred")}</span>
          <TransferAmount transfer={item.transfer} report={report} amountClassName={s.amount} />
        </div>
        {item.perspective && <span className={s.perspective}>{item.perspective}</span>}
      </div>
      <div key={item.key} className={s.path} id={id + "-addresses"}>
        <div className={s.endpoint}>
          <span className={s.field}><ArrowUpRight size={15} aria-hidden="true" /> {t("Sent from")}</span>
          <a href={base + "/address/" + encodeURIComponent(source)} target="_blank" rel="noreferrer" title={source}
            aria-label={t("Open sending address {address}", {address: source})}>{addressLabel(source, fullAddresses)}</a>
        </div>
        <span className={s.connector} aria-hidden="true"><ArrowRight size={18} /></span>
        <div className={s.endpoint}>
          <span className={s.field}><ArrowDownLeft size={15} aria-hidden="true" /> {t("Received by")}</span>
          <a href={base + "/address/" + encodeURIComponent(destination)} target="_blank" rel="noreferrer" title={destination}
            aria-label={t("Open receiving address {address}", {address: destination})}>{addressLabel(destination, fullAddresses)}</a>
        </div>
      </div>
      <div className={s.proof}>
        <span>{timestamp ? <time dateTime={timestamp.toISOString()}>{new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, utcOptions).format(timestamp)} UTC</time> : t("Time unavailable")}</span>
        <button type="button" aria-pressed={fullAddresses} aria-controls={id + "-addresses"}
          onClick={() => setFullAddresses(value => !value)}>{fullAddresses ? t("Shorten addresses") : t("Show full addresses")}</button>
      </div>
    </div>
    <footer className={s.actions}>
      {items.length > 1 && <div className={s.navigation} role="group" aria-label={t("Choose a transfer")}>
        <button type="button" disabled={index === 0} aria-label={t("Previous transfer")}
          onClick={() => setSelectedKey(items[index - 1].key)}><ChevronLeft size={16} aria-hidden="true" />{t("Previous")}</button>
        <span className={s.counter} aria-live="polite" aria-atomic="true">{t("Transfer {current} of {total}", {current: index + 1, total: items.length})}</span>
        <button type="button" disabled={index === items.length - 1} aria-label={t("Next transfer")}
          onClick={() => setSelectedKey(items[index + 1].key)}>{t("Next")}<ChevronRight size={16} aria-hidden="true" /></button>
      </div>}
      <a className={s.receipt} href={base + "/tx/" + encodeURIComponent(item.signature)} target="_blank" rel="noreferrer"> {t("Open transaction")} <ArrowUpRight size={15} aria-hidden="true" /></a>
    </footer>
    {items.length > 4 && <label className={s.jump}> {t("Jump to transfer")} <input type="range" min={1} max={items.length} step={1} value={index + 1}
        aria-valuetext={t("Transfer {current} of {total}", {current: index + 1, total: items.length})}
        onChange={event => setSelectedKey(items[Number(event.target.value) - 1].key)} />
    </label>}
  </section>;
}
