"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { useWalletCopy } from "./WalletText";

import { useState } from "react";
import data from "./patt-case.json";
import saved from "./patt-history.json";
import WalletTimeline from "./WalletTimeline";
import timeline from "./wallet-timeline.module.css";
import type { ActivityContext, WalletWindow } from "@/lib/incident-timeline";
import { shortAddress } from "@/lib/incident-flow-graph";
import s from "./fund-flow.module.css";

const chains = ["elysium", "hood", "arb", "hyper", "stable"];
const wallets = [data.wallet1, data.wallet2];
const verified = data.transfers.filter(e => e.proof === "rpc").length;
const label = (addr: string) => addr === data.wallet1 ? "Main wallet" : "Second wallet";
const moment = (v: typeof data.transfers[number]) => ({time:v.time,signature:v.hash,slot:v.slot ?? null});
const caseWindows: WalletWindow[] = [...wallets, data.recipient].map(address => ({
  family:"evm",address,label:address === data.recipient ? "Reported recipient" : label(address),
  first:moment(data.transfers[0]),last:moment(data.transfers.at(-1)!),
}));
const time = (epoch: number) => new Date(epoch * 1000).toISOString().slice(11, 19);
const networkY = (index: number) => 81 + index * 57;
const walletY = [139, 252];
const routes = chains.map((id, index) => {
  const receipts = data.transfers.filter(e => e.chain === id);
  return { id, name: receipts[0].network, y: networkY(index), receipts };
});
const minutes = Array.from({length: Math.floor(data.transfers.at(-1)!.time / 60) - Math.floor(data.transfers[0].time / 60) + 1}, (_, i) => {
  const minute = Math.floor(data.transfers[0].time / 60) + i;
  return { minute, count: data.transfers.filter(e => Math.floor(e.time / 60) === minute).length };
});

