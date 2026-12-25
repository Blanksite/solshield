"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { useWalletCopy } from "./WalletText";
import { walletText } from "./wallet-copy";
import type { SiteLanguage } from "@/lib/site-language";

import Link from "next/link";
import ReportAgent from "@/components/ReportAgent";
import { incidentScope, reviewIncident } from "@/lib/report-agent-evidence";
import { ArrowDownToLine, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TerminalWalletTarget } from "@/lib/wallet-terminal-links";
import { authorityLabel, evidenceLimit, type IncidentReport, type IncidentNetwork, type IncidentTransfer } from "@/lib/wallet-incident";
import FundFlow, { getEvents } from "./FundFlow";
import TraceFurther from "./TraceFurther";
import { isTraceNetwork } from "@/lib/incident-trace-types";
import ShareIncidentReport, { mergeAddedReceipts, withAddedReceipts } from "./ShareIncidentReport";
import WalletTimeline from "./WalletTimeline";
import { walletWindows } from "@/lib/incident-timeline";
import ExampleFundFlow from "./ExampleFundFlow";
import TransferReader from "./TransferReader";
import TransferAmount from "./TransferAmount";
import PattCase from "./PattCase";
import MamahCase from "./MamahCase";
import { TransactionFinding } from "./Eip7702RelayAutopsyPanel";
import type { UniversalTxAutopsyReport } from "@/lib/tx-autopsy";
import IncidentIntake, { type WalletExample } from "./IncidentIntake";
import CompareGuardReview from "./CompareGuardReview";
import { AttachedContractWarning } from "./AttachedContractNotice";
import { summarizeAttachedContracts } from "@/lib/attached-contracts";
import s from "./wallet-incident.module.css";
import reading from "./incident-reading.module.css";
import permission from "./permission-check.module.css";

const statusLabel = {
  success: "This transaction went through",
  failed: "This transaction failed",
  pending: "This transaction is still pending",
  "metadata-unavailable": "The outcome is still unclear",
};

const approvalLabel: Record<IncidentReport["approvals"][number]["action"], string> = {
  approve: "Permission to spend tokens granted",
  revoke: "Permission to spend tokens removed",
  "change-owner": "Token-account owner changed",
  allowance: "Token spending limit recorded",
  "nft-approval": "NFT permission recorded",
  "operator-approved": "Permission granted for a collection",
  "operator-revoked": "Permission removed for a collection",
};

function explorer(base: string, kind: "tx" | "address", value: string) {
  return base + "/" + kind + "/" + encodeURIComponent(value);
}

function Address({ base, value }: { base: string; value: string }) {
  return <a className={s.address} href={explorer(base, "address", value)} target="_blank" rel="noreferrer"><code>{value}</code><ArrowUpRight size={13} aria-hidden="true" /></a>;
}

function transferPerspective(transfer: IncidentTransfer, wallet: string | null) {
  if (!wallet) return "Transfer";
  const sent = transfer.source === wallet || transfer.sourceOwner === wallet;
  const received = transfer.destination === wallet || transfer.destinationOwner === wallet;
  if (sent && received) return "Within the selected wallet";
  if (sent) return "Sent from the selected wallet";
  if (received) return "Received by the selected wallet";
  return transfer.mint === wallet ? "Involves the selected token" : "Selected address is listed under permissions";
}

function transactionSummary(report: IncidentReport, transferCount: number, approvalCount: number, lang: SiteLanguage) {
  const text = (message: string, values?: Record<string, string | number>) => walletText(lang, message, values);
  if (report.status === "pending") return text("The network has not finished processing this transaction. Check again later for the final amount and destination.");
  if (report.status === "metadata-unavailable") return text("The network returned too little information to confirm what happened. Open the original transaction to check its latest status.");
  if (report.status === "failed") return text("The network marked this attempt as failed. A network fee may still have been charged.");
  if (report.wallet && !report.walletObserved) return text("We found the transaction, but the selected address does not appear in the records we could read. Check the address and the network.");
  const scope = report.wallet ? " " + text("for the selected address") : "";
  if (transferCount) return text("Transfers found{scope}: {count}. Compare the amounts and addresses below with what you expected.", {count: transferCount, scope});
  if (approvalCount) return text("This record shows a change to permissions{scope}. We could not identify a transfer{scope} in this transaction.", {scope});
  return text("We could not identify a transfer{scope} in this record. Some kinds of activity only appear as balance changes or in the original transaction.", {scope});
}

function detoxHref(report: IncidentReport, wallet: string) {
  const params = new URLSearchParams({ address: wallet, network: report.network });
  return "/wallet-detox?" + params.toString();
}

function timestamp(seconds: number | null) {
  const date = seconds === null ? null : new Date(seconds * 1000);
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : "Unavailable";
}

