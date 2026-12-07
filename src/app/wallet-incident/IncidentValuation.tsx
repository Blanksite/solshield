"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { useWalletCopy } from "./WalletText";

import { ArrowUpRight } from "lucide-react";
import type { SharedIncidentReport } from "@/lib/incident-share-store";
import s from "./report/[id]/report.module.css";

export default function IncidentValuation({ valuation, sourcePost }: {
  valuation: NonNullable<SharedIncidentReport["valuation"]>; sourcePost?: string;
}) {
  const { t } = useWalletCopy();
  return <section className={s.valuation} aria-label={t("Estimated value of direct token transfers")}>
    <div className={s.valuationHeader}>
      <h2>{t("Estimated token outflow")}</h2>
      <strong>≈ ${valuation.estimatedUsd}</strong>
    </div>
    <p><WalletLabel value={valuation.scope} source /></p>
    <dl className={s.valuationBreakdown}>
      <div><dt>{t("USDC and USDT at $1 each")}</dt><dd>${valuation.stablecoinUsd}</dd></div>
      <div><dt>{t("FXIon at ${price} per token", {price: valuation.fxionUnitUsd})}</dt><dd>≈ ${valuation.fxionUsd}</dd></div>
    </dl>
    <p className={s.recipient}>{t("First recipient")} <code>{valuation.recipient}</code></p>
    <div className={s.sources}>
      <a href={valuation.sourceUrl} target="_blank" rel="noopener noreferrer">{t("FXIon pool price before withdrawal")} <ArrowUpRight size={14} aria-hidden="true" /></a>
      {sourcePost && <a href={sourcePost} target="_blank" rel="noopener noreferrer">{t("Original incident post on X")} <ArrowUpRight size={14} aria-hidden="true" /></a>}
    </div>
  </section>;
}
