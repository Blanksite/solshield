"use client";

import { useState, type FormEvent } from "react";
import { compareSolTransferReview, readSolTransferReviewCode, type FinalizedSolTransferReview } from "@/lib/solana-review-comparison";
import { useWalletCopy } from "./WalletText";
import s from "./wallet-incident.module.css";

const results = {
  matched: "Matches the review. The finalized transfer has the same sender, recipient, and amount.",
  "different-message": "This signature belongs to a different transaction message.",
  "different-transfer": "The transfer details differ from the review code.",
  failed: "The transaction matches the review message, but it failed on-chain.",
  unavailable: "The finalized record does not contain enough information to compare this transfer.",
};

export default function CompareGuardReview({ signature, explorer }: { signature: string; explorer: string }) {
  const { t } = useWalletCopy();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; fee?: string | null } | null>(null);

  async function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const review = readSolTransferReviewCode(code);
    if (!review) {
      setResult({ text: "Enter the complete review code from Browser Guard." });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/wallet-incident", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature, compareReview: true }),
        signal: AbortSignal.timeout(18_000),
      });
      if (!response.ok) {
        setResult({ text: response.status === 404
          ? "This signature was not found in finalized Solana mainnet history."
          : "The finalized record is temporarily unavailable. Try again shortly." });
        return;
      }
      const record: FinalizedSolTransferReview = await response.json();
      const outcome = compareSolTransferReview(review, record);
      setResult({ text: results[outcome], fee: record.fee });
    } catch {
      setResult({ text: "The finalized record is temporarily unavailable. Try again shortly." });
    } finally {
      setBusy(false);
    }
  }

  return <details className={`${s.form} ${s.optional}`}>
    <summary>{t("Compare with a Browser Guard review")}</summary>
    <form onSubmit={compare}>
      <p>{t("Paste the code you saved before signing. Comparison happens in this browser.")}</p>
      <label htmlFor="guard-review-code">{t("Browser Guard review code")}</label>
      <div className={s.inputRow}>
        <input id="guard-review-code" value={code} required maxLength={230} disabled={busy}
          autoComplete="off" autoCapitalize="none" spellCheck={false}
          onChange={event => { setCode(event.target.value); setResult(null); }} />
        <button className={s.submit} type="submit" disabled={busy}>{t(busy ? "Comparing…" : "Compare transfer")}</button>
      </div>
      {result && <div role="status">
        <p>{t(result.text)}</p>
        {result.fee != null && <p>{t("Network fee")} {result.fee} SOL</p>}
        <a className={s.address} href={explorer} target="_blank" rel="noreferrer">{t("Open transaction")}</a>
      </div>}
    </form>
  </details>;
}
