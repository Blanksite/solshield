"use client";

import { usePanelText } from "./panel-language";

import { useId, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import { ArrowUpRight, GitBranch } from "lucide-react";
import { assetKey, assetName, eventKey, flowGraph, flowTimeline, shortAddress, type FlowEvent } from "@/lib/incident-flow-graph";
import TransferAmount from "./TransferAmount";
import { useWalletCopy } from "./WalletText";
import type { IncidentFlowBranch, IncidentReport, IncidentTransfer } from "@/lib/wallet-incident";
import s from "./fund-flow.module.css";

const colors = ["#296ac1", "#c35929", "#7051bb", "#28374e"];
const stageColor = (stage: number) => colors[Math.min(stage, colors.length - 1)];
const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
const asset = (e: FlowEvent) => e.transfer.asset === "token" && !e.transfer.mint ? "unknown/" + eventKey(e) : assetKey(e.transfer);
function activation(e: KeyboardEvent<SVGGElement>, select: () => void) {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(); }
}

type ChartReport = Pick<IncidentReport, "network" | "networkLabel" | "explorerBase" | "nativeSymbol" | "signature" | "slot" | "time" | "wallet">;
export function getEvents(report: ChartReport, transfers: IncidentTransfer[]): FlowEvent[] {
  return transfers.map(transfer => ({ signature: report.signature, slot: report.slot, time: report.time, transfer }));
}

