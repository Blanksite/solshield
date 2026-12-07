"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { usePanelText } from "./panel-language";
import { useEffect, useId, useState } from "react";
import { walletReceiptFacts, type ActivityContext, type ActivityRow, type ActivitySide, type WalletWindow } from "@/lib/incident-timeline";
import type { IncidentReport } from "@/lib/wallet-incident";
import s from "./wallet-timeline.module.css";

const utc = (t: number) => new Date(t * 1000).toISOString().replace("T"," ").slice(0,19);
const short = (address: string) => address.slice(0,7) + "…" + address.slice(-5);

function ReceiptCheck({row,wallet}: {row: ActivityRow;wallet:string}) {
  const panelText = usePanelText();
  const [facts,setFacts]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if (!row.network) return null;
  async function inspect() {
    setBusy(true); setError("");
    try {
      const r=await fetch("/api/wallet-incident",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({network:row.network,signature:row.hash,wallet}),signal:AbortSignal.timeout(42000)});
      if(!r.ok)throw Error();
      const report:IncidentReport=await r.json();
      if(report.network!==row.network || report.signature!==row.hash)throw Error();
      setFacts(walletReceiptFacts(report,wallet));
    } catch {setError("Could not verify this receipt.");} finally {setBusy(false);}
  }
  return <div>{facts.length ? <div aria-label={panelText("Receipt details")}>{facts.map((v,i)=><p key={i}>{v}</p>)}</div> :
    <button disabled={busy} type="button" onClick={inspect}>{busy?panelText("Checking…"):panelText("Check transfers and permissions")}</button>}{error && <p role="status">{panelText(error)}</p>}</div>;
}

function Entries({ side, label, wallet }: { side: ActivitySide; label: string; wallet:string }) {
  const panelText = usePanelText();
  return <section className={s.side}><h4>{label}</h4>
    {side.rows.length > 0 ? <ol>{side.rows.map(row => <li key={row.url}>
      <div className={s.line}><strong><WalletLabel value={row.activity} /></strong><span>{row.chain}</span></div>
      <div><WalletLabel value={row.detail} /></div><time dateTime={new Date(row.time*1000).toISOString()}>{utc(row.time)} UTC</time>
      <div className={s.line}><small><WalletLabel value={row.source} /> · <WalletLabel value={row.status} /></small><a href={row.url} target="_blank" rel="noreferrer" aria-label={panelText("Open transaction " + row.hash)}>{panelText("Receipt ↗")}</a></div>
      <ReceiptCheck key={wallet+"/"+row.hash} row={row} wallet={wallet}/>
    </li>)}</ol> : <p>{side.status === "unavailable" ? panelText("The history provider did not respond.") : panelText("No matching activity in the sampled records.")}</p>}
    {side.status === "partial" && <p>{panelText("Partial sample. Other transactions may be closer to the selected window.")}</p>}
    {side.skipped > 0 && <p>{side.skipped} {side.skipped === 1 ? <WalletLabel value={"entry omitted"} /> : <WalletLabel value={"entries omitted"} />}{" "}<WalletLabel value={"due to provider flags, unsupported data or an unconfirmed address match."} /></p>}
  </section>;
}

export default function WalletTimeline({windows, saved}: {windows: WalletWindow[]; saved?: Record<string, ActivityContext>}) {
  const panelText = usePanelText();
  const id = useId();
  const [address, setAddress] = useState("");
  const [attempt, retry] = useState(0);
  const [refresh, setRefresh] = useState(false);
  const [reply, setReply] = useState<{key: string; data?: ActivityContext; error?: string} | null>(null);
  const w = windows.find(v => v.address === address) ?? windows[0];
  const snapshot = w && !refresh ? saved?.[w.address] : undefined;
  const request = w ? JSON.stringify({family:w.family,address:w.address,first:w.first,last:w.last}) : "";
  const key = request + "/" + attempt;
  useEffect(() => {
    if (!request || snapshot) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),44000);
    let current = true;
    async function read() {
      try {
        const response = await fetch("/api/wallet-incident/history", { method:"POST",headers:{"Content-Type":"application/json"},body:request,signal:controller.signal });
        if (!response.ok) throw new Error(response.status === 429 ? "Too many checks. Try again shortly." : "Could not load wallet history.");
        const data: ActivityContext = await response.json();
        if (current) setReply({key,data});
      } catch (err) {
        if (current) setReply({key,error:controller.signal.aborted ? "The history request timed out." : err instanceof Error ? err.message : "History unavailable."});
      } finally {clearTimeout(timer);}
    }
    void read();
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  },[request,key,snapshot]);
  if (!w) return null;
  const data = snapshot ?? (reply?.key === key ? reply.data : undefined);
  const error = !data && reply?.key === key ? reply.error : null;
  return <section className={s.panel} aria-labelledby={id+"title"}>
    <div className={s.header}><div><h3 id={id+"title"}>{panelText("Before and after")}</h3>
      <p>{panelText("Compare wallet activity around the selected transfers. Timing alone does not establish what caused an incident.")}</p></div>
      <label>{panelText("Wallet")}<select value={w.address} onChange={e=>{setAddress(e.target.value);setRefresh(false);}}>
        {windows.map(v=><option key={v.address} value={v.address}>{v.label} · {short(v.address)}</option>)}</select></label></div>
    <div className={s.anchor}><span>{panelText("Selected transfer window · UTC")}</span><strong>{utc(w.first.time)}{w.last.time !== w.first.time && " → " + utc(w.last.time)}</strong><code>{w.address}</code></div>
    {data ? <>
      <div className={s.columns}><Entries side={data.before} label={panelText("Before the first transfer")} wallet={w.address}/><Entries side={data.after} label={panelText("After the last transfer")} wallet={w.address}/></div>
      <p>{snapshot ? panelText("Saved history") : panelText("History checked")} {utc(data.asOf)}{" "}<WalletLabel value={"UTC. Up to five entries per side. Entries in the same"} />{" "}{w.family==="solana"?<WalletLabel value={"slot"} />:<WalletLabel value={"second"} />}{" "}<WalletLabel value={"as a boundary are excluded. Later activity is sampled through seven days after the window or the check time, whichever comes first."} />{w.family === "evm" && <WalletLabel value={"EVM history covers transactions where this address appears as the sender or direct recipient. Transfers recorded only in contract logs can be missing."} />}</p>
    </> : <p role="status">{error ? panelText(error) : panelText("Reading wallet history…")}</p>}
    {(data || error) && <button type="button" onClick={()=>{setRefresh(true);retry(n=>n+1);}}>{panelText("Refresh history")}</button>}
  </section>;
}
