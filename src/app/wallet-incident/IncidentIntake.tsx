"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, LoaderCircle, Search } from "lucide-react";
import type { Investigation, Lead } from "@/lib/incident-investigation";
import { receiptTransfers } from "@/lib/incident-receipt-scope";
import type { IncidentNetwork, IncidentReport } from "@/lib/wallet-incident";
import FundFlow, { getEvents } from "./FundFlow";
import WalletTimeline from "./WalletTimeline";
import { walletWindows, type MatchedReceipt } from "@/lib/incident-timeline";
import ShareIncidentReport, { mergeAddedReceipts, withAddedReceipts, type ReceiptSelection } from "./ShareIncidentReport";
import s from "./wallet-incident.module.css";

type Checked = { lead: Lead; report: IncidentReport | null; issue?: string };
const short = (v: string) => v.slice(0, 8) + "…" + v.slice(-6);

async function lookup<T>(path: string, body: object, timeout: number): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "The provider could not complete this lookup.");
  return data;
}

export default function IncidentIntake({ networks, onStart, onInspect }: {
  networks: { key: IncidentNetwork; label: string; explorer: string }[];
  onStart: () => void;
  onInspect: (report: IncidentReport) => void;
}) {
  const [input, setInput] = useState("");
  const [extra, setExtra] = useState("");
  const [network, setNetwork] = useState("");
  const [result, setResult] = useState<Investigation | null>(null);
  const [checked, setChecked] = useState<Checked[]>([]);
  const [added, setAdded] = useState<IncidentReport[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    onStart();
    setBusy(true); setError(""); setChecked([]); setAdded([]); setResult(null); setSelected("");
    setProgress("Looking for public addresses and transaction hashes…");
    try {
      const data = await lookup<Investigation>("/api/wallet-incident/discover", { input, network, extra }, 47000);
      setResult(data);
      for (let i = 0; i < data.leads.length; i += 2) {
        setProgress("Checking receipts " + (i + 1) + "–" + Math.min(i + 2, data.leads.length) + " of " + data.leads.length + "…");
        const batch = await Promise.all(data.leads.slice(i, i + 2).map(async (lead): Promise<Checked> => {
          try {
            const report = await lookup<IncidentReport>("/api/wallet-incident", { network: lead.network, signature: lead.signature }, 53000);
            if (report.network !== lead.network || report.signature !== lead.signature) throw new Error("Receipt identity did not match.");
            return { lead, report };
          } catch (e) { return { lead, report: null, issue: e instanceof Error ? e.message : "Receipt unavailable." }; }
        }));
        setChecked(prev => [...prev, ...batch]);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "The investigation could not start."); }
    finally { setBusy(false); setProgress(""); }
  }
  const groups = new Map<IncidentNetwork, { report: IncidentReport; events: NonNullable<Parameters<typeof FundFlow>[0]["additionalEvents"]> }>();
  const matchedReceipts: MatchedReceipt[] = [];
  const shareable: ReceiptSelection[] = [];
  for (const { lead, report } of checked) {
    if (!report || !result) continue;
    const transfers = receiptTransfers(report, lead, result.addresses);
    if ((report.status === "success" || report.status === "failed") && (lead.origin === "provided" || transfers.length > 0)) {
      shareable.push({ report, transferInstructions: lead.origin === "history" ? transfers.map(t => t.instruction) : undefined });
    }
    if (!transfers.length) continue;
    matchedReceipts.push({report, transfers});
    const group = groups.get(report.network) ?? { report, events: [] };
    group.events.push(...transfers.map(transfer => ({ signature: report.signature, slot: report.slot, time: report.time, transfer })));
    groups.set(report.network, group);
  }
  const active = groups.get(selected as IncidentNetwork) ?? [...groups.values()][0];
  const explorers = new Map(networks.map(n => [n.key, n.explorer]));
  explorers.set("solana", "https://explorer.solana.com");
  const matched = [...groups.values()].reduce((sum, group) => sum + group.events.length, 0);
  const verified = checked.filter(r => r.report?.status === "success" || r.report?.status === "failed").length;
  const needExtra = result && (!result.leads.length || (!busy && !verified));
  return <section aria-label="Incident investigation">
    <form className={s.form} onSubmit={run}>
      <label htmlFor="incident-start">X post, public wallet or transaction</label>
      <p id="intake-help">Paste a public incident post to trace the addresses or transactions in its text.</p>
      <div className={s.inputRow}><div className={s.input}><Search size={17} aria-hidden="true"/>
        <input id="incident-start" required maxLength={1024} value={input} onChange={e => setInput(e.target.value)} disabled={busy}
          autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="intake-help" placeholder="https://x.com/…/status/…, wallet address or transaction hash" />
      </div><button className={s.submit} disabled={!ready || busy}>{busy ? <><LoaderCircle className={s.spin} size={16}/> Investigating…</> : <>Investigate <ArrowRight size={16}/></>}</button></div>
      <details className={s.optional} key={needExtra || result?.needsNetwork ? "prompt" : "optional"} open={Boolean(needExtra || result?.needsNetwork) || undefined}>
        <summary>Add a lead or choose an EVM network</summary>
        <label htmlFor="incident-extra">Public address, hash or explorer link</label>
        <input id="incident-extra" value={extra} onChange={e => setExtra(e.target.value)} disabled={busy} maxLength={1024} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Optional · useful for screenshots or private posts" />
        <div className={s.networkField}><label htmlFor="intake-network">EVM network</label>
          <select id="intake-network" value={network} onChange={e => setNetwork(e.target.value)} disabled={busy}>
            <option value="">Auto-detect</option>{networks.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}
          </select></div>
      </details>
      {busy && <p role="status">{progress}</p>}{error && <p role="alert" className={s.error}>{error}</p>}
    </form>
    {result && <section className={s.report} aria-label="Investigation results" aria-live="polite">
      <h2>Investigation results</h2>
      {result.post && <a className={s.detox} href={result.post} target="_blank" rel="noreferrer">Open source post ↗</a>}
      {" "}{result.savedCase && <a className={s.detox} href={result.savedCase}>Open saved investigation</a>}
      <dl className={s.summary}><div><dt>Addresses supplied or in the post</dt><dd>{result.addresses.length}</dd></div>
        <div><dt>Mined receipts checked</dt><dd>{verified} / {result.leads.length}</dd></div><div><dt>Matched transfers</dt><dd>{matched}</dd></div></dl>
      {!busy && shareable.length > 0 && <ShareIncidentReport receipts={withAddedReceipts(shareable, added)} />}
      {result.addresses.length > 0 && <details className={s.optional}><summary>Addresses in scope</summary><ul className={s.items}>{result.addresses.map(a => <li className={s.reference} key={a}><code>{a}</code></li>)}</ul></details>}
      {result.notes.length > 0 && <ul className={s.notes}>{result.notes.map(n => <li key={n}>{n}</li>)}</ul>}
      {result.leads.some(l => l.origin === "history") && <p className={s.note}>For wallet history, the chart includes receipt transfers touching the supplied address. When several addresses on the same network are supplied, both ends must match. A transfer alone does not establish a theft.</p>}
      {active && <>
        {groups.size > 1 && <div className={s.networkField}><label htmlFor="flow-network">Flow chart network</label><select id="flow-network" value={active.report.network} onChange={e => setSelected(e.target.value)}>
          {[...groups].map(([key, g]) => <option key={key} value={key}>{g.report.networkLabel}</option>)}
        </select></div>}
        <FundFlow key={active.report.network + "/" + active.report.signature}
          report={active.report} transfers={[]} additionalEvents={[...active.events,
            ...added.filter(item => item.network === active.report.network).flatMap(item => getEvents(item, item.transfers))]}
          onAddReceipts={receipts => setAdded(current => mergeAddedReceipts(current, receipts))} />
      </>}
      {!busy && matched > 0 && <WalletTimeline windows={walletWindows(matchedReceipts)} />}
      {!busy && checked.length > 0 && !matched && <p>No matching executed transfer was established in the checked receipts.</p>}
      {checked.length > 0 && <details className={s.optional}><summary>Inspect transaction evidence ({checked.length})</summary><ul className={s.items}>{checked.map(({ lead, report, issue }) => <li key={lead.network + lead.signature}>
        <strong>{report?.networkLabel ?? lead.network} · {short(lead.signature)}</strong>
        <p>{report ? (report.status === "success" ? "Executed successfully" : report.status) : issue}</p>
        <a className={s.detox} href={explorers.get(lead.network) + "/tx/" + encodeURIComponent(lead.signature)} target="_blank" rel="noreferrer">Open transaction in explorer ↗</a>{" "}
        {report && <button type="button" className={s.detox} onClick={() => onInspect(report)}>Inspect receipt and permissions</button>}
      </li>)}</ul></details>}
    </section>}
  </section>;
}
