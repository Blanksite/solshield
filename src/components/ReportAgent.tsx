"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, AudioLines } from "lucide-react";
import { agentNames, localPlan, questions, type Agent, type AgentPlan, type AgentRequest, type Brief, type Focus } from "@/lib/report-agent";
import s from "./report-agent.module.css";

function RingsCheck({ signature }: { signature: string }) {
  const [state, setState] = useState({ busy: false, text: "" });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function inspect() {
    const controller = new AbortController();
    active.current = controller;
    setState({ busy: true, text: "" });
    try {
      const response = await fetch("/api/privacy-check/receipt", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signature }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      });
      const receipt = await response.json();
      const preview = receipt.preview;
      if (!response.ok || receipt.signature !== signature || typeof preview?.detail !== "string") throw new Error();
      const amount = preview.operation === "withdrawal" && preview.publicWithdrawalSol !== undefined ? " Public withdrawal: " + preview.publicWithdrawalSol + " SOL." : "";
      if (!controller.signal.aborted) setState({ busy: false, text: preview.detail + amount });
    } catch {
      if (!controller.signal.aborted) setState({ busy: false, text: "The Rings check could not load this receipt. Try again." });
    }
  }
  return <div className={s.action}><button type="button" disabled={state.busy} onClick={() => void inspect()}>{state.busy ? "Checking receipt…" : "Check this receipt for Helius Privacy Rings"} <ArrowRight size={14} /></button>
    <p role="status">{state.text}</p></div>;
}

export default function ReportAgent({ agent, brief, signature, onPreview }: { agent: Agent; brief: Brief; signature?: string; onPreview?: () => void }) {
  const [focus, setFocus] = useState<Focus>("overview");
  const [answer, setAnswer] = useState<AgentPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function requestFor(value: Focus): AgentRequest {
    return { agent, focus: value, available: brief.findings.map(f => f.check), signals: brief.signals };
  }
  async function investigate(value: Focus) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const request = requestFor(value);
    setFocus(value); setAnswer(null); setBusy(true);
    try {
      const res = await fetch("/api/report-agent", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!res.ok) throw new Error();
      const plan: AgentPlan = await res.json();
      if (!controller.signal.aborted && (plan.source === "venice" || plan.source === "local") && Array.isArray(plan.order)) setAnswer(plan);
    } catch { /* The local review remains available. */ }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const order = (answer ?? localPlan(requestFor(focus))).order;
  const findings = order.flatMap(check => brief.findings.filter(f => f.check === check));
  return <section className={s.agent} aria-label={agentNames[agent]}>
    <header><AudioLines size={23} aria-hidden="true" /><h3>{agentNames[agent]}</h3></header>
    <strong className={s.next}>{brief.next}</strong>
    <div className={s.choices} role="group" aria-label="Investigate this report">{(Object.keys(questions[agent]) as Focus[]).map(key =>
      <button key={key} type="button" aria-pressed={focus === key} onClick={() => void investigate(key)}>{questions[agent][key]}</button>
    )}</div>
    <small className={s.status} role="status">{busy ? "Prioritizing evidence with Venice AI…" : answer?.source === "venice" ? "Review ordered by Venice AI" : "Local evidence review"}</small>
    <div className={s.findings}>{findings.map(f => <div key={f.check}><h4>{f.title}</h4><p>{f.details[0]}</p>
      {f.details.length > 1 && <details><summary>{f.details.length - 1} more {f.details.length === 2 ? "item" : "items"}</summary><ul>{f.details.slice(1).map((line, i) => <li key={i}>{line}</li>)}</ul></details>}
    </div>)}</div>
    {onPreview && <div className={s.action}><button type="button" onClick={onPreview}>Preview an unsigned transaction <ArrowRight size={14}/></button></div>}
    {signature && <RingsCheck signature={signature}/>}
  </section>;
}
