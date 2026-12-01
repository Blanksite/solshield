import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { getMamahReportRevision, loadSharedIncidentReport } from "@/lib/incident-case-revision";
import { mamahramonuTrace } from "@/lib/incident-trace-mamahramonu";
import { incidentAmount, type IncidentReport, type IncidentTransfer } from "@/lib/wallet-incident";
import { bscTraceLink, formatUtc, receiptLink, receiptTime, reportOrigin, reportSummary, shortRef } from "./presentation";
import IncidentValuation from "../../IncidentValuation";
import TraceFurther from "../../TraceFurther";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import s from "./report.module.css";

export const dynamic = "force-dynamic";
const load = cache(loadSharedIncidentReport);
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const report = await load(id);
  if (!report) return { title: "Report unavailable | SolShield", robots: { index: false }, openGraph: null, twitter: null };
  const origin = reportOrigin((await headers()).get("host"));
  const url = origin + "/wallet-incident/report/" + encodeURIComponent(report.id);
  const { description, receiptCount } = reportSummary(report);
  const image = { url: url + "/preview", width: 1200, height: 630, alt: report.title + " • " + (report.valuation ? description : receiptCount) };
  return {
    title: report.title + " | SolShield", description, alternates: { canonical: url },
    robots: { index: false, follow: false },
    openGraph: { type: "article", siteName: "SolShield", title: report.title, description, url, images: [image] },
    twitter: { card: "summary_large_image", creator: "@usesolshield", title: report.title, description, images: [image] },
  };
}

const statusLabels: Record<IncidentReport["status"], string> = {
  success: "Succeeded", failed: "Failed", pending: "Pending", "metadata-unavailable": "Execution data unavailable",
};
const approvalLabels: Record<IncidentReport["approvals"][number]["action"], string> = {
  approve: "Delegate approved", revoke: "Delegation revoked", "change-owner": "Token-account owner changed",
  allowance: "Token allowance", "nft-approval": "NFT approval", "operator-approved": "Collection operator approved",
  "operator-revoked": "Collection operator revoked",
};

function Address({ receipt, value }: { receipt: IncidentReport; value: string }) {
  return <a className={s.address} href={receipt.explorerBase + "/address/" + encodeURIComponent(value)}
    target="_blank" rel="noopener noreferrer" title={value}><code>{value}</code></a>;
}

function Movement({ receipt, transfer }: { receipt: IncidentReport; transfer: IncidentTransfer }) {
  return <li className={s.movement}>
    <div className={s.amount}><strong>{incidentAmount(transfer, receipt.nativeSymbol)}</strong>
      {transfer.mint && <span>Token <a href={receipt.explorerBase + "/address/" + encodeURIComponent(transfer.mint)}
        target="_blank" rel="noopener noreferrer" title={transfer.mint}>{shortRef(transfer.mint)}</a></span>}</div>
    <div className={s.path}>
      <div><span className={s.field}>From</span><Address receipt={receipt} value={transfer.source} />
        {transfer.sourceOwner && transfer.sourceOwner !== transfer.source &&
          <span className={s.owner}>Owner <Address receipt={receipt} value={transfer.sourceOwner} /></span>}</div>
      <a className={s.arrow} href={receiptLink(receipt)} target="_blank" rel="noopener noreferrer"
        aria-label={"Open transfer receipt " + receipt.signature}><ArrowRight size={17} aria-hidden="true" /></a>
      <div><span className={s.field}>To</span><Address receipt={receipt} value={transfer.destination} />
        {transfer.destinationOwner && transfer.destinationOwner !== transfer.destination &&
          <span className={s.owner}>Owner <Address receipt={receipt} value={transfer.destinationOwner} /></span>}</div>
    </div>
  </li>;
}

