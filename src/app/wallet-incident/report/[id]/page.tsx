import { WalletLabel, WalletNumber, WalletUtcTime } from "@/components/tools/WalletLabel";
import { LanguageSelect } from "@/components/SiteLanguage";
import { ToolText } from "@/components/tools/ToolText";
import { WalletText } from "../../WalletText";
import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { getMamahReportRevision, loadSharedIncidentReport } from "@/lib/incident-case-revision";
import { mamahramonuTrace } from "@/lib/incident-trace-mamahramonu";
import TransferAmount from "../../TransferAmount";
import type { IncidentReport, IncidentTransfer } from "@/lib/wallet-incident";
import { bscTraceLink, receiptLink, reportOrigin, reportSummary, shortRef } from "./presentation";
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
  if (!report) return { title: "Report unavailable | SolShield", robots: { index: false, follow: false }, openGraph: null, twitter: null };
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
  success: "Completed", failed: "Failed", pending: "Still pending", "metadata-unavailable": "Result unavailable",
};
const approvalLabels: Record<IncidentReport["approvals"][number]["action"], string> = {
  approve: "Permission granted to move tokens", revoke: "Permission to move tokens removed", "change-owner": "Token account changed owners",
  allowance: "Token spending limit updated", "nft-approval": "NFT permission updated", "operator-approved": "Permission granted for a whole collection",
  "operator-revoked": "Permission removed for a whole collection",
};

function Address({ receipt, value }: { receipt: IncidentReport; value: string }) {
  return <a className={s.address} href={receipt.explorerBase + "/address/" + encodeURIComponent(value)}
    target="_blank" rel="noopener noreferrer" title={value}><code>{value}</code></a>;
}

function Movement({ receipt, transfer }: { receipt: IncidentReport; transfer: IncidentTransfer }) {
  return <li className={s.movement}>
    <div className={s.amount}><TransferAmount transfer={transfer} report={receipt} /></div>
    <div className={s.path}>
      <div><span className={s.field}><ToolText message={"From"} /></span><Address receipt={receipt} value={transfer.source} />
        {transfer.sourceOwner && transfer.sourceOwner !== transfer.source &&
          <span className={s.owner}><ToolText message={"Owner"} /> <Address receipt={receipt} value={transfer.sourceOwner} /></span>}</div>
      <a className={s.arrow} href={receiptLink(receipt)} target="_blank" rel="noopener noreferrer"
        ><span className="sr-only"><WalletLabel value={"Open transfer receipt " + receipt.signature} /></span><ArrowRight size={17} aria-hidden="true" /></a>
      <div><span className={s.field}><ToolText message={"To"} /></span><Address receipt={receipt} value={transfer.destination} />
        {transfer.destinationOwner && transfer.destinationOwner !== transfer.destination &&
          <span className={s.owner}><ToolText message={"Owner"} /> <Address receipt={receipt} value={transfer.destinationOwner} /></span>}</div>
    </div>
  </li>;
}