export default function PattCase() {
  const { t } = useWalletCopy();
  const [chain, setChain] = useState("all");
  const rows = data.transfers.filter(e => chain === "all" || e.chain === chain);
  return <section className={s.sheet} aria-labelledby="patt-flow-heading">
    <header className={s.heading}><div><p className={s.eyebrow}>{t("WALLET INCIDENT / CASE STUDY")}</p>
      <h3 id="patt-flow-heading">{t("Two wallets. One recipient.")}</h3></div>
      <span className={s.network}><WalletLabel value={"24 NOV 2026 · UTC"} /></span></header>
    <p className={s.guide}>{t("Patt reported losing about $1,200. This chart follows transfers between the three addresses in the public report. The column in the middle identifies the network used for each payment.")} <a className={s.caseLink} href={data.source} target="_blank" rel="noreferrer">{t("Read Patt’s account ↗")}</a></p>
    <div className={s.toolbar}><dl className={s.metrics}>
      <div><dt>{t("Source wallets")}</dt><dd>2</dd></div><div><dt>{t("Networks")}</dt><dd>{routes.length}</dd></div>
      <div><dt>{t("Transfers")}</dt><dd>{data.transfers.length}</dd></div>
    </dl><label className={s.picker}>{t("Network")} <select value={chain} onChange={e => setChain(e.target.value)}>
      <option value="all">{t("All networks")}</option>{routes.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label></div>
    <div className={s.scroll} role="region" tabIndex={0} aria-label={t("Scrollable transaction map")}>
      <svg viewBox="0 0 850 365" style={{minWidth:595}} className={s.canvas} role="group" aria-label={t("Transfers from Patt’s two reported wallets across five networks to the reported receiving address")}>
        <defs><marker id="patt-tip" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L7 3.5 L0 7 Z" fill="#63439c"/></marker></defs>
        {[[100,t("Reported source")],[396,t("Network used")],[741,t("Reported recipient")]].map(([x,name]) => <g key={x}>
          <text x={x} y="25" textAnchor="middle" className={s.stage}>{name}</text><line x1={x} x2={x} y1="43" y2="342" className={s.guideLine}/></g>)}
        {routes.map(l => {
          const highlight = chain === "all" || chain === l.id;
          const select = () => setChain(current => current === l.id ? "all" : l.id);
          return <g key={l.id} className={s.target} opacity={highlight?1:.22} role="button" tabIndex={0} aria-label={l.name + " · " + t(l.receipts.length + " transfers")} aria-pressed={chain===l.id}
            onClick={select} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select()}}}>
            <title>{l.name} · {l.receipts.length}{" "}<WalletLabel value={"transfers · select to see receipts"} /></title>
            {wallets.map((a,i) => {
              const n = l.receipts.filter(e=>e.from===a).length;
              return n ? <path key={a} d={`M100 ${walletY[i]} C225 ${walletY[i]} 270 ${l.y} 396 ${l.y}`} fill="none" stroke={i?"#6499cd":"#397cca"} strokeOpacity=".55" strokeWidth={2+n*2.3}/> : null;
            })}
            <path d={`M396 ${l.y} C549 ${l.y} 600 194 728 194`} fill="none" stroke="#9371b8" strokeOpacity=".68" strokeWidth={2+l.receipts.length*2.3} markerEnd="url(#patt-tip)"/>
            <circle cx="396" cy={l.y} r="15" fill="transparent"/><circle cx="396" cy={l.y} r={5+l.receipts.length} fill="#be5828" stroke="white" strokeWidth="2"/>
            <text x="411" y={l.y-9} className={s.nodeLabel}>{l.name} · {l.receipts.length}</text>
          </g>;
        })}
        {wallets.map((a,i)=><g key={a}><title>{a}</title><circle cx="100" cy={walletY[i]} r="8" fill="#286abc" stroke="#fff" strokeWidth="2"/>
          <text x="100" y={walletY[i]+23} textAnchor="middle" className={s.stage}>{t(label(a))}</text>
          <text x="100" y={walletY[i]+39} textAnchor="middle" className={s.nodeLabel}>{shortAddress(a)}</text></g>)}
        <g><title>{data.recipient}</title><circle cx="741" cy="194" r="11" fill="#2b3040" stroke="white" strokeWidth="2"/>
          <text x="741" y="224" textAnchor="middle" className={s.nodeLabel}>{shortAddress(data.recipient)}</text></g>
      </svg>
    </div>
    <p className={s.guide}>{t("Path width shows the number of transfers. {verified} of {total} have been verified directly against RPC receipts.", {verified, total: data.transfers.length})} {verified < data.transfers.length && t("The remaining transfers are supported by address-history records.")} {t("Select a network to inspect its receipts.")}</p>
    <div className={s.timeline}><h4>{t("Transfers by minute")} <small><WalletLabel value={"24 November · UTC"} /></small></h4>
      <div className={s.bars}>{minutes.map(m=><div key={m.minute} className={s.bin} title={time(m.minute*60)+" UTC · "+t(m.count+" transfers")}>
        <span style={{height:m.count / Math.max(...minutes.map(v=>v.count))*35+"px"}}/>{m.count>0&&<b>{m.count}</b>}</div>)}</div>
      <div className={s.dates}><span>{time(minutes[0].minute*60).slice(0,5)}</span><span>{time(minutes.at(-1)!.minute*60).slice(0,5)}</span></div>
    </div>
    <details className={s.import} key={chain} open={chain!=="all"}><summary>{t("Inspect {count} transaction receipts", {count: rows.length})}</summary>
      <div className={s.caseRows}>{rows.map(e=><div key={e.chain+e.hash}>
        <time>{time(e.time)} UTC</time><span>{t(label(e.from))} · {e.network}</span>
        <strong>{e.amount} {e.asset}</strong><a href={e.explorer+"/tx/"+e.hash} target="_blank" rel="noreferrer">{t("View transaction ↗")}</a>
        <small>{e.proof==="rpc" ? e.action+" · " + t("RPC receipt verified") : t("Indexed by Rabby · RPC confirmation pending")}</small>
      </div>)}</div>
    </details>
    <details className={s.import}><summary>{t("Why one Arbitrum entry is excluded")}</summary>
      <p className={s.guide}>{t("A later token entry repeats the native ETH transfer’s displayed amount. Its source is")} <code className={s.full}>0x9d2e38f1a93d848a5b99d0d14dbb769af752598a</code>{t(". It shares the main wallet’s first and last characters, but the full addresses differ.")} <a className={s.caseLink} href="https://arbiscan.io/tx/0xa5b20497dc1a681f455118f7f4dbe1c7c12f4319cba1f83eb2f51419c0c39a5a" target="_blank" rel="noreferrer">{t("Inspect the excluded entry ↗")}</a></p>
    </details>
    <p className={s.limit}>{t("The receipts identify accounts and assets. Who authorized these transfers and how access was obtained remain unresolved.")}</p>
    <section className={timeline.trace} aria-labelledby="patt-usdg-heading">
      <header><div><p>{t("SolShield / Patt case study")}</p><h4 id="patt-usdg-heading">{t("Following 393.698295 USDG")}</h4></div><span><WalletLabel value={"Robinhood Chain · UTC"} /></span></header>
      <ol>
        <li><time dateTime="2026-11-16T02:48:39Z"><WalletLabel value={"16 Nov · 02:48:39"} /></time><div><strong>{t("The main wallet grants an unlimited allowance")}</strong><p>{t("The wallet allows")} <code>0x50c4e7…5909</code> {t("to spend its USDG.")}</p></div><a href="https://robinhoodchain.blockscout.com/tx/0x3106622ec208cfebb8026b1637c6085847a558449a8491c1c14ae9c2f12778ca" target="_blank" rel="noreferrer">{t("Receipt ↗")}</a></li>
        <li><time dateTime="2026-11-24T10:16:39Z"><WalletLabel value={"24 Nov · 10:16:39"} /></time><div><strong>{t("393.698295 USDG leaves the main wallet")}</strong><p>{t("The main wallet submits a direct token transfer to")} <code>0xb5a550…0c49</code>.</p></div><a href="https://robinhoodchain.blockscout.com/tx/0x8c042f724b0e84e289a4c49cf0fc96ab4ecabd8d39818973d142b7dfb590c530" target="_blank" rel="noreferrer">{t("Receipt ↗")}</a></li>
        <li><time dateTime="2026-11-24T17:34:58Z"><WalletLabel value={"24 Nov · 17:34:58"} /></time><div><strong>{t("The recipient sends the same amount onward")}</strong><p><code>0xb5a550…0c49</code> {t("sends 393.698295 USDG to")} <code>0x4cd00e…bc31</code>.</p></div><a href="https://robinhoodchain.blockscout.com/tx/0x69cc644cad4c0b9a679a21eb90bd4fe819499459e18e56b90038da19fa13b03b" target="_blank" rel="noreferrer">{t("Receipt ↗")}</a></li>
      </ol>
      <footer>{t("The direct transfer did not use the earlier allowance. Who initiated it remains unknown.")}</footer>
    </section>
    <WalletTimeline windows={caseWindows} saved={saved.wallets as Record<string, ActivityContext>} />
    <p className={s.guide}>{t("Later on Ethereum, the reported recipient sent 1,175 USDT to")} <code className={s.full}>0x6cac28b4e6312e55332d5398f421839c230bfbce</code>{t(". The receipt confirms that transfer. The origin of every USDT in it remains unresolved.")} <a className={s.caseLink} href="https://etherscan.io/tx/0x341a85be4f1d5b6c414345268bd31a8bf5dba197913f98b90e4e7057e8d2faf1" target="_blank" rel="noreferrer">{t("Inspect the Ethereum receipt ↗")}</a></p>
  </section>;
}