async function lookup(body: Record<string, string>) {
  const response = await fetch("/api/wallet-incident", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(53_000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(response.status === 429 ? "Too many checks. Try again shortly." : payload?.error || "Receipt unavailable. Try again.");
  }
  return response.json();
}

export default function FundFlow({ report, transfers, example, additionalEvents, onAddReceipts }: { report: ChartReport; transfers: IncidentTransfer[]; example?: FlowEvent[]; additionalEvents?: FlowEvent[]; onAddReceipts?: (receipts: IncidentReport[]) => void }) {
  const panelText = usePanelText();
  const { t } = useWalletCopy();
  const stageTitle = (stage: number) => stage < 3 ? panelText(["Sources", "Recipients", "Onward recipients"][stage]) : panelText("Step {n}").replace("{n}", String(stage));
  const [added, setAdded] = useState<FlowEvent[]>(example ?? []);
  const markerId = "flow" + useId().replace(/[^a-z0-9]/gi, "");
  const [chosenAsset, setChosenAsset] = useState("");
  const [selection, setSelection] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [checked, setChecked] = useState<Record<string, string>>({});
  const events = useMemo(() => {
    const unique = new Map<string, FlowEvent>();
    for (const e of [...getEvents(report, transfers), ...(additionalEvents ?? []), ...added]) unique.set(eventKey(e), e);
    return Array.from(unique.values()).sort((a, b) => a.signature === b.signature
      ? a.transfer.instruction.localeCompare(b.transfer.instruction, "en", { numeric: true })
      : (a.slot ?? Infinity) - (b.slot ?? Infinity) || a.signature.localeCompare(b.signature));
  }, [report, transfers, added, additionalEvents]);
  const assets = new Map<string, { label: string; count: number }>();
  for (const e of events) {
    const key = asset(e);
    const entry = assets.get(key);
    if (entry) entry.count++;
    else {
      const transfer = e.transfer;
      const label = transfer.mint && (transfer.tokenSymbol || transfer.tokenName || transfer.unit === "base units")
        ? [transfer.tokenSymbol || transfer.tokenName || t("Token"), shortAddress(transfer.mint),
          transfer.unit === "base units" && transfer.tokenMetadataBlock !== "receipt" ? t(transfer.currentTokenAmount ? "Current estimate" : "Token amount unavailable") : null].filter(Boolean).join(" · ")
        : assetName(transfer, report.nativeSymbol);
      assets.set(key, { label, count: 1 });
    }
  }
  const options = [...assets].sort((a, b) => b[1].count - a[1].count);
  const active = assets.has(chosenAsset) ? chosenAsset : options[0]?.[0];
  const visible = useMemo(() => events.filter(e => asset(e) === active), [events, active]);
  const graph = useMemo(() => flowGraph(visible), [visible]);
  const timeline = useMemo(() => flowTimeline(visible), [visible]);
  const maxCount = Math.max(1, ...timeline.map(bin => bin.count));
  const picked = graph.nodes.find(n => n.key === selection) ?? graph.links.find(l => l.key === selection);
  const relevant = picked ? new Set(picked.events.map(eventKey)) : null;
  const uniqueAddresses = new Set(graph.nodes.map(n => n.address)).size;

  function merge(incoming: FlowEvent[]) {
    setAdded(previous => {
      const unique = new Map(previous.map(e => [eventKey(e), e]));
      for (const e of incoming) unique.set(eventKey(e), e);
      return Array.from(unique.values());
    });
  }

  async function follow(e: FlowEvent) {
    const key = eventKey(e);
    setBusy(key);
    setNotice("");
    try {
      const result: IncidentFlowBranch = await lookup({ network: "solana", signature: e.signature, followInstruction: e.transfer.instruction });
      merge(result.transfers);
      const message = result.transfers.length + " matching outgoing transfer" + (result.transfers.length === 1 ? "" : "s") +
        " found in " + result.reviewed + " reviewed successful receipt" + (result.reviewed === 1 ? "." : "s.") +
        (result.olderActivity ? " Older activity falls outside this sample." : "") +
        (result.incomplete ? " Some receipt data was incomplete." : "");
      setChecked(prev => ({ ...prev, [key]: message }));
      setNotice(message);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Unable to read address history."); }
    finally { setBusy(""); }
  }

  async function addReceipts() {
    const hashes = [...new Set(input.trim().split(/[\s,]+/).filter(Boolean).map(h => report.network === "solana" ? h : h.toLowerCase()))];
    if (!hashes.length || hashes.length > 8) { setNotice("Enter one to eight transaction hashes per batch."); return; }
    setBusy("import");
    setNotice("");
    const accepted: IncidentReport[] = [];
    const issues: string[] = [];
    try {
      for (const hash of hashes) {
        try {
          const item: IncidentReport = await lookup({ network: report.network, signature: hash });
          if (item.network !== report.network || item.signature !== hash) throw new Error("Receipt identity did not match.");
          if (item.status === "success" && item.transfers.length) accepted.push(item);
          else issues.push(shortAddress(hash) + " has no supported executed transfers.");
        } catch (error) { issues.push(shortAddress(hash) + " · " + (error instanceof Error ? error.message : "Lookup failed.")); }
      }
      if (onAddReceipts) onAddReceipts(accepted);
      else merge(accepted.flatMap(item => getEvents(item, item.transfers)));
      if (!issues.length) setInput("");
      setNotice([accepted.length ? "Receipts merged. Repeated transfers are counted once." : "", ...issues].filter(Boolean).join(" "));
    } finally { setBusy(""); }
  }

  return <section className={s.sheet} aria-labelledby={markerId + "-title"}>
    <header className={s.heading}>
      <div>{example && <p className={s.eyebrow}>{panelText("Example · STKFST transfers")}</p>}<h3 id={markerId + "-title"}>{panelText("How the money moved")}</h3></div>
      <span className={s.network}>{report.networkLabel}</span>
    </header>
    <div className={s.toolbar}>
      <dl className={s.metrics}>
        <div><dt>{panelText("Addresses")}</dt><dd>{uniqueAddresses}</dd></div>
        <div><dt>{panelText("Transfers")}</dt><dd>{visible.length}</dd></div>
        <div><dt>{panelText("Receipts")}</dt><dd>{new Set(visible.map(e => e.signature)).size}</dd></div>
      </dl>
      {options.length > 0 && <label className={s.picker}>{panelText("Asset")}
        <select value={active} onChange={e => { setChosenAsset(e.target.value); setSelection(""); setNotice(""); }}>
          {options.map(([key, entry]) => <option value={key} key={key}>{entry.label}</option>)}
        </select>
      </label>}
    </div>
    {visible.length > 0 ? <>
      <p className={s.guide}>{panelText("Follow the arrows from sender to recipient. Select a line to open the transaction behind it. Thicker lines show larger amounts of the selected asset.")}</p>
      <div className={s.scroll} role="region" tabIndex={0} aria-label={panelText("Scrollable fund flow chart")}>
        <svg className={s.canvas} viewBox={`0 0 ${graph.width} ${graph.height}`} style={{ minWidth: Math.max(580, graph.columns.length * 138) }} role="group" aria-label={panelText("Transfer paths from left to right")}>
          <defs>{colors.map((color, i) => <marker key={color} id={markerId+i} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L7,3.5 L0,7 Z" fill={color} /></marker>)}</defs>
          {graph.columns.map((col, index) => <g key={index}>
            <line x1={col[0]?.x} x2={col[0]?.x} y1={36} y2={graph.height - 7} className={s.guideLine} />
            <text x={col[0]?.x} y={22} textAnchor="middle" className={s.stage}>{stageTitle(index)}</text>
          </g>)}
          {graph.links.map(l => {
            const { from, to } = l;
            const mid = (from.x + to.x) / 2;
            const d = from === to ? `M${from.x+5},${from.y-4} c45,-32 45,30 4,8` : from.stage >= to.stage
              ? `M${from.x-5},${from.y-4} Q${mid},${Math.max(29, Math.min(from.y,to.y)-54)} ${to.x+9},${to.y-4}`
              : `M${from.x+5},${from.y} C${mid},${from.y} ${mid},${to.y} ${to.x-9},${to.y}`;
            const label = shortAddress(from.address) + " to " + shortAddress(to.address) + " · " + l.events.length + " transfer(s)";
            const hot = relevant && l.events.some(e => relevant.has(eventKey(e)));
            const select = () => { setSelection(l.key); setNotice(""); };
            return <g key={l.key} className={s.target} role="button" tabIndex={0} aria-label={label} aria-pressed={selection === l.key}
              onClick={select} onKeyDown={e => activation(e, select)}>
              <title>{label}</title><path d={d} fill="none" stroke={stageColor(from.stage)} strokeWidth={l.width}
                markerEnd={`url(#${markerId + Math.min(from.stage, colors.length-1)})`} strokeDasharray={l.known ? undefined : "3 4"} opacity={hot ? .88 : relevant ? .14 : .48} />
              <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(17, l.width + 4)} />
            </g>;
          })}
          {graph.nodes.map(n => {
            const select = () => { setSelection(n.key); setNotice(""); };
            return <g key={n.key} className={s.target} role="button" tabIndex={0} aria-label={stageTitle(n.stage) + " · " + n.address}
              aria-pressed={selection === n.key} onClick={select} onKeyDown={e => activation(e, select)}>
              <title>{n.address}</title><circle cx={n.x} cy={n.y} r={15} fill="transparent" />
              <circle cx={n.x} cy={n.y} r={Math.min(10, 4 + Math.sqrt(n.events.length) * 2)} fill={stageColor(n.stage)} stroke="#fff" strokeWidth="1.8" />
              <text x={n.x} y={n.y + 22} textAnchor="middle" className={s.nodeLabel}>{shortAddress(n.address)}</text>
            </g>;
          })}
        </svg>
      </div>
      <div className={s.legend}>{graph.columns.map((_, i) => <span key={i}><i style={{ background: stageColor(i) }} />{stageTitle(i)}</span>)}</div>
      {timeline.length > 0 && <div className={s.timeline}>
        <h4>{panelText("Transfer activity")} <small>{panelText("UTC · number of transfers")}</small></h4>
        <div className={s.bars}>{timeline.map(bin => <div key={bin.start} className={s.bin} title={date(bin.start) + " – " + date(bin.end) + " · " + bin.count + " transfers"}>
          <span style={{ height: (bin.count / maxCount * 35) + "px" }} />{bin.count > 0 && <b>{bin.count}</b>}
        </div>)}</div>
        <div className={s.dates}><span>{date(timeline[0].start)}</span>{timeline.at(-1)!.end !== timeline[0].start && <span>{date(timeline.at(-1)!.end)}</span>}</div>
      </div>}
      {picked && <div className={s.detail} aria-label={panelText("Selected evidence")}>
        <div className={s.detailHead}><h4>{("address" in picked) ? panelText("Address evidence") : panelText("Path evidence")}</h4>
          <button type="button" onClick={() => { setSelection(""); setNotice(""); }}>{panelText("Clear selection")}</button></div>
        {"address" in picked && <a className={s.full} href={report.explorerBase + "/address/" + picked.address} target="_blank" rel="noreferrer">{picked.address} ↗</a>}
        <ul>{picked.events.map(e => <li key={eventKey(e)}>
          <TransferAmount transfer={e.transfer} report={report} /> <span>{shortAddress(e.transfer.source)} → {shortAddress(e.transfer.destination)}</span>
          <a href={report.explorerBase + "/tx/" + e.signature} target="_blank" rel="noreferrer">{panelText("Receipt ·")} {e.transfer.instruction} <ArrowUpRight size={13} /></a>
          {e.time !== null && <small> · {new Date(e.time * 1000).toISOString().replace("T"," ").slice(0,19)} UTC</small>}
          {report.network === "solana" && (e.transfer.asset === "sol" || !!e.transfer.mint) && <div>{checked[eventKey(e)] ? <small>{checked[eventKey(e)]}</small> :
            <button type="button" className={s.follow} disabled={!!busy} onClick={() => follow(e)}>
              <GitBranch size={14}/>{busy === eventKey(e) ? panelText("Reading receipts…") : panelText("Trace outgoing from") + " " + shortAddress(e.transfer.destination)}</button>}</div>}
        </li>)}</ul>
      </div>}
    </> : <p className={s.guide}>{panelText(report.wallet ? "No supported transfers were found for this address." : "No supported transfers were found in this receipt.")}</p>}
    <details className={s.import}><summary>{panelText("Add transactions to this chart")}</summary>
      <label>{panelText("Transaction IDs on")} {report.networkLabel}<textarea rows={2} value={input} disabled={!!busy}
        onChange={e => setInput(e.target.value)} placeholder={panelText("Paste up to eight transaction IDs, one per line")} /></label>
      <button type="button" disabled={!!busy || !input.trim()} onClick={addReceipts}>{busy === "import" ? panelText("Reading receipts…") : panelText("Add receipts")}</button>
    </details>
    {notice && <p role="status" className={s.notice}>{panelText(notice)}</p>}
    <p className={s.limit}>{panelText("Arrows show direction. Receipt timestamps establish the order of transfers. Shared accounts can hold funds from multiple sources.")}
      {report.network === "solana" && " " + panelText("Each trace checks up to five recent transactions in later slots for the same asset.")}</p>
  </section>;
}
