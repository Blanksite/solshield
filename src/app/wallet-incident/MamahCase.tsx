"use client";

import { WalletLabel, WalletUtcTime } from "@/components/tools/WalletLabel";
import { useWalletCopy } from "./WalletText";

import { ArrowUpRight } from "lucide-react";
import { mamahramonuCase } from "@/lib/incident-mamahramonu";
import ShareIncidentReport from "./ShareIncidentReport";
import IncidentValuation from "./IncidentValuation";
import TraceFurther from "./TraceFurther";
import { receiptLink } from "./report/[id]/presentation";
import s from "./wallet-incident.module.css";

export default function MamahCase() {
  const { t } = useWalletCopy();
  return <section className={s.report} aria-labelledby="mamah-title">
    <header className={s.reportHeader}>
      <div>
        <p className={s.sectionLabel}>{t("Saved investigation · Base and BNB Smart Chain")}</p>
        <h2 id="mamah-title" tabIndex={-1}>{t(mamahramonuCase.title)}</h2>
      </div>
    </header>
    <IncidentValuation valuation={mamahramonuCase.valuation} sourcePost={mamahramonuCase.sourcePost} />
    <ShareIncidentReport example="mamahramonu" />
    <TraceFurther />
    <ol className={s.items}>
      {mamahramonuCase.findings.map(finding => {
        const receipt = mamahramonuCase.receipts.find(r => r.network === finding.network && r.signature === finding.signature);
        return <li key={finding.network + finding.signature}>
          {receipt && <div className={s.itemHeading}>
            <strong>{receipt.networkLabel} · <WalletUtcTime when={receipt.time} /></strong>
            <a className={s.detox} href={receiptLink(receipt)} target="_blank" rel="noreferrer"> {t("View transaction")} <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>}
          <p><WalletLabel value={finding.text} source /></p>
        </li>;
      })}
    </ol>
  </section>;
}