function Receipt({ receipt }: { receipt: IncidentReport }) {
  const tx = receiptLink(receipt);
  const bscTrace = bscTraceLink(receipt);
  const haveDetails = receipt.approvals.length > 0 || receipt.balances.length > 0 || receipt.signers.length > 0 ||
    receipt.slot !== null || receipt.fee !== null || Boolean(receipt.wallet);
  return <li className={s.receipt}>
    <div className={s.line}><time dateTime={receipt.time === null ? undefined : new Date(receipt.time * 1000).toISOString()}><WalletUtcTime when={receipt.time} /></time>
      <span>{receipt.networkLabel} · <WalletText message={statusLabels[receipt.status]} /></span></div>
    <div className={s.explorers}>
      <a className={s.tx} href={tx} target="_blank" rel="noopener noreferrer">{bscTrace ? "BscScan" : <WalletText message="View transaction" />} <code>{shortRef(receipt.signature)}</code><ArrowUpRight size={15} aria-hidden="true" /></a>
      {bscTrace && <a className={s.tx} href={bscTrace} target="_blank" rel="noopener noreferrer"
        ><span className="sr-only"><WalletLabel value={"View transaction " + receipt.signature + " on BSCTrace"} /></span><span aria-hidden="true">BSCTrace</span> <ArrowUpRight size={15} aria-hidden="true" /></a>}
    </div>
    {receipt.transfers.length > 0
      ? <ul className={s.moves}>{receipt.transfers.map((t, i) => <Movement key={i} receipt={receipt} transfer={t} />)}</ul>
      : <p className={s.noTransfer}><ToolText message={"This saved report shows no transfers for this transaction."} /></p>}
    {receipt.notes.map((note, i) => <p className={s.note} key={i}><WalletLabel value={note} source /></p>)}
    {haveDetails && <details className={s.details}><summary><ToolText message={"Receipt details"} /></summary>
      <dl>
        <dt><ToolText message={"Transaction"} /></dt><dd><a href={tx} target="_blank" rel="noopener noreferrer"><code>{receipt.signature}</code></a></dd>
        {receipt.slot !== null && <><dt>{receipt.network === "solana" ? <WalletLabel value={"Slot"} /> : <WalletLabel value={"Block"} />}</dt><dd><WalletNumber value={receipt.slot} /></dd></>}
        {receipt.fee !== null && <><dt><WalletLabel value={"Network fee"} /></dt><dd>{receipt.fee} {receipt.nativeSymbol}</dd></>}
        {receipt.wallet && <><dt><ToolText message={"Wallet in scope"} /></dt><dd><Address receipt={receipt} value={receipt.wallet} /></dd></>}
        {receipt.signers.map(signer => <div className={s.pair} key={signer}><dt>{receipt.network === "solana" ? <WalletLabel value={"Signer"} /> : <WalletLabel value={"Sender"} />}</dt>
          <dd><Address receipt={receipt} value={signer} /></dd></div>)}
      </dl>
      {receipt.approvals.length > 0 && <><h3><ToolText message={"Approval evidence"} /></h3><ul>{receipt.approvals.map((approval, i) =>
        <li key={i}><WalletText message={approvalLabels[approval.action]} /> · <Address receipt={receipt} value={approval.account} />
          {approval.target && <> → <Address receipt={receipt} value={approval.target} /></>}
          {approval.amount !== undefined && <> · {approval.amount} {approval.unit}</>}
          {approval.tokenId !== undefined && <> · NFT #{approval.tokenId}</>}
        </li>)}</ul></>}
      {receipt.balances.length > 0 && <><h3><ToolText message={"Balance changes"} /></h3><ul>{receipt.balances.map((b, i) => <li key={i}>
        <Address receipt={receipt} value={b.account} /> · {b.delta} {b.mint ? <><WalletLabel value={"tokens ·"} />{" "}<Address receipt={receipt} value={b.mint} /></> : receipt.nativeSymbol}</li>)}</ul></>}
    </details>}
  </li>;
}

export default async function SharedIncidentPage({ params }: Props) {
  const report = await load((await params).id);
  if (!report) notFound();
  const { networks } = reportSummary(report);
  const revision = getMamahReportRevision(report.id);
  const savedTrace = revision?.kind === "current" ? mamahramonuTrace() : undefined;
  return <main className={`solshield-subpage ${s.page}`}><div className={s.shell}>
    <header className={s.nav}><Link className={s.brand} href="/"><img src="/logo.png" height={33} width={33} alt="" /> SolShield</Link>
      <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
        <Link href="/wallet-incident"><ArrowLeft size={15} aria-hidden="true" /> <ToolText message={"Check another wallet"} /></Link>
        <LanguageSelect />
        <ThemeToggleButton />
      </div></header>
    <article>
      <header className={s.hero}><p className={s.label}><ToolText message={"Wallet Incident Check · Saved report"} /></p><h1><WalletText message={report.title} /></h1>
        <p className={s.scope}>{report.receipts.length === 1 ? <WalletText message="One receipt" /> : <>{report.receipts.length} <WalletText message="receipts" /></>} · {networks.join(" / ")}</p>
        <p className={s.saved}><ToolText message={"Saved on"} /> <time dateTime={report.savedAt}><WalletUtcTime when={report.savedAt} /></time></p>
      </header>
      {revision?.kind === "previous" && <aside className={s.revision}>
        <strong><ToolText message={"This investigation has an expanded report"} /></strong>
        <p><ToolText message={"Two earlier transfers on Base and BNB Smart Chain bring the estimated token outflow to about $22.4K."} /></p>
        <Link href={"/wallet-incident/report/" + revision.currentId}><ToolText message={"Open the expanded report"} /> <ArrowRight size={15} aria-hidden="true" /></Link>
      </aside>}
      {report.valuation && <IncidentValuation valuation={report.valuation} sourcePost={report.sourcePost} />}
      {savedTrace && <TraceFurther initialResult={savedTrace} />}
      {report.findings && report.findings.length > 0 && <section className={s.section}><h2><ToolText message={"What the records show"} /></h2>
        <ul className={s.findings}>{report.findings.map((finding, i) => {
          const source = report.receipts.find(r => r.network === finding.network && r.signature === finding.signature);
          // The current page adds Base evidence alongside the original BNB Chain observation.
          const text = savedTrace ? finding.text.replace("The November transfers used legacy transactions.",
            "The checked BNB Chain outflows used legacy transactions. The Base USDC outflow used type 2.") : finding.text;
          return <li key={i}><WalletLabel value={text} source />{source && <> <a href={receiptLink(source)} target="_blank" rel="noopener noreferrer"><ToolText message={"Source receipt"} /> <ArrowUpRight size={13} aria-hidden="true" /></a></>}</li>;
        })}</ul>
      </section>}
      <section className={s.section}><h2><ToolText message={"Follow the money"} /></h2>
        <p className={s.explainer}><ToolText message={"Each row shows the sending and receiving addresses. Open the transaction to see the original record. This report covers only the transactions listed below."} /></p>
        <ol className={s.timeline}>{report.receipts.map(r => <Receipt key={r.network + r.signature} receipt={r} />)}</ol>
      </section>
    </article>
  </div></main>;
}
