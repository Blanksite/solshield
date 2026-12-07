"use client";

import { useSiteLanguage } from "@/components/SiteLanguage";
import { useToolText } from "@/components/ToolText";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Bell, Eye, Radio, LockKeyhole, Wallet } from "lucide-react";
import type { WatchView, WatchItem } from "@/lib/privacy-watch";
import { localExplanation, operationLabels } from "@/lib/rings-visibility";
import styles from "../privacy-check.module.css";
import theme from "./watch.module.css";
import {useBrowserWatch} from "./use-browser-watch";

const path = "/api/privacy-check/watch";
function Event({ item }: { item: WatchItem }) {
  const t = useToolText();
  const { lang } = useSiteLanguage();
  const [answer, setAnswer] = useState<{ source: string; text: string } | null>(null), [busy, setBusy] = useState(false);
  const op = item.preview.operation;
  async function explain() {
    setBusy(true);
    let result = { source: "Local explanation", text: localExplanation(op,"amount") };
    try {
      const res = await fetch("/api/privacy-check/explain",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({operation:op,question:"amount"}),signal:AbortSignal.timeout(12000)});
      if (res.ok) {
        const body = await res.json();
        if (typeof body.text === "string") result = { source: body.source === "venice" ? "Venice AI" : "Local explanation", text: body.text };
      }
    } catch { /* Preserve the deterministic explanation. */ }
    setAnswer(result); setBusy(false);
  }
  const Icon = op === "transfer" ? LockKeyhole : Eye;
  return <li className={styles.watchEvent}><div className={styles.watchLine}><strong>{t(operationLabels[op])}</strong>
    <span className={op === "transfer" ? styles.encrypted : op === "withdrawal" ? styles.public : styles.unverified}><Icon size={14} />
      {op === "transfer" ? t("Amount encrypted") : op === "withdrawal" ? t("{0} SOL public", item.preview.publicWithdrawalSol ?? "—") : t("Unverified")}</span></div>
    <div className={styles.eventLinks}><a href={"https://explorer.solana.com/tx/"+item.signature} target="_blank" rel="noreferrer">{t("Slot")} {item.slot.toLocaleString(lang)} ↗</a>
      {op !== "unverified" && <button type="button" onClick={explain} disabled={busy || !!answer}>{busy ? t("Checking…") : t("Explain with Venice")}</button>}</div>
    {answer && <p className={styles.small}>{t(answer.source)} · {t(answer.text)}</p>}{op==="unverified" && <p className={styles.small}>{t(item.preview.detail)}</p>}
  </li>;
}

