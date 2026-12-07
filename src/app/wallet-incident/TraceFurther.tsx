"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { usePanelText } from "./panel-language";

import { useId, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUpRight, ChevronDown, GitFork, LoaderCircle, Route } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import { traceableMovements, type TraceDirection, type TraceResult, type TraceStep } from "@/lib/incident-trace-types";
import { useWalletCopy } from "./WalletText";
import { transferAmountView } from "./transfer-amount";
import type { IncidentReport } from "@/lib/wallet-incident";
import s from "./trace-further.module.css";

function Steps({ steps }: { steps: TraceStep[] }) {
  const panelText = usePanelText();
  return <ol className={s.steps}>{steps.map(step => <li key={step.label}>
    <strong><WalletLabel value={step.label} /></strong>
    <p><WalletLabel value={step.detail} source /></p>
    <div className={s.links}>
      {step.receipts.map(({ network, hash }) => <a key={network + hash}
        href={EVM_CHAINS[network].explorerUrl + "/tx/" + hash}
        target="_blank" rel="noreferrer" aria-label={panelText("Open " + EVM_CHAINS[network].shortName + " transaction " + hash)}>
        <span>{network === "bsc" ? "BNB Chain" : EVM_CHAINS[network].shortName}</span>
        <code>{hash.slice(0, 8)}…{hash.slice(-4)}</code>
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>)}
    </div>
  </li>)}</ol>;
}

export default function TraceFurther({ report, initialResult }: { report?: IncidentReport; initialResult?: TraceResult }) {
  const panelText = usePanelText();
  const id = useId();
  const { lang } = useWalletCopy();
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
          <h3 id={id + "-title"}>{panelText("Follow the money further")}</h3>
          <p>{report ? panelText("Pick a transfer to see where the money came from or where it went next. We can follow some transfers between networks.") : panelText("Follow the funds from the first recipient to the DAI swap.")}</p>
        </div>
      </header>
      {!initialResult && <form className={s.controls} onSubmit={run}>
        {report && <>
          <label>{panelText("Starting transfer")} <select value={instruction} onChange={event => setInstruction(event.target.value)} disabled={pending}>
            {transfers.map(transfer => <option key={transfer.instruction} value={transfer.instruction}>
              {transferAmountView(transfer, report.nativeSymbol, lang).headline}{transfer.mint && " · " + transfer.mint.slice(0, 8) + "…" + transfer.mint.slice(-6)} · {transfer.source.slice(0, 9)}… → {transfer.destination.slice(0, 9)}… ({transfer.instruction})
            </option>)}
          </select></label>
          <label>{panelText("Direction")} <select value={direction} onChange={event => setDirection(event.target.value === "backward" ? "backward" : "forward")} disabled={pending}>
            <option value="forward">{panelText("Where did it go next?")}</option>
            <option value="backward">{panelText("Where did it come from?")}</option>
          </select></label>
        </>}
        <button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className={s.spinner} size={17} aria-hidden="true" /> : <Route size={17} aria-hidden="true" />}
          {pending ? panelText("Looking for related transfers…") : panelText("Find related transfers")}
        </button>
      </form>}
    </div>
    {error && <p role="alert" className={s.error}>{panelText(error)}</p>}
    {result && <div className={s.results}>
      <p className={s.result} role="status"><WalletLabel value={result.summary} source /></p>
      <div className={s.canvas}>
        <div className={s.lanes} data-converging={combined ? true : undefined}>
          {lanes?.map((path, i) => <section key={path.title + i} className={s.lane} data-unconfirmed={path.attributionUnconfirmed || undefined}>
            <header className={s.laneHeader}>
              <h4><WalletLabel value={path.title} /></h4>
              {path.payout && <p>
                <strong>{path.payout.amount}</strong> <span>{path.payout.asset}</span>
                <small>{panelText("Received on")} {outcome && EVM_CHAINS[outcome.network].shortName}</small>
              </p>}
            </header>
            <Steps steps={path.steps} />
          </section>)}
        </div>
        {combined && outcome && <section className={s.combined}>
          <div className={s.outcome}>
            <span className={s.merge}><ArrowDown size={19} aria-hidden="true" /></span>
            <h4><WalletLabel value={combined.title} /></h4>
            <p className={s.total}><strong>{outcome.amount}</strong> <span>{outcome.asset}</span></p>
            <a className={s.recipient} href={EVM_CHAINS[outcome.network].explorerUrl + "/address/" + outcome.recipient}
              target="_blank" rel="noreferrer">
              <span>{panelText("Recipient")}</span> <code>{outcome.recipient}</code> <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
          <div className={s.conversion}><Steps steps={combined.steps} /></div>
        </section>}
      </div>
      {result.context && <details className={s.context}>
        <summary>
          <span><strong>{panelText("Supporting transactions")}</strong><small>{panelText("Native transfers, LP withdrawal and July delegations")}</small></span>
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <Steps steps={result.context} />
      </details>}
      <details className={s.context} open={!outcome}>
        <summary><span><strong>{panelText("What we could check")}</strong></span><ChevronDown size={18} aria-hidden="true" /></summary>
        <ul className={s.limits}>{result.limitations.map(note => <li key={note}><WalletLabel value={note} source /></li>)}</ul>
      </details>
    </div>}
  </section>;
}
