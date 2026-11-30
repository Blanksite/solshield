"use client";

import Link from "next/link";
import ReportAgent from "@/components/ReportAgent";
import { incidentScope, reviewIncident } from "@/lib/report-agent-evidence";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, LoaderCircle, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { authorityLabel, evidenceLimit, incidentAmount, type IncidentReport, type IncidentNetwork } from "@/lib/wallet-incident";
import FundFlow, { getEvents } from "./FundFlow";
import TraceFurther from "./TraceFurther";
import { isTraceNetwork } from "@/lib/incident-trace-types";
import ShareIncidentReport, { mergeAddedReceipts, withAddedReceipts } from "./ShareIncidentReport";
import WalletTimeline from "./WalletTimeline";
import { walletWindows } from "@/lib/incident-timeline";
import ExampleFundFlow from "./ExampleFundFlow";
import PattCase from "./PattCase";
import MamahCase from "./MamahCase";
import IncidentIntake from "./IncidentIntake";
import s from "./wallet-incident.module.css";

const statusLabel = {
  success: "Transaction succeeded",
  failed: "Transaction failed",
  pending: "Transaction pending",
  "metadata-unavailable": "Execution data unavailable",
};

const sampleSignature = "tHfcLida5ktnWpd6yhQnEkP3KW61SBSoDChsxcEp7Gi9CPpZSERP3kGumttu1aJbqcFz4F3y9M8Xg1x8N2onZUf";

const approvalLabel: Record<IncidentReport["approvals"][number]["action"], string> = {
  approve: "Delegate approved",
  revoke: "Delegate revoked",
  "change-owner": "Token-account owner changed",
  allowance: "ERC-20 allowance event",
  "nft-approval": "NFT approval event",
  "operator-approved": "Collection operator approved",
  "operator-revoked": "Collection operator revoked",
};

function explorer(base: string, kind: "tx" | "address", value: string) {
  return base + "/" + kind + "/" + encodeURIComponent(value);
}

