"use client";

import { usePanelText } from "./panel-language";

import { useId, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, LoaderCircle, Share2 } from "lucide-react";
import type { IncidentReport } from "@/lib/wallet-incident";
import s from "./share-incident-report.module.css";

export type ReceiptSelection = { report: IncidentReport; transferInstructions?: string[] };
type ShareSource = { receipts: ReceiptSelection[]; example?: never } | { example: "mamahramonu"; receipts?: never };

const receiptKey = (report: IncidentReport) => report.network + "/" + report.signature;

export function withAddedReceipts(checked: ReceiptSelection[], added: IncidentReport[]): ReceiptSelection[] {
  const selected = new Map(checked.map(entry => [receiptKey(entry.report), entry]));
  for (const report of added) selected.set(receiptKey(report), { report });
  return [...selected.values()];
}

export function mergeAddedReceipts(current: IncidentReport[], added: IncidentReport[]) {
  return withAddedReceipts(current.map(report => ({ report })), added).map(entry => entry.report);
}

export default function ShareIncidentReport(source: ShareSource) {
  const key = source.example ?? JSON.stringify(source.receipts.map(({ report, transferInstructions }) => [
    receiptKey(report), report.shareProof, transferInstructions,
  ]));
  return <ShareActions key={key} source={source} />;
}

function ShareActions({ source }: { source: ShareSource }) {
  const panelText = usePanelText();
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyManually, setCopyManually] = useState(false);
  const reportLink = useRef<HTMLAnchorElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const unavailable = source.receipts && (!source.receipts.length || source.receipts.some(({ report }) => !report.shareProof));
  const receiptCount = source.receipts?.length;

  async function publish() {
    if (saving || url || unavailable) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/wallet-incident/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(source),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setMessage(response.status === 429 ? "Too many requests. Please try again shortly."
          : typeof data?.error === "string" ? data.error : "Could not save this report. Please try again.");
        return;
      }
      if (typeof data?.id !== "string" || !/^wi_[a-f0-9]{32}$/.test(data.id)
        || data.path !== "/wallet-incident/report/" + data.id) {
        throw new Error("Invalid share response");
      }
      setUrl(new URL(data.path, window.location.origin).href);
      setMessage("Report link ready.");
      requestAnimationFrame(() => reportLink.current?.focus({ preventScroll: true }));
    } catch {
      setMessage("Could not save this report. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyManually(false);
      setMessage("Report link copied.");
    } catch {
      setCopied(false);
      setCopyManually(true);
      setMessage("Select and copy the report link below.");
      requestAnimationFrame(() => { urlInput.current?.focus(); urlInput.current?.select(); });
    }
  }

  return <div className={s.box} role="group" aria-label={panelText("Share report")}>
    <div className={s.tools}>
      {url ? <>
        <a className={s.control} ref={reportLink} href={url} target="_blank" rel="noreferrer">{panelText("Open shared report")} <ArrowUpRight size={15} aria-hidden="true" /></a>
        <button className={s.control} type="button" onClick={copyLink}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {copied ? panelText("Link copied") : panelText("Copy link")}
        </button>
      </> : <button className={s.control} type="button" onClick={publish} disabled={saving || unavailable} aria-describedby={hintId}>
        {saving ? <LoaderCircle size={15} aria-hidden="true" className={s.spin} /> : <Share2 size={15} aria-hidden="true" />}
        {saving ? panelText("Saving report…") : panelText("Share report")}
      </button>}
      <span className={s.note} id={hintId}>{unavailable ? panelText("Sharing is unavailable for these receipts.")
        : receiptCount ? panelText("Anyone with the link can see the selected receipts ({n}) and their wallet addresses. Wallet history and follow-up branches stay in this workspace.").replace("{n}", String(receiptCount))
        : panelText("Anyone with the link can see this case and the wallet addresses in its receipts.")}</span>
    </div>
    <p className={s.feedback} role="status">{panelText(message)}</p>
    {copyManually && <input className={s.link} aria-label={panelText("Report link")} readOnly ref={urlInput} value={url} onFocus={e => e.currentTarget.select()} />}
  </div>;
}