export default function WatchDashboard() {
  const t = useToolText();
  const { lang } = useSiteLanguage();
  const [hostedWatch,setHostedWatch]=useState<WatchView|null>(null);
  const [browser,setBrowser]=useState(false), [hostedOnline,setHostedOnline]=useState(false), [hostedReady,setHostedReady]=useState(false);
  const [input,setInput]=useState(""), [hostedBusy,setHostedBusy]=useState(false), [hostedError,setHostedError]=useState("");
  const [consent,setConsent]=useState(false);
  const local = useBrowserWatch(browser);
  const sequence=useRef(0), mutating=useRef(false);
  const refreshHosted=useCallback(async (command?: Record<string,unknown>) => {
    if (mutating.current) return;
    if (command) { mutating.current=true; setHostedBusy(true); }
    const rev=++sequence.current;
    try {
      const res=await fetch(path,{method:command?"POST":"GET",cache:"no-store",signal:AbortSignal.timeout(18000),
        ...(command?{headers:{"Content-Type":"application/json"},body:JSON.stringify(command)}:{})});
      const data=await res.json();
      if (rev!==sequence.current) return;
      if (data.mode==="browser") { setBrowser(true); setHostedError(""); return; }
      if (!res.ok) throw new Error(data.error || "Request failed.");
      setHostedWatch(data.watch);setHostedOnline(data.workerOnline);setHostedError("");
      if(command?.action==="start")setInput("");
    } catch (reason) {if(rev===sequence.current)setHostedError(reason instanceof Error ? reason.message : "Could not load Privacy Watch.");}
    finally {if(command){mutating.current=false;setHostedBusy(false);} if(rev===sequence.current)setHostedReady(true);}
  },[]);
  useEffect(()=>{void refreshHosted();return ()=>{sequence.current++;};},[refreshHosted]);
  useEffect(()=>{
    if (browser) return;
    const update=()=>{if(!document.hidden)void refreshHosted();};
    const timer=setInterval(update,hostedWatch && !hostedWatch.lastCheck ? 3000 : 15000);
    document.addEventListener("visibilitychange",update);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",update);};
  },[browser,refreshHosted,hostedWatch?.lastCheck,hostedWatch?.address]);
  const watch = browser ? local.watch : hostedWatch;
  const ready = browser ? local.ready : hostedReady;
  const busy = browser ? local.busy : hostedBusy;
  const online = browser || hostedOnline;
  const error = browser ? local.error : hostedError;
  const alertsOn = browser ? local.watch?.alertsFrom != null : hostedWatch?.alertsOn;
  const catchingUp = browser ? !!local.watch?.checkpoint.pendingHead : hostedWatch?.catchingUp;
  async function start() {
    if (!browser) return refreshHosted({action:"start",address:input.trim()});
    if (consent && await local.perform({action:"start",address:input.trim()})) { setInput("");setConsent(false); }
  }
  async function stop() {
    if (browser) {setConsent(false);await local.perform({action:"stop"});}
    else await refreshHosted({action:"stop"});
  }
  async function alerts(enabled:boolean) {
    if (browser) await local.perform({action:"alerts",enabled});
    else await refreshHosted({action:"alerts",enabled,address:watch?.address});
  }
  return <div className={styles.grid}>
    <section className={`${styles.panel} ${theme.wallet}`}><h2 className={theme.heading}><Wallet size={19} aria-hidden="true" />{t("Watched wallet")}</h2>
      {!ready ? <p role="status" className={styles.muted}>{t("Loading Privacy Watch…")}</p> : watch ? <>
        <p className={styles.watchAddress}>{watch.address}</p>
        <p className={styles.muted} role="status">{t(!online ? "Worker offline. Saved history is available." : watch.issue || (catchingUp ? "Catching up on finalized activity…" : watch.lastCheck ? "Monitoring finalized activity" : "Checking recent transactions…"))}</p>
        {watch.lastCheck && <p className={styles.small}>{t("Last checked {0} · {1} transactions checked", new Date(watch.lastCheck).toLocaleTimeString(lang), watch.checked)}</p>}
        {!!watch.unsupported && <p className={styles.small}>{t("{0} transactions used a version this agent could not inspect.", watch.unsupported)}</p>}
        <label className={styles.watchToggle}><input type="checkbox" checked={!!alertsOn} disabled={busy}
          onChange={e=>void alerts(e.target.checked)}/>{t("Notify me when a payment amount is public")}</label>
        <button type="button" className={styles.secondary} disabled={busy} onClick={()=>void stop()}>{t("Stop watching")}</button>
      </> : <form onSubmit={e=>{e.preventDefault();void start();}}>
        <p className={styles.muted}>{t("Enter a public address. No wallet connection or signature required.")}</p>
        <label className={styles.watchLabel} htmlFor="watch-wallet">{t("Solana mainnet address")}</label>
        <input id="watch-wallet" className={styles.signatureInput} value={input} onChange={e=>setInput(e.target.value)} maxLength={44} spellCheck={false} autoCorrect="off" autoCapitalize="none" placeholder={t("Paste a wallet address")} />
        {browser && <label className={styles.watchToggle}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />
          <span>{t("Allow PublicNode to read this address. Its Solana RPC receives the wallet address and my IP address.")}</span></label>}
        <button type="submit" disabled={busy || !input.trim() || !online || (browser && !consent)} className={`${styles.action} ${theme.start}`}><Radio size={17}/>{busy?t("Starting…"):browser?t("Start browser watch"):t("Start watching")}</button>
        {!online && !error && <p className={styles.small}>{t("Agent offline. Reconnecting…")}</p>}
      </form>}
      {error && <p role="alert" className={styles.error}>{t(error)}</p>}
      {browser ? <p className={styles.scope}>{t("This browser checks the latest 12 finalized transactions and follows new activity while this tab is visible. Reopen it within 24 hours to catch up. Stop watching to clear the address, activity and alerts from this browser.")}</p> :
      <p className={styles.scope}>{t("The agent starts with the latest 12 finalized transactions, then checks new activity in the background for 24 hours. Return in this browser to read your inbox. You can start a new watch after it expires.")}</p>}
    </section>
    <div className={styles.watchFeed}><section className={`${styles.panel} ${theme.alerts}`} aria-labelledby="inbox-title">
      <h2 id="inbox-title" className={theme.heading}><Bell size={19} aria-hidden="true" />{t("Public amount alerts")}</h2>
      {watch?.alerts.length ? <ul className={styles.watchList}>{watch.alerts.map(item=><li key={item.signature} className={styles.watchEvent}>
        <strong>{t("{0} SOL visible on-chain", item.preview.publicWithdrawalSol ?? "—")}</strong><div className={styles.eventLinks}><a href={"https://explorer.solana.com/tx/"+item.signature} target="_blank" rel="noreferrer">{t("View finalized withdrawal ↗")}</a></div></li>)}</ul>
        : <p className={styles.muted}>{alertsOn?t("New finalized public SOL withdrawals will appear here."):t("Enable alerts on a watched wallet to start your inbox.")}</p>}
    </section><section className={`${styles.panel} ${theme.activity}`}><h2 className={theme.heading}><Activity size={19} aria-hidden="true" />{t("Rings activity")}</h2>
      {watch?.history.length ? <ul className={styles.watchList}>{watch.history.map(item=><Event item={item} key={item.signature}/>)}</ul> :
        <p className={styles.muted}>{watch?.lastCheck?t("No Rings activity found in the transactions checked."):t("Finalized Rings transactions referencing this address appear here.")}</p>}
      <p className={styles.scope}>{t("Up to 100 recent Rings transactions and 100 alerts. Default Ring transfers and direct SOL withdrawals are supported. Other recognized Rings formats appear as Unverified. Venice receives only the operation type and selected question.")}</p>
    </section></div>
  </div>;
}