function Address({ base, value }: { base: string; value: string }) {
  return <a className={s.address} href={explorer(base, "address", value)} target="_blank" rel="noreferrer"><code>{value}</code><ArrowUpRight size={13} aria-hidden="true" /></a>;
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
          <p className={s.sectionLabel}>Transaction evidence · {report.networkLabel}</p>
          <h2 id="report-title" tabIndex={-1}>{solana && report.status === "success" ? "Transaction finalized" : statusLabel[report.status]}</h2>
        </div>
        <div className={s.actions}>
          <a href={explorer(report.explorerBase, "tx", report.signature)} target="_blank" rel="noreferrer">View in explorer <ArrowUpRight size={15} aria-hidden="true" /></a>
          <button type="button" onClick={() => downloadEvidence(report)}><ArrowDownToLine size={15} aria-hidden="true" /> Download report</button>
        </div>
      </header>
      {(report.status === "success" || report.status === "failed") && <ShareIncidentReport receipts={withAddedReceipts([{
        report, transferInstructions: wallet ? transfers.map(t => t.instruction) : undefined,
      }], added)} />}
      <ReportAgent agent="incident" brief={reviewIncident(report)} signature={solana && report.status === "success" ? report.signature : undefined} />
      <p className={s.reference}><span>{solana ? "Signature" : "Transaction hash"}</span> <code>{report.signature}</code></p>
      <dl className={s.summary}>
        <div><dt>Block time (UTC)</dt><dd>{timestamp(report.time)}</dd></div>
        <div><dt>{solana ? "Slot" : "Block"}</dt><dd>{report.slot?.toLocaleString("en-US") ?? "Unavailable"}</dd></div>
        <div><dt>{solana ? "Network fee" : "Execution fee"}</dt><dd>{report.fee === null ? "Unavailable" : report.fee + " " + report.nativeSymbol}</dd></div>
      </dl>

      {(report.notes.length > 0 || (wallet && !report.walletObserved)) && <ul className={s.notes}>
        {wallet && !report.walletObserved && <li>This address did not appear in the returned transaction evidence.</li>}
        {report.notes.map(note => <li key={note}>{note}</li>)}
      </ul>}

      {report.status === "success" && <FundFlow key={report.signature} report={report} transfers={transfers}
        additionalEvents={added.flatMap(item => getEvents(item, item.transfers))}
        onAddReceipts={receipts => setAdded(current => mergeAddedReceipts(current, receipts))} />}
      {report.status === "success" && isTraceNetwork(report.network) && <TraceFurther report={report} />}
      {report.status === "success" && transfers.length > 0 && <WalletTimeline windows={walletWindows([{report, transfers}])} />}

      <section className={s.group} aria-labelledby="signers-title">
        <h3 id="signers-title">{solana ? "Transaction signers" : "Transaction sender"}</h3>
        {report.signers.length ? <ul className={s.signers}>{report.signers.map(signer => (
          <li key={signer}><Address base={report.explorerBase} value={signer} />{solana && signer === report.feePayer && <span className={s.badge}>Fee payer</span>}</li>
        ))}</ul> : <p>The RPC did not return a signing or sending address.</p>}
      </section>

      {report.status === "success" && <>
        <section className={s.group} aria-labelledby="transfers-title">
          <h3 id="transfers-title">{solana ? "Transfers" : "Transfer evidence"}{wallet ? " involving this address" : ""}</h3>
          {transfers.length ? <ol className={s.items}>{transfers.map(t => {
            const out = t.source === wallet || t.sourceOwner === wallet;
            const incoming = t.destination === wallet || t.destinationOwner === wallet;
            return (
              <li key={t.instruction}>
                <div className={s.itemHeading}>
                  <strong>{incidentAmount(t, report.nativeSymbol)}</strong>
                  <span className={s.badge}>{!wallet ? (solana ? "Instruction " : "Receipt · ") + t.instruction : out && incoming ? "Self-transfer" : out ? "Outgoing" : incoming ? "Incoming" : t.mint === wallet ? "Token contract" : "Authority"}</span>
                </div>
                {t.mint && <div className={s.row}><span>{solana ? "Mint" : "Token contract"}</span><Address base={report.explorerBase} value={t.mint} /></div>}
                <div className={s.row}><span>{solana && t.asset === "token" ? "Source token account" : "Source"}</span><Address base={report.explorerBase} value={t.source} /></div>
                {t.sourceOwner && <div className={s.row}><span>Source owner</span><Address base={report.explorerBase} value={t.sourceOwner} /></div>}
                <div className={s.row}><span>{solana && t.asset === "token" ? "Destination token account" : "Destination"}</span><Address base={report.explorerBase} value={t.destination} /></div>
                {t.destinationOwner && <div className={s.row}><span>Destination owner</span><Address base={report.explorerBase} value={t.destinationOwner} /></div>}
                {t.authority && <div className={s.row}><span>{authorityLabel(t)}</span><Address base={report.explorerBase} value={t.authority} /></div>}
                {t.approvalInstruction && <p className={s.note}>Matching delegate approval at instruction {t.approvalInstruction} in this transaction.</p>}
                {t.authorityType === "delegate" && !t.approvalInstruction && <p className={s.note}>Delegate used. The original approval was not verified by this lookup.</p>}
                {t.authorityType === "other" && <p className={s.note}>This Token-2022 instruction uses an authority other than the account owner. The kind of authority is unverified.</p>}
                {t.authorityType === "transfer-from" && <p className={s.note}>The sender called transferFrom on the token contract and the receipt logged a matching transfer. The original authorization and its mechanism were not established.</p>}
                {t.sourceOwner && t.authorityType === "delegate" && t.sourceOwner !== detoxAddress &&
                  <Link className={s.detox} href={detoxHref(report, t.sourceOwner)}>Check current wallet approvals <ArrowUpRight size={15} aria-hidden="true" /></Link>}
                {t.authorityType === "transfer-from" &&
                  <Link className={s.detox} href={detoxHref(report, t.source)}>Check current wallet approvals <ArrowUpRight size={15} aria-hidden="true" /></Link>}
              </li>
            );
          })}</ol> : <p>No supported transfers were identified{wallet ? " for this address" : ""}.{solana ? " Balance changes can still appear below." : ""}</p>}
        </section>

        {approvals.length > 0 && <section className={s.group} aria-labelledby="approval-title">
          <h3 id="approval-title">{solana ? "Permission changes" : "Token permission events"}</h3>
          <ol className={s.items}>{approvals.map(a => <li key={a.instruction}>
            <div className={s.itemHeading}><strong>{approvalLabel[a.action]}</strong><span className={s.badge}>{solana ? "Instruction " : "Receipt · "}{a.instruction}</span></div>
            <div className={s.row}><span>{solana ? "Token account" : "Token contract"}</span><Address base={report.explorerBase} value={a.account} /></div>
            {!solana && a.owner && <div className={s.row}><span>Owner in event</span><Address base={report.explorerBase} value={a.owner} /></div>}
            {a.target && <div className={s.row}><span>{solana ? a.action === "approve" ? "Delegate" : "New owner" : a.action === "allowance" ? "Spender" : "Approved address"}</span><Address base={report.explorerBase} value={a.target} /></div>}
            {a.mint && <div className={s.row}><span>Mint</span><Address base={report.explorerBase} value={a.mint} /></div>}
            {a.tokenId !== undefined && <p className={s.note}>NFT #{a.tokenId}</p>}
            {a.amount !== undefined && <p className={s.note}>{solana ? "Allowance granted for " : "Allowance reported by this event · "}{a.unlimited ? "Unlimited (uint256 maximum)" : a.amount + " " + (a.unit ?? "tokens")}</p>}
            {(a.action === "approve" || a.action === "allowance") && a.owner && a.owner !== detoxAddress &&
              <Link className={s.detox} href={detoxHref(report, a.owner)}>Check current wallet approvals <ArrowUpRight size={15} aria-hidden="true" /></Link>}
          </li>)}</ol>
        </section>}

        {balances.length > 0 && <section className={s.group} aria-labelledby="balance-title">
          <h3 id="balance-title">Net balance changes</h3>
          <p>Reported SOL balances can include fees and rent. Token balances are shown per account.</p>
          <ul className={s.items}>{balances.map(b => <li key={b.account + (b.mint ?? "")}>
            <strong>{b.delta.startsWith("-") ? b.delta : "+" + b.delta} {b.mint ? "tokens" : "SOL"}</strong>
            <div className={s.row}><span>Account</span><Address base={report.explorerBase} value={b.account} /></div>
            {b.mint && <div className={s.row}><span>Mint</span><Address base={report.explorerBase} value={b.mint} /></div>}
          </li>)}</ul>
        </section>}
      </>}

      <div className={s.limit}>
        <p>{evidenceLimit}</p>
        {detoxAddress && <Link className={s.detox} href={detoxHref(report, detoxAddress)}>Check current approvals in Wallet Detox <ArrowUpRight size={15} aria-hidden="true" /></Link>}
      </div>
    </section>
  );
}

