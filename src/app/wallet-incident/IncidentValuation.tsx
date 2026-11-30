import { ArrowUpRight } from "lucide-react";
import type { SharedIncidentReport } from "@/lib/incident-share-store";
import s from "./report/[id]/report.module.css";

export default function IncidentValuation({ valuation, sourcePost }: {
  valuation: NonNullable<SharedIncidentReport["valuation"]>; sourcePost?: string;
}) {
  return <section className={s.valuation} aria-label="Estimated value of direct token transfers">
    <div className={s.valuationHeader}>
      <h2>Estimated token outflow</h2>
      <strong>≈ ${valuation.estimatedUsd}</strong>
    </div>
    <p>{valuation.scope}</p>
    <dl className={s.valuationBreakdown}>
      <div><dt>USDC and USDT at $1 each</dt><dd>${valuation.stablecoinUsd}</dd></div>
      <div><dt>FXIon at ${valuation.fxionUnitUsd} per token</dt><dd>≈ ${valuation.fxionUsd}</dd></div>
    </dl>
    <p className={s.recipient}>First recipient <code>{valuation.recipient}</code></p>
    <div className={s.sources}>
      <a href={valuation.sourceUrl} target="_blank" rel="noopener noreferrer">FXIon pool price before withdrawal <ArrowUpRight size={14} aria-hidden="true" /></a>
      {sourcePost && <a href={sourcePost} target="_blank" rel="noopener noreferrer">Original incident post on X <ArrowUpRight size={14} aria-hidden="true" /></a>}
    </div>
  </section>;
}