function Receipt({ receipt }: { receipt: IncidentReport }) {
  const tx = receiptLink(receipt);
  const bscTrace = bscTraceLink(receipt);
  const haveDetails = receipt.approvals.length > 0 || receipt.balances.length > 0 || receipt.signers.length > 0 ||
    receipt.slot !== null || receipt.fee !== null || Boolean(receipt.wallet);
  return <li className={s.receipt}>
    <div className={s.line}><time dateTime={receipt.time === null ? undefined : new Date(receipt.time * 1000).toISOString()}>{receiptTime(receipt.time)}</time>
      <span>{receipt.networkLabel} · {statusLabels[receipt.status]}</span></div>
    <div className={s.explorers}>
      <a className={s.tx} href={tx} target="_blank" rel="noopener noreferrer">{bscTrace ? "BscScan" : "View transaction"} <code>{shortRef(receipt.signature)}</code><ArrowUpRight size={15} aria-hidden="true" /></a>
      {bscTrace && <a className={s.tx} href={bscTrace} target="_blank" rel="noopener noreferrer"
        aria-label={"View transaction " + receipt.signature + " on BSCTrace"}>BSCTrace <ArrowUpRight size={15} aria-hidden="true" /></a>}
    </div>
    {receipt.transfers.length > 0
      ? <ul className={s.moves}>{receipt.transfers.map((t, i) => <Movement key={i} receipt={receipt} transfer={t} />)}</ul>
      : <p className={s.noTransfer}>No transfer rows in this snapshot for this receipt.</p>}
    {receipt.notes.map((note, i) => <p className={s.note} key={i}>{note}</p>)}
    {haveDetails && <details className={s.details}><summary>Receipt details</summary>
      <dl>
        <dt>Transaction</dt><dd><a href={tx} target="_blank" rel="noopener noreferrer"><code>{receipt.signature}</code></a></dd>
        {receipt.slot !== null && <><dt>{receipt.network === "solana" ? "Slot" : "Block"}</dt><dd>{receipt.slot.toLocaleString("en-US")}</dd></>}
        {receipt.fee !== null && <><dt>Network fee</dt><dd>{receipt.fee} {receipt.nativeSymbol}</dd></>}
        {receipt.wallet && <><dt>Wallet in scope</dt><dd><Address receipt={receipt} value={receipt.wallet} /></dd></>}
        {receipt.signers.map(signer => <div className={s.pair} key={signer}><dt>{receipt.network === "solana" ? "Signer" : "Sender"}</dt>
          <dd><Address receipt={receipt} value={signer} /></dd></div>)}
      </dl>
      {receipt.approvals.length > 0 && <><h3>Approval evidence</h3><ul>{receipt.approvals.map((approval, i) =>
        <li key={i}>{approvalLabels[approval.action]} · <Address receipt={receipt} value={approval.account} />
          {approval.target && <> → <Address receipt={receipt} value={approval.target} /></>}
          {approval.amount !== undefined && <> · {approval.amount} {approval.unit}</>}
          {approval.tokenId !== undefined && <> · NFT #{approval.tokenId}</>}
        </li>)}</ul></>}
      {receipt.balances.length > 0 && <><h3>Balance changes</h3><ul>{receipt.balances.map((b, i) => <li key={i}>
        <Address receipt={receipt} value={b.account} /> · {b.delta} {b.mint ? <>tokens · <Address receipt={receipt} value={b.mint} /></> : receipt.nativeSymbol}</li>)}</ul></>}
    </details>}
  </li>;
}

export default async function SharedIncidentPage({ params }: Props) {
  const report = await load((await params).id);
  if (!report) notFound();
  const { networks, receiptCount } = reportSummary(report);
  const revision = getMamahReportRevision(report.id);
  const savedTrace = revision?.kind === "current" ? mamahramonuTrace() : undefined;
  return <main className={`solshield-subpage ${s.page}`} lang="en"><div className={s.shell}>
    <header className={s.nav}><Link className={s.brand} href="/"><img src="/logo.png" height={33} width={33} alt="" /> SolShield</Link>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
        <Link href="/wallet-incident"><ArrowLeft size={15} aria-hidden="true" /> Wallet Incident Analyst</Link>
        <ThemeToggleButton />
      </div></header>
    <article>
      <header className={s.hero}><p className={s.label}>Wallet Incident Analyst</p><h1>{report.title}</h1>
        <p className={s.scope}>{receiptCount} · {networks.join(" / ")}</p>
        <p className={s.saved}>Snapshot saved <time dateTime={report.savedAt}>{formatUtc(new Date(report.savedAt))}</time></p>
      </header>
      {revision?.kind === "previous" && <aside className={s.revision}>
        <strong>This investigation has an expanded report</strong>
        <p>Two earlier transfers on Base and BNB Smart Chain bring the estimated token outflow to about $22.4K.</p>
        <Link href={"/wallet-incident/report/" + revision.currentId}>Open the expanded report <ArrowRight size={15} aria-hidden="true" /></Link>
      </aside>}
      {report.valuation && <IncidentValuation valuation={report.valuation} sourcePost={report.sourcePost} />}
      {savedTrace && <TraceFurther initialResult={savedTrace} />}
      {report.findings && report.findings.length > 0 && <section className={s.section}><h2>Findings</h2>
        <ul className={s.findings}>{report.findings.map((finding, i) => {
          const source = report.receipts.find(r => r.network === finding.network && r.signature === finding.signature);
          // The current page adds Base evidence alongside the original BNB Chain observation.
          const text = savedTrace ? finding.text.replace("The November transfers used legacy transactions.",
            "The checked BNB Chain outflows used legacy transactions. The Base USDC outflow used type 2.") : finding.text;
          return <li key={i}>{text}{source && <> <a href={receiptLink(source)} target="_blank" rel="noopener noreferrer">Source receipt <ArrowUpRight size={13} aria-hidden="true" /></a></>}</li>;
        })}</ul>
      </section>}
      <section className={s.section}><h2>Transaction receipts</h2>
        <p className={s.explainer}>Each arrow opens the transaction behind that transfer. This snapshot covers the selected receipts.</p>
        <ol className={s.timeline}>{report.receipts.map(r => <Receipt key={r.network + r.signature} receipt={r} />)}</ol>
      </section>
    </article>
  </div></main>;
}