export default function IncidentForm({ networks }: { networks: { key: IncidentNetwork; label: string; explorer: string }[] }) {
  const [network, setNetwork] = useState<IncidentNetwork>("solana");
  const [signature, setSignature] = useState("");
  const [report, setReport] = useState<IncidentReport | null>(null);
  const [example, setExample] = useState<"flow" | "patt" | "mamahramonu" | null>(null);
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const headingTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setReady(true);
    const requested = new URLSearchParams(window.location.search).get("example");
    if (requested === "patt" || requested === "mamahramonu") setExample(requested);
    if (requested === "flow") {
      setSignature(sampleSignature);
      setExample("flow");
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setExample(null);
    setReport(null);
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/wallet-incident", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature: data.get("signature"), wallet: data.get("wallet"), network }),
        signal: AbortSignal.timeout(27_000),
      });
      const payload = await response.json();
      if (!response.ok) {
        setMessage(response.status === 429 ? "Too many checks. Please try again shortly."
          : response.status === 401 || response.status === 403 ? "Reload this page and try again."
          : payload.error ?? "The check could not be completed.");
        return;
      }
      setReport(payload);
      requestAnimationFrame(() => headingTarget.current?.querySelector("h2")?.focus());
    } catch {
      setMessage("Could not load transaction data. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <IncidentIntake networks={networks} onStart={() => {
        setReport(null); setExample(null); setMessage("");
      }} onInspect={item => {
        setExample(null); setReport(item);
        requestAnimationFrame(() => headingTarget.current?.querySelector("h2")?.focus());
      }}/>
      <details className={s.optional}>
        <summary>Single transaction lookup and example investigations</summary>
      <form className={s.form} method="post" onSubmit={submit} aria-busy={pending}>
        <div className={s.networkField}>
          <label htmlFor="incident-network">Network</label>
          <select id="incident-network" value={network} disabled={pending} onChange={event => {
            setNetwork(event.target.value as IncidentNetwork);
            setReport(null);
            setExample(null);
            setMessage("");
          }}>
            <option value="solana">Solana</option>
            {networks.map(chain => <option key={chain.key} value={chain.key}>{chain.label}</option>)}
          </select>
        </div>
        <label htmlFor="incident-signature">{network === "solana" ? "Solana transaction signature" : "Transaction hash"}</label>
        <p id="signature-help">{network === "solana" ? "Copy the signature from your wallet history or Solana Explorer." : "Paste the 0x transaction hash from your wallet history or the selected network’s explorer."}</p>
        <div className={s.inputRow}>
          <div className={s.input}><Search size={18} aria-hidden="true" /><input id="incident-signature" name="signature" value={signature} onChange={e => setSignature(e.target.value)} aria-describedby="signature-help" placeholder={network === "solana" ? "Paste a transaction signature" : "0x…"} required maxLength={96} disabled={pending} spellCheck={false} autoCapitalize="none" autoComplete="off" /></div>
          <button className={s.submit} type="submit" disabled={!ready || pending}>
            {pending ? <><LoaderCircle className={s.spin} size={17} aria-hidden="true" /> Checking…</> : <>Check transaction <ArrowRight size={18} aria-hidden="true" /></>}
          </button>
        </div>
        {network === "solana" && <button className={s.detox} type="button" disabled={pending} onClick={() => {
          setReport(null);
          setExample("flow");
          setSignature(sampleSignature);
          setMessage("");
          requestAnimationFrame(() => headingTarget.current?.scrollIntoView({ block: "start" }));
        }}>Open example flow chart</button>}
        {" "}<button type="button" className={s.detox} disabled={pending} onClick={() => {
          setReport(null);
          setExample("patt");
          setMessage("");
          requestAnimationFrame(() => headingTarget.current?.scrollIntoView({ block: "start" }));
        }}>Explore Patt’s reported incident</button>
        {" "}<button type="button" className={s.detox} disabled={pending} onClick={() => {
          setReport(null);
          setExample("mamahramonu");
          setMessage("");
          requestAnimationFrame(() => headingTarget.current?.scrollIntoView({ block: "start" }));
        }}>Explore MamahRamonu’s wallet transfers</button>
        <details className={s.optional}>
          <summary>Filter by public wallet address <span>Optional</span></summary>
          <label htmlFor="incident-wallet">{network === "solana" ? "Public Solana wallet address" : "Public EVM address"}</label>
          <input id="incident-wallet" name="wallet" placeholder="Paste an address to highlight its activity" disabled={pending} maxLength={48} spellCheck={false} autoCapitalize="none" autoComplete="off" />
          <p>The downloaded report includes the full transaction evidence.</p>
        </details>
        {message && <p className={s.error} role="alert">{message}</p>}
      </form>
      </details>
      <div ref={headingTarget}>
        {example === "patt" && <PattCase />}
        {example === "flow" && <ExampleFundFlow />}
        {example === "mamahramonu" && <MamahCase />}
        {!example && report && <Evidence key={report.network + "/" + report.signature + "/" + (report.wallet ?? "")} report={report} />}
      </div>
    </>
  );
}

