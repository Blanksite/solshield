"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUpRight, ChevronDown, GitFork, LoaderCircle, Route } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import { traceableMovements, type TraceDirection, type TraceResult, type TraceStep } from "@/lib/incident-trace-types";
import { incidentAmount, type IncidentReport } from "@/lib/wallet-incident";
import s from "./trace-further.module.css";

function Steps({ steps }: { steps: TraceStep[] }) {
  return <ol className={s.steps}>{steps.map(step => <li key={step.label}>
    <strong>{step.label}</strong>
    <p>{step.detail}</p>
    <div className={s.links}>
      {step.receipts.map(({ network, hash }) => <a key={network + hash}
        href={EVM_CHAINS[network].explorerUrl + "/tx/" + hash}
        target="_blank" rel="noreferrer" aria-label={"Open " + EVM_CHAINS[network].shortName + " transaction " + hash}>
        <span>{network === "bsc" ? "BNB Chain" : EVM_CHAINS[network].shortName}</span>
        <code>{hash.slice(0, 8)}…{hash.slice(-4)}</code>
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>)}
    </div>
  </li>)}</ol>;
}

export default function TraceFurther({ report, initialResult }: { report?: IncidentReport; initialResult?: TraceResult }) {
  const id = useId();
  const [direction, setDirection] = useState<TraceDirection>("forward");
  const transfers = report ? traceableMovements(report) : [];
  const [instruction, setInstruction] = useState(transfers[0]?.instruction ?? "");
  const [result, setResult] = useState<TraceResult | null>(initialResult ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const outcome = result?.outcome;
  const combined = outcome && result?.paths.at(-1);
  const lanes = combined ? result?.paths.slice(0, -1) : result?.paths;

  async function run(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setResult(null);
    setError("");
    try {
      const response = await fetch("/api/wallet-incident/trace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report ? { network: report.network, hash: report.signature, instruction, direction } : { example: "mamahramonu" }),
        signal: AbortSignal.timeout(88_000),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(response.status === 429 ? "Too many requests. Try again shortly." : payload.error ?? "Trace unavailable.");
      setResult(payload);
    } catch (issue) {
      setError(issue instanceof Error && issue.name !== "SyntaxError" ? issue.message : "Trace unavailable. Try again.");
    } finally { setPending(false); }
  }

  if (report && !transfers.length) return null;
  return <section className={s.trace} aria-labelledby={id + "-title"} aria-busy={pending}>
    <div className={s.toolbar} data-case={!report || undefined}>
      <header className={s.heading}>
        <span className={s.mark}><GitFork size={21} aria-hidden="true" /></span>
        <div>
          <h3 id={id + "-title"}>Trace Further</h3>
          <p>{report ? "Find related transfers and verify supported bridge routes." : "Follow the funds from the first recipient to the DAI swap."}</p>
        </div>
      </header>
      {!initialResult && <form className={s.controls} onSubmit={run}>
        {report && <>
          <label>Starting transfer <select value={instruction} onChange={event => setInstruction(event.target.value)} disabled={pending}>
            {transfers.map(transfer => <option key={transfer.instruction} value={transfer.instruction}>
              {incidentAmount(transfer, report.nativeSymbol)} · {transfer.source.slice(0, 9)}… → {transfer.destination.slice(0, 9)}… ({transfer.instruction})
            </option>)}
          </select></label>
          <label>Direction <select value={direction} onChange={event => setDirection(event.target.value === "backward" ? "backward" : "forward")} disabled={pending}>
            <option value="forward">Follow funds</option>
            <option value="backward">Find source</option>
          </select></label>
        </>}
        <button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className={s.spinner} size={17} aria-hidden="true" /> : <Route size={17} aria-hidden="true" />}
          {pending ? "Checking evidence…" : "Trace further"}
        </button>
      </form>}
    </div>
    {error && <p role="alert" className={s.error}>{error}</p>}
    {result && <div className={s.results}>
      <p className={s.result} role="status">{result.summary}</p>
      <div className={s.canvas}>
        <div className={s.lanes} data-converging={combined ? true : undefined}>
          {lanes?.map((path, i) => <section key={path.title + i} className={s.lane} data-unconfirmed={path.attributionUnconfirmed || undefined}>
            <header className={s.laneHeader}>
              <h4>{path.title}</h4>
              {path.payout && <p>
                <strong>{path.payout.amount}</strong> <span>{path.payout.asset}</span>
                <small>Received on {outcome && EVM_CHAINS[outcome.network].shortName}</small>
              </p>}
            </header>
            <Steps steps={path.steps} />
          </section>)}
        </div>
        {combined && outcome && <section className={s.combined}>
          <div className={s.outcome}>
            <span className={s.merge}><ArrowDown size={19} aria-hidden="true" /></span>
            <h4>{combined.title}</h4>
            <p className={s.total}><strong>{outcome.amount}</strong> <span>{outcome.asset}</span></p>
            <a className={s.recipient} href={EVM_CHAINS[outcome.network].explorerUrl + "/address/" + outcome.recipient}
              target="_blank" rel="noreferrer">
              <span>Recipient</span> <code>{outcome.recipient}</code> <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
          <div className={s.conversion}><Steps steps={combined.steps} /></div>
        </section>}
      </div>
      {result.context && <details className={s.context}>
        <summary>
          <span><strong>Supporting transactions</strong><small>Native transfers, LP withdrawal and July delegations</small></span>
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <Steps steps={result.context} />
      </details>}
      <details className={s.context} open={!outcome}>
        <summary><span><strong>Scope of this trace</strong></span><ChevronDown size={18} aria-hidden="true" /></summary>
        <ul className={s.limits}>{result.limitations.map(note => <li key={note}>{note}</li>)}</ul>
      </details>
    </div>}
  </section>;
}