function downloadEvidence(report: IncidentReport) {
  const { shareProof: _shareProof, ...receipt } = report;
  const evidence = {
    schemaVersion: 2,
    commitment: report.network === "solana" ? "finalized" : report.status === "pending" ? "pending" : "rpc observation",
    explorer: explorer(report.explorerBase, "tx", report.signature),
    ...receipt,
    timeUtc: timestamp(report.time),
    evidenceLimit,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2) + "\n"], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "solshield-incident-" + report.signature.slice(0, 12) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Evidence({ report }: { report: IncidentReport }) {
  const { lang, t: tr } = useWalletCopy();
  const [added, setAdded] = useState<IncidentReport[]>([]);
  const { wallet } = report;
  const solana = report.network === "solana";
  const { transfers, approvals, balances } = incidentScope(report);
  const detoxOwners = new Set<string>();
  for (const transfer of transfers) {
    if (transfer.sourceOwner && transfer.authorityType === "delegate") detoxOwners.add(transfer.sourceOwner);
  }
  for (const approval of approvals) {
    if (approval.owner && approval.action === "approve") detoxOwners.add(approval.owner);
  }
  const detoxAddress = wallet && detoxOwners.has(wallet) ? wallet : null;

  return (
    <section className={s.report} aria-labelledby="report-title">
      <header className={s.reportHeader}>
        <div>
          <p className={s.sectionLabel}>{tr("{network} transaction", {network: report.networkLabel})}</p>
          <h2 id="report-title" tabIndex={-1}>{tr(statusLabel[report.status])}</h2>
        </div>
        <div className={s.actions}>
          <a href={explorer(report.explorerBase, "tx", report.signature)} target="_blank" rel="noreferrer">{tr("Open original transaction")} <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </header>
      {report.attachedContract && <div className={s.attached}>
        <p><strong>{tr("This transaction asked to attach a contract we don’t recognize to a wallet.")}</strong></p>
        <p>{tr("Once attached, the contract can move funds from that wallet. Setting this up takes a signature from the wallet’s own key, so it did not come from an old token approval.")}</p>
        <p><Address base={report.explorerBase} value={report.attachedContract} /></p>
      </div>}
      <p className={reading.lead}>{transactionSummary(report, transfers.length, approvals.length, lang)}</p>
      {report.status === "success" && transfers.length > 0 && <TransferReader
        title={tr("Follow the transfers")}
        report={report}
        items={transfers.map(t => ({
          key: t.instruction, signature: report.signature, time: report.time,
          transfer: t,
          perspective: wallet ? tr(transferPerspective(t, wallet)) : undefined,
        }))}
      />}
      {report.status === "success" && approvals.length > 0 && <p className={reading.permission}><strong>{tr("Wallet permissions")}</strong>{tr(approvalLabel[approvals[0].action])}.{approvals.length > 1 && " " + tr("This transaction contains {count} permission records.", {count: approvals.length})} {tr("See transaction details for the addresses involved.")}</p>}
      {wallet && !report.walletObserved && report.status !== "success" && <p className={s.note}>{tr("The selected address does not appear in the available records.")}</p>}
      {detoxAddress && <Link className={s.detox} href={detoxHref(report, detoxAddress)}>{tr("Review current spending permissions")} <ArrowUpRight size={15} aria-hidden="true" /></Link>}
      {(report.status === "success" || report.status === "failed") && <ShareIncidentReport receipts={withAddedReceipts([{
        report, transferInstructions: wallet ? transfers.map(t => t.instruction) : undefined,
      }], added)} />}
      {report.status === "success" && <FundFlow key={report.signature} report={report} transfers={transfers}
        additionalEvents={added.flatMap(item => getEvents(item, item.transfers))}
        onAddReceipts={receipts => setAdded(current => mergeAddedReceipts(current, receipts))} />}
      {report.status === "success" && isTraceNetwork(report.network) && <TraceFurther report={report} />}
      {report.status === "success" && transfers.length > 0 && <WalletTimeline windows={walletWindows([{report, transfers}])} />}
      <details className={reading.disclosure}><summary>{tr("Transaction details and full addresses")}</summary>
      <p className={s.reference}><span>{tr("Transaction ID")}</span> <code>{report.signature}</code></p>
      <dl className={s.summary}>
        <div><dt>{tr("Recorded at (UTC)")}</dt><dd>{report.time === null ? tr("Unavailable") : timestamp(report.time)}</dd></div>
        <div><dt>{solana ? <WalletLabel value={"Slot"} /> : tr("Block")}</dt><dd>{report.slot?.toLocaleString(lang) ?? tr("Unavailable")}</dd></div>
        <div><dt>{tr("Network fee")}</dt><dd>{report.fee === null ? tr("Unavailable") : report.fee + " " + report.nativeSymbol}</dd></div>
      </dl>

      {report.notes.length > 0 && <ul className={s.notes}>
        {report.notes.map(note => <li key={note}><WalletLabel value={note} source /></li>)}
      </ul>}

      <section className={s.group} aria-labelledby="signers-title">
        <h3 id="signers-title">{solana ? tr("Transaction signers") : tr("Transaction sender")}</h3>
        {report.signers.length ? <ul className={s.signers}>{report.signers.map(signer => (
          <li key={signer}><Address base={report.explorerBase} value={signer} />{solana && signer === report.feePayer && <span className={s.badge}>{tr("Fee payer")}</span>}</li>
        ))}</ul> : <p>{tr("The network did not return a signing or sending address.")}</p>}
      </section>

      {report.status === "success" && <>
        <section className={s.group} aria-labelledby="transfers-title">
          <h3 id="transfers-title">{solana ? tr("Transfers") : tr("Transfer evidence")}{wallet ? (" " + tr("involving this address")) : ""}</h3>
          {transfers.length ? <ol className={s.items}>{transfers.map(t => {
            return (
              <li key={t.instruction}>
                <div className={s.itemHeading}>
                  <TransferAmount transfer={t} report={report} fullContract />
                  <span className={s.badge}>{!wallet ? (solana ? (tr("Instruction") + " ") : tr("Receipt") + " · ") + t.instruction : tr(transferPerspective(t, wallet))}</span>
                </div>
                <div className={s.row}><span>{solana && t.asset === "token" ? tr("Source token account") : tr("Source")}</span><Address base={report.explorerBase} value={t.source} /></div>
                {t.sourceOwner && <div className={s.row}><span>{tr("Source owner")}</span><Address base={report.explorerBase} value={t.sourceOwner} /></div>}
                <div className={s.row}><span>{solana && t.asset === "token" ? tr("Destination token account") : tr("Destination")}</span><Address base={report.explorerBase} value={t.destination} /></div>
                {t.destinationOwner && <div className={s.row}><span>{tr("Destination owner")}</span><Address base={report.explorerBase} value={t.destinationOwner} /></div>}
                {t.authority && <div className={s.row}><span><WalletLabel value={authorityLabel(t)} /></span><Address base={report.explorerBase} value={t.authority} /></div>}
                {t.approvalInstruction && <p className={s.note}>{tr("Matching delegate approval at instruction {id} in this transaction.", {id: t.approvalInstruction})}</p>}
                {t.authorityType === "delegate" && !t.approvalInstruction && <p className={s.note}>{tr("Delegate used. The original approval was not verified by this lookup.")}</p>}
                {t.authorityType === "other" && <p className={s.note}>{tr("This Token-2022 instruction uses an authority other than the account owner. The kind of authority is unverified.")}</p>}
                {t.authorityType === "transfer-from" && <p className={s.note}>{tr("The sender called transferFrom on the token contract and the receipt logged a matching transfer. The original authorization and its mechanism were not established.")}</p>}
                {t.sourceOwner && t.authorityType === "delegate" && t.sourceOwner !== detoxAddress &&
                  <Link className={s.detox} href={detoxHref(report, t.sourceOwner)}>{tr("Check current wallet approvals")} <ArrowUpRight size={15} aria-hidden="true" /></Link>}
                {t.authorityType === "transfer-from" &&
                  <Link className={s.detox} href={detoxHref(report, t.source)}>{tr("Check current wallet approvals")} <ArrowUpRight size={15} aria-hidden="true" /></Link>}
              </li>
            );
          })}</ol> : <p>{tr("No supported transfers were identified")}{wallet ? (" " + tr("for this address")) : ""}.{solana ? (" " + tr("Balance changes can still appear below.")) : ""}</p>}
        </section>

        {approvals.length > 0 && <section className={s.group} aria-labelledby="approval-title">
          <h3 id="approval-title">{solana ? tr("Permission changes") : tr("Token permission events")}</h3>
          <ol className={s.items}>{approvals.map(a => <li key={a.instruction}>
            <div className={s.itemHeading}><strong>{tr(approvalLabel[a.action])}</strong><span className={s.badge}>{solana ? (tr("Instruction") + " ") : tr("Receipt") + " · "}{a.instruction}</span></div>
            <div className={s.row}><span>{solana ? tr("Token account") : tr("Token contract")}</span><Address base={report.explorerBase} value={a.account} /></div>
            {!solana && a.owner && <div className={s.row}><span>{tr("Owner in event")}</span><Address base={report.explorerBase} value={a.owner} /></div>}
            {a.target && <div className={s.row}><span>{solana ? a.action === "approve" ? tr("Delegate") : tr("New owner") : a.action === "allowance" ? tr("Spender") : tr("Approved address")}</span><Address base={report.explorerBase} value={a.target} /></div>}
            {a.mint && <div className={s.row}><span><WalletLabel value={"Mint"} /></span><Address base={report.explorerBase} value={a.mint} /></div>}
            {a.tokenId !== undefined && <p className={s.note}>NFT #{a.tokenId}</p>}
            {a.amount !== undefined && <p className={s.note}>{solana ? tr("Allowance granted for") + " " : tr("Allowance reported by this event") + " · "}{a.unlimited ? tr("Unlimited (uint256 maximum)") : a.amount + " " + (a.unit ?? "tokens")}</p>}
            {(a.action === "approve" || a.action === "allowance") && a.owner && a.owner !== detoxAddress &&
              <Link className={s.detox} href={detoxHref(report, a.owner)}>{tr("Check current wallet approvals")} <ArrowUpRight size={15} aria-hidden="true" /></Link>}
          </li>)}</ol>
        </section>}

        {balances.length > 0 && <section className={s.group} aria-labelledby="balance-title">
          <h3 id="balance-title">{tr("Net balance changes")}</h3>
          <p>{tr("Reported SOL balances can include fees and rent. Token balances are shown per account.")}</p>
          <ul className={s.items}>{balances.map(b => <li key={b.account + (b.mint ?? "")}>
            <strong>{b.delta.startsWith("-") ? b.delta : "+" + b.delta} {b.mint ? <WalletLabel value={"tokens"} /> : "SOL"}</strong>
            <div className={s.row}><span>{tr("Account")}</span><Address base={report.explorerBase} value={b.account} /></div>
            {b.mint && <div className={s.row}><span><WalletLabel value={"Mint"} /></span><Address base={report.explorerBase} value={b.mint} /></div>}
          </li>)}</ul>
        </section>}
      </>}

      <div className={s.actions}><button type="button" onClick={() => downloadEvidence(report)}><ArrowDownToLine size={15} aria-hidden="true" /> {tr("Download full record (JSON)")}</button></div>
      </details>
      <details className={reading.disclosure}><summary>{tr("Ask about this transaction")}</summary>
        <ReportAgent agent="incident" brief={reviewIncident(report)} signature={solana && report.status === "success" ? report.signature : undefined} />
      </details>
      <p className={reading.limit}>{tr("These records can show which addresses took part. They cannot tell us who held the keys or whether the wallet owner meant to approve the action.")}</p>
    </section>
  );
}

export default function IncidentForm({ networks, beforeIntake, initialWallet }: {
  networks: { key: IncidentNetwork; label: string; explorer: string }[];
  beforeIntake?: ReactNode;
  initialWallet?: TerminalWalletTarget;
}) {
  const { t: tr } = useWalletCopy();
  const [report, setReport] = useState<IncidentReport | UniversalTxAutopsyReport | null>(null);
  const [example, setExample] = useState<WalletExample | null>(null);
  const headingTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("example");
    if (requested === "flow" || requested === "patt" || requested === "mamahramonu") setExample(requested);
  }, []);

  function focusReport() {
    requestAnimationFrame(() => {
      const container = headingTarget.current;
      const heading = container?.querySelector<HTMLElement>("h2, h3");
      if (heading) heading.setAttribute("tabindex", "-1");
      (heading ?? container)?.focus();
    });
  }

  return (
    <>
      <IncidentIntake networks={networks} beforeForm={beforeIntake} initialWallet={initialWallet} showingReport={Boolean(report && !example)} onStart={() => {
        setReport(null); setExample(null);
      }} onInspect={item => {
        setExample(null); setReport(item); focusReport();
      }} onExample={value => {
        setExample(value); focusReport();
      }} />
      <div ref={headingTarget} tabIndex={-1}>
        {example === "patt" && <PattCase />}
        {example === "flow" && <ExampleFundFlow />}
        {example === "mamahramonu" && <MamahCase />}
        {example && <div className={s.exampleReturn}>
          {report && <button type="button" onClick={() => { setExample(null); focusReport(); }}>{tr("Return to my report")}</button>}
          <a href="#incident-wizard" onClick={() => setExample(null)}>{tr("Back to my check")}</a>
        </div>}
        {!example && report && ("chainFamily" in report
          ? <>
              {report.eip7702WalletScan && <AttachedContractWarning result={summarizeAttachedContracts(report.eip7702WalletScan)} />}
              <div className={s.report}><div className={permission.panel}><TransactionFinding report={report} /></div></div>
            </>
          : <div key={report.network + "/" + report.signature + "/" + (report.wallet ?? "")}>
              <Evidence report={report} />
              {report.network === "solana" && <CompareGuardReview signature={report.signature}
                explorer={explorer(report.explorerBase, "tx", report.signature)} />}
            </div>)}
      </div>
    </>
  );
}

