"use client";

import type { IncidentReport, IncidentTransfer } from "@/lib/wallet-incident";
import { useWalletCopy } from "./WalletText";
import { transferAmountView } from "./transfer-amount";
import s from "./transfer-reader.module.css";

type Props = {
  transfer: IncidentTransfer;
  report: Pick<IncidentReport, "network" | "nativeSymbol" | "explorerBase">;
  amountClassName?: string;
  fullContract?: boolean;
};

export default function TransferAmount({ transfer, report, amountClassName, fullContract }: Props) {
  const { lang, t } = useWalletCopy();
  const { headline, labelSource, estimateNote, raw } = transferAmountView(transfer, report.nativeSymbol, lang);
  const label = transfer.unit === "base units" && !transfer.currentTokenAmount && transfer.tokenSymbol
    ? [transfer.tokenName, transfer.tokenSymbol].filter(Boolean).join(" · ") : transfer.tokenName;
  const contract = transfer.mint;
  const contractUrl = contract && report.explorerBase + (report.network === "tron" ? "/#/contract/" : "/address/") + encodeURIComponent(contract);
  return <div className={s.quantity}>
    <strong className={amountClassName}><bdi>{headline}</bdi></strong>
    {(label || labelSource || contractUrl) && <div className={s.identity}>
      {label && <bdi>{label}</bdi>}
      {labelSource && <small>{labelSource}</small>}
      {contract && contractUrl && <a href={contractUrl} target="_blank" rel="noreferrer" title={contract}
        aria-label={t(report.network === "solana" ? "Mint" : "Token contract") + " " + contract}>
        {t(report.network === "solana" ? "Mint" : "Token contract")} <code>{fullContract || contract.length <= 18 ? contract : contract.slice(0, 8) + "…" + contract.slice(-6)}</code>
      </a>}
    </div>}
    {estimateNote && <p className={s.amountNote}>{estimateNote}</p>}
    {raw != null && <details className={s.rawAmount}><summary>{t("Raw amount in base units")}</summary><code>{raw}</code></details>}
  </div>;
}
