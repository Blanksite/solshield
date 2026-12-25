"use client";

import { WalletLabel } from "@/components/tools/WalletLabel";
import { useWalletCopy } from "./WalletText";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowRight, FileText, Link2, LoaderCircle, LockKeyhole, Route, Wallet } from "lucide-react";
import bs58 from "bs58";
import type { Investigation, Lead } from "@/lib/incident-investigation";
import { receiptTransfers } from "@/lib/incident-receipt-scope";
import type { IncidentNetwork, IncidentReport } from "@/lib/wallet-incident";
import type { TerminalWalletTarget } from "@/lib/wallet-terminal-links";
import FundFlow, { getEvents } from "./FundFlow";
import WalletTimeline from "./WalletTimeline";
import { walletWindows, type MatchedReceipt } from "@/lib/incident-timeline";
import ShareIncidentReport, { mergeAddedReceipts, withAddedReceipts, type ReceiptSelection } from "./ShareIncidentReport";
import s from "./wallet-incident.module.css";
import entry from "./incident-entry.module.css";
import IncidentSteps from "./IncidentSteps";
import AttachedContractNotice from "./AttachedContractNotice";
import type { UniversalTxAutopsyReport } from "@/lib/tx-autopsy";

type Checked = { lead: Lead; report: IncidentReport | null; issue?: string };
type NetworkOption = { key: IncidentNetwork; label: string; explorer: string };
type InputKind = "wallet" | "transaction" | "post";
export type WalletExample = "flow" | "patt" | "mamahramonu";
const short = (v: string) => v.slice(0, 8) + "…" + v.slice(-6);
const choices = {
  wallet: { title: "Wallet address", icon: Wallet, label: "Public wallet address or link", help: "Copy the address from the Receive screen in your wallet. You’ll be able to choose a transaction from its recent activity.", placeholder: "Paste a public wallet address", action: "Find transactions" },
  transaction: { title: "Transaction ID", icon: FileText, label: "Transaction ID or link", help: "Open the payment in your wallet’s activity and copy its ID or explorer link.", placeholder: "Paste a transaction ID or explorer link", action: "Check transaction" },
  post: { title: "X post", icon: Link2, label: "Link to a public X post", help: "We’ll look for wallet addresses and transactions in the text of the post.", placeholder: "https://x.com/name/status/…", action: "Check post" },
};
const evmWallet = /^0x[\da-f]{40}$/i;
const evmHash = /^0x[\da-f]{64}$/i;
const tronHash = /^[\da-f]{64}$/i;
const publicPost = /^https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:[a-z0-9_]{1,15}|i\/web)\/status\/\d{10,20}\/?(?:[?#]\S*)?$/i;
function solanaId(value: string, bytes: 32 | 64) {
  return value.length >= bytes && value.length <= (bytes === 32 ? 44 : 88) &&
    /^[1-9A-HJ-NP-Za-km-z]+$/.test(value) && bs58.decode(value).length === bytes;
}
function publicWallet(value: string) { return evmWallet.test(value) || solanaId(value, 32); }

function explorerInput(input: string, networks: NetworkOption[]) {
  let url: URL;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname === "tronscan.org" || url.hostname === "www.tronscan.org") {
    const match = /^#\/transaction\/([\da-f]{64})\/?$/i.exec(url.hash);
    return match ? { network: "tron" as const, kind: "tx", id: match[1] } : null;
  }
  const network = ["solscan.io", "explorer.solana.com"].includes(url.hostname) ? "solana" : networks.find(n => new URL(n.explorer).hostname === url.hostname)?.key;
  const match = /^\/(tx|address|account)\/([A-Za-z0-9]+)\/?$/.exec(url.pathname);
  if (!network || !match || (url.searchParams.has("cluster") && url.searchParams.get("cluster") !== "mainnet-beta")) return null;
  const isTx = match[1] === "tx";
  if (network === "solana" ? !solanaId(match[2], isTx ? 64 : 32) : !(isTx ? evmHash : evmWallet).test(match[2])) return null;
  return { network, kind: match[1], id: match[2] };
}

function identifyEntry(value: string, link: ReturnType<typeof explorerInput>, networks: NetworkOption[]): { kind: InputKind; message: string; chain?: string } | null {
  if (link) {
    const chain = link.network === "solana" ? "Solana" : link.network === "tron" ? "TRON" : networks.find(n => n.key === link.network)?.label;
    return link.kind === "tx"
      ? { kind: "transaction", message: "This link points to a transaction on {chain}.", chain }
      : { kind: "wallet", message: "This link points to an address on {chain}.", chain };
  }
  if (publicPost.test(value)) return { kind: "post", message: "This link points to a post on X." };
  if (publicWallet(value)) return {
    kind: "wallet", message: evmWallet.test(value) ? "This looks like an Ethereum-style address. It may be used on several networks." : "This looks like a Solana address.",
  };
  // A bare ID can look like a secret key. Switching fields stays local;
  // it is only submitted after the user confirms the Transaction ID workflow.
  if (evmHash.test(value) || tronHash.test(value) || solanaId(value, 64)) {
    return { kind: "transaction", message: "Use the public transaction ID from your wallet’s activity." };
  }
  return null;
}

async function lookup<T>(path: string, body: object, timeout: number, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (response.status === 429) throw new Error("There have been too many checks. Try again in a moment.");
    if (response.status === 404) throw new Error("We couldn’t find that transaction. Check the ID and the network shown in your wallet.");
    throw new Error(data?.error ?? "We couldn’t get the public records. Try again in a moment.");
  }
  return data;
}

async function readReceipt(network: IncidentNetwork, signature: string, wallet: string, signal: AbortSignal) {
  const report = await lookup<IncidentReport>("/api/wallet-incident", { network, signature, wallet }, 53000, signal);
  if (report.network !== network || report.signature !== (network === "solana" ? signature : signature.toLowerCase())) {
    throw new Error("The transaction returned didn’t match the one you entered. Check the ID and try again.");
  }
  return report;
}

function lookupError(e: unknown) {
  if (e instanceof DOMException || e instanceof TypeError) return "The lookup couldn’t finish. Check your connection and try again.";
  return e instanceof Error ? e.message : "The lookup couldn’t finish.";
}

export default function IncidentIntake({ networks, onStart, onInspect, onExample, beforeForm, showingReport, initialWallet }: {
  networks: NetworkOption[];
  initialWallet?: TerminalWalletTarget;
  onStart: () => void;
  showingReport: boolean;
  onInspect: (report: IncidentReport | UniversalTxAutopsyReport) => void;
  onExample: (example: WalletExample) => void;
  beforeForm?: ReactNode;
}) {
  const { lang, t } = useWalletCopy();
  const [kind, setKind] = useState<InputKind>("wallet");
  const [values, setValues] = useState({ wallet: initialWallet?.address ?? "", transaction: "", post: "" });
  const input = values[kind].trim();
  const [extra, setExtra] = useState("");
  const [walletFilter, setWalletFilter] = useState("");
  const [network, setNetwork] = useState(initialWallet?.network ?? "");
  const [result, setResult] = useState<Investigation | null>(null);
  const [checked, setChecked] = useState<Checked[]>([]);
  const [added, setAdded] = useState<IncidentReport[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [batchRange, setBatchRange] = useState({ first: 0, last: 0, total: 0 });
  const [error, setError] = useState("");
  const [pickerWallet, setPickerWallet] = useState("");
  const [controlWallets, setControlWallets] = useState<string[]>([]);
  const [pendingLead, setPendingLead] = useState<Lead | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const lastChoice = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const request = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setReady(true); return () => request.current?.abort(); }, []);
  const hint = explorerInput(input, networks);
  const recognized = identifyEntry(input, hint, networks);
  const suggestedKind = recognized && recognized.kind !== kind ? recognized.kind : null;
  const isEvmId = kind === "transaction" && evmHash.test(input);
  const isTronId = kind === "transaction" && (tronHash.test(input) || hint?.network === "tron" || (isEvmId && network === "tron"));
  const option = choices[kind];

  const step = showingReport ? 3 : pickerWallet && result ? 2 : 1;
  const showSteps = kind !== "post";

  function editInput() {
    clearCheck();
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function returnToList() {
    onStart();
    setError("");
    requestAnimationFrame(() => {
      const button = lastChoice.current ? document.getElementById(lastChoice.current) : null;
      (button ?? listHeading.current)?.focus();
    });
  }

  async function chooseTransaction(lead: Lead, buttonId: string) {
    if (busy || !pickerWallet) return;
    lastChoice.current = buttonId;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setPendingLead(lead); setError("");
    try {
      const report = await readReceipt(lead.network, lead.signature, pickerWallet, controller.signal);
      if (!controller.signal.aborted) onInspect(report);
    } catch (e) {
      if (!controller.signal.aborted) setError(lookupError(e));
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setPendingLead(null); }
    }
  }

  function clearCheck() {
    request.current?.abort();
    request.current = null;
    setBusy(false); setProgress(""); setError(""); setResult(null); setChecked([]); setAdded([]); setSelected("");
    setPickerWallet(""); setPendingLead(null); setControlWallets([]); lastChoice.current = null;
    onStart();
  }
  function changeKind(next: InputKind) {
    clearCheck();
    setKind(next); setExtra(""); setNetwork(""); setWalletFilter("");
  }

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !input) return;
    if (suggestedKind) {
      setValues(previous => ({ ...previous, [suggestedKind]: input }));
      changeKind(suggestedKind);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    clearCheck();
    if (kind === "wallet" && !(hint && hint.kind !== "tx") && !publicWallet(input)) {
      setError(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(input) ? "For TRON, choose Transaction ID above and paste the ID from your wallet’s activity." : "Paste the full public address from your wallet, or its page on a supported explorer."); return;
    }
    if (kind === "post" && !publicPost.test(input)) {
      setError("Open the public post on X and copy its link. The link should include /status/."); return;
    }
    if (kind === "post" && extra.trim() && !publicWallet(extra.trim()) && !solanaId(extra.trim(), 64) && !evmHash.test(extra.trim()) && !explorerInput(extra.trim(), networks)) {
      setError("Check the extra address, transaction ID, or explorer link you added."); return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      if (kind === "transaction") {
        const id = hint?.id ?? input;
        if ((hint && hint.kind !== "tx") || (!solanaId(id, 64) && !evmHash.test(id) && !tronHash.test(id))) throw new Error("Paste the full transaction ID or its explorer link. You can find it in your wallet’s activity.");
        const chain = hint?.network ?? (isTronId ? "tron" : evmHash.test(id) ? networks.find(n => n.key === network)?.key : "solana");
        const wallet = isTronId ? "" : walletFilter.trim();
        if (wallet && (chain === "solana" ? !solanaId(wallet, 32) : !evmWallet.test(wallet))) throw new Error("Check that the wallet address belongs to the same network as this transaction.");
        setProgress("Reading this transaction…");
        if (chain === "tron" || !chain) {
          const expectedHash = chain === "tron" ? id.toLowerCase().replace(/^0x/, "") : id.toLowerCase();
          const report = await lookup<UniversalTxAutopsyReport>("/api/tx-autopsy", { tx: expectedHash, chain, wallet: wallet || undefined }, 65000, controller.signal);
          if (report.chainFamily !== (chain === "tron" ? "tron" : "evm") || report.txHash.toLowerCase() !== expectedHash) {
            throw new Error("The transaction returned didn’t match the one you entered. Check the ID and try again.");
          }
          if (!controller.signal.aborted) onInspect(report);
          return;
        }
        const report = await readReceipt(chain, id, wallet, controller.signal);
        if (!controller.signal.aborted) onInspect(report);
        return;
      }
      setProgress(kind === "wallet" ? "Looking up recent transactions…" : "Reading the public post…");
      const chooseBeforeReading = kind === "wallet" && window.matchMedia("(max-width: 700px)").matches;
      const selectedNetwork = kind === "wallet" ? (evmWallet.test(input) ? network : "") : network;
      // Start this check right away: it matters even when the wallet has no history we can read.
      const searched = hint?.id ?? input;
      if (kind === "wallet" && evmWallet.test(searched)) setControlWallets([searched.toLowerCase()]);
      const data = await lookup<Investigation>("/api/wallet-incident/discover", { input, network: selectedNetwork, extra: kind === "post" ? extra : "" }, 47000, controller.signal);
      if (controller.signal.aborted) return;
      setResult(data);
      if (kind === "post") setControlWallets(data.addresses.filter(item => evmWallet.test(item)).slice(0, 3));
      if (chooseBeforeReading) {
        setPickerWallet(hint?.id ?? input);
        requestAnimationFrame(() => listHeading.current?.focus());
        return;
      }
      for (let i = 0; i < data.leads.length; i += 2) {
        setBatchRange({ first: i + 1, last: Math.min(i + 2, data.leads.length), total: data.leads.length });
        setProgress("Reading transactions {first}–{last} of {total}…");
        const batch = await Promise.all(data.leads.slice(i, i + 2).map(async (lead): Promise<Checked> => {
          try {
            const report = await lookup<IncidentReport>("/api/wallet-incident", { network: lead.network, signature: lead.signature, wallet: kind === "wallet" ? data.addresses[0] : undefined }, 53000, controller.signal);
            if (report.network !== lead.network || report.signature !== lead.signature) throw new Error("Receipt identity did not match.");
            return { lead, report };
          } catch (e) { return { lead, report: null, issue: e instanceof Error ? e.message : "Receipt unavailable." }; }
        }));
        if (controller.signal.aborted) return;
        setChecked(prev => [...prev, ...batch]);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(lookupError(e));
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setProgress(""); }
    }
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
  const networkField = <div className={entry.network}><label className={entry.field} htmlFor="intake-network">{t("Which network?")}</label>
    <select className={entry.select} id="intake-network" value={network} onChange={e => setNetwork(e.target.value)} disabled={busy}>
      <option value="">{t("Look across supported networks")}</option>
      {networks.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}
      {isEvmId && <option value="tron">TRON</option>}
    </select></div>;
  function viewExample(value: WalletExample) {
    if (!busy) onExample(value);
  }
  return <>
    <header className={s.hero}>
      <div className={s.heroText}>
        <p className={s.network}><span aria-hidden="true" />{" "}<WalletLabel value={"Wallet Incident Check"} /></p>
        <h1>{t("Where did my")} <span>{t("crypto go?")}</span></h1>
        <p className={s.intro}>{t("Look up a wallet or a payment to see what moved and which address received it.")}</p>
        <div className={s.heroActions}>
          <a href="#incident-wizard" className={s.heroStart} onClick={event => { if (step !== 1) { event.preventDefault(); editInput(); } }}>{t("Start a check")} <ArrowDown size={15} aria-hidden="true" /></a>
          <button type="button" onClick={() => viewExample("flow")} disabled={!ready || busy}>
            <Route size={16} aria-hidden="true" /> {t("Try a guided trace")} </button>
        </div>
        <p className={s.readOnly}><LockKeyhole size={15} aria-hidden="true" /> {t("No wallet connection or signature needed.")}</p>
      </div>
    </header>
    {beforeForm}
    <section id="incident-wizard" className={entry.start} tabIndex={-1} aria-label={t("Start a wallet check")}>
    {showSteps && <IncidentSteps step={step} direct={kind === "transaction"} />}
    {showSteps && step !== 1 && <div className={pickerWallet ? entry.pickerNav : entry.mobileNav}>
      {step === 3 && pickerWallet && <button type="button" onClick={returnToList}>{t("Choose another transaction")}</button>}
      <button type="button" onClick={editInput}>{t("Change input")}</button>
    </div>}
    <div id="incident-start-card" className={entry.card + (showSteps && step !== 1 ? " " + entry.hideOnPhone : "")}>
      <form onSubmit={run}>
        <fieldset className={entry.choices}>
          <legend>{t("What do you have?")}</legend>
          <div className={entry.choiceRow}>{(Object.keys(choices) as InputKind[]).map(key => {
            const Icon = choices[key].icon;
            return <label className={entry.choice} key={key}><input type="radio" name="incident-kind" checked={kind === key} onChange={() => changeKind(key)} />
              <span><Icon size={17} aria-hidden="true" />{t(choices[key].title)}</span></label>;
          })}</div>
        </fieldset>
        <label className={entry.field} htmlFor="incident-start">{t(option.label)}</label>
        <p id="intake-help" className={entry.help}>{t(option.help)}</p>
        <input id="incident-start" key={"input-" + kind} ref={inputRef} className={entry.entry} required maxLength={1024} value={values[kind]}
          onChange={e => {
            const value = e.target.value;
            const link = explorerInput(value.trim(), networks);
            if (kind !== "transaction" && link?.kind === "tx") {
              changeKind("transaction");
              setValues(previous => ({ ...previous, transaction: value }));
              requestAnimationFrame(() => inputRef.current?.focus());
            } else {
              if (pickerWallet || showingReport) clearCheck();
              setValues(previous => ({ ...previous, [kind]: value }));
              setError("");
            }
          }} disabled={busy}
          autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={recognized ? "intake-help intake-recognition" : "intake-help"} placeholder={t(option.placeholder)} />
        <div id="intake-recognition" className={entry.recognition} role="status">
          {recognized && (suggestedKind ? t(recognized.message, {chain: recognized.chain ?? ""}) + " " + t("Switch below to use it.") : t(recognized.message, {chain: recognized.chain ?? ""}))}
        </div>
        {isEvmId && networkField}
        {kind === "transaction" && !isTronId && <details className={entry.disclosure}><summary>{t("Focus on one wallet (optional)")}</summary>
          <label className={entry.field} htmlFor="incident-filter">{t("Public wallet address")}</label>
          <input className={entry.entry} id="incident-filter" value={walletFilter} onChange={e => setWalletFilter(e.target.value)} disabled={busy} maxLength={48} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        </details>}
        {(kind === "post" || (kind === "wallet" && evmWallet.test(input))) && <details className={entry.disclosure} key={kind + (needExtra || result?.needsNetwork ? "-prompt" : "")} open={Boolean(result?.needsNetwork || (kind === "post" && needExtra) || (kind === "wallet" && initialWallet?.network)) || undefined}>
          <summary>{kind === "post" ? t("Add details from a screenshot or choose a network") : t("Narrow the search by network (optional)")}</summary>
          {kind === "post" && <><label className={entry.field} htmlFor="incident-extra">{t("Another public address, transaction ID or explorer link")}</label>
            <input className={entry.entry} id="incident-extra" value={extra} onChange={e => setExtra(e.target.value)} disabled={busy} maxLength={1024} autoComplete="off" autoCapitalize="none" spellCheck={false} /></>}
          {networkField}
        </details>}
        <div className={entry.controls}>
          <button type="submit" className={entry.check} disabled={!ready || busy}>
            {busy ? <><LoaderCircle className={s.spin} size={16} aria-hidden="true" />{t("Checking…")}</> : <>{suggestedKind ? t("Use " + choices[suggestedKind].title) : t(option.action)}<ArrowRight size={16} aria-hidden="true" /></>}</button>
          {busy ? <button className={entry.cancel} type="button" onClick={clearCheck}>{t("Cancel check")}</button> : <button className={entry.sample} type="button" onClick={() => viewExample("flow")}>{t("Walk through an example")}</button>}
        </div>
        {busy && <p className={entry.status} role="status">{t(progress, batchRange)}</p>}{error && <p role="alert" className={entry.error}>{t(error)}</p>}
      </form>
      <div className={entry.examples}><details><summary>{t("More example reports")}</summary>
        <button type="button" disabled={busy} onClick={() => viewExample("patt")}>{t("Patt’s wallet transfers")}</button>
        <button type="button" disabled={busy} onClick={() => viewExample("mamahramonu")}>{t("MamahRamonu’s wallet transfers")}</button>
      </details></div>
    </div>
    {controlWallets.length > 0 && <AttachedContractNotice addresses={controlWallets} />}
    {pickerWallet && result && !showingReport && <section className={s.report} aria-labelledby="wallet-transactions-title">
      <h2 ref={listHeading} id="wallet-transactions-title" tabIndex={-1} className={entry.foundTitle}>{t("Which transaction do you want to see?")}</h2>
      <p className={entry.help}>{t("Public wallet address")} · <code>{short(pickerWallet)}</code></p>
      {result.leads.length ? <ul className={entry.list}>
        {result.leads.map(lead => <li key={lead.network + lead.signature}>
          <div><strong>{networks.find(n => n.key === lead.network)?.label ?? "Solana"} · <code>{short(lead.signature)}</code></strong>
            {lead.time != null && <small><time dateTime={new Date(lead.time * 1000).toISOString()}>{new Date(lead.time * 1000).toLocaleString(lang, { timeZone: "UTC" })} UTC</time></small>}
          </div>
          <div className={entry.receiptActions}>
            <button type="button" id={`choose-${lead.network}-${lead.signature}`} className={entry.view} aria-disabled={busy}
              onClick={e => void chooseTransaction(lead, e.currentTarget.id)}
              aria-label={t("See fund flow for {id}", {id: short(lead.signature)})}>{t("See fund flow")}</button>
            <a href={explorers.get(lead.network) + "/tx/" + encodeURIComponent(lead.signature)} target="_blank" rel="noreferrer" aria-label={t("Open transaction {id} in explorer", {id: short(lead.signature)})}>{t("Explorer ↗")}</a>
          </div>
        </li>)}
      </ul> : <p>{result.notes.some(note => note.startsWith("Wallet history could not be checked."))
        ? t("Wallet history is unavailable. Try again or enter a transaction ID.")
        : t("No transactions found in the available history. Change your input to try a transaction ID.")}</p>}
      {pendingLead && <p className={entry.status} role="status">{t("Reading this transaction…")} {short(pendingLead.signature)}</p>}
      {error && <p role="alert" className={entry.error}>{t(error)}</p>}
      {result.notes.length > 0 && <details className={s.optional}><summary>{t("What the search covered")}</summary><ul>{result.notes.map(note => <li key={note}><WalletLabel value={note} source /></li>)}</ul></details>}
    </section>}
    {result && !pickerWallet && <section className={s.report} aria-label={t("Search results")}>
      <h2 className={entry.foundTitle}>{kind === "wallet" ? t("Recent wallet activity") : t("What we found in the post")}</h2>
      {result.post && <a className={s.detox} href={result.post} target="_blank" rel="noreferrer">{t("Open source post ↗")}</a>}
      {" "}{result.savedCase && <a className={s.detox} href={result.savedCase}>{t("Open saved investigation")}</a>}
      <dl className={s.summary}><div><dt>{t("Wallet addresses found")}</dt><dd>{result.addresses.length}</dd></div>
        <div><dt>{t("Transactions confirmed on-chain")}</dt><dd>{verified} / {result.leads.length}</dd></div><div><dt>{t("Transfers found")}</dt><dd>{matched}</dd></div></dl>
      {checked.length > 0 && <><h3>{t("Which transaction do you want to see?")}</h3>
        <ul className={entry.list}>{checked.map(({ lead, report, issue }) => <li key={lead.network + lead.signature}>
          <div><strong>{report?.networkLabel ?? lead.network} · {short(lead.signature)}</strong>
            <small>{report ? (report.status === "success" ? t("Completed") : report.status === "failed" ? t("Failed") : report.status === "pending" ? t("Pending") : t("Details unavailable")) : issue ? t(issue) : null}
              {report?.time ? " · " + new Date(report.time * 1000).toLocaleString(lang, { timeZone: "UTC" }) + " UTC" : ""}</small>
            {report?.attachedContract && <small className={entry.flag}>{t("Asked to attach a contract we don’t recognize")}</small>}</div>
          <div className={entry.receiptActions}>
            {report && <button type="button" className={entry.view} onClick={() => onInspect(report)}>{t("View details")}</button>}
            <a href={explorers.get(lead.network) + "/tx/" + encodeURIComponent(lead.signature)} target="_blank" rel="noreferrer" aria-label={t(t("Open transaction {id} in explorer"), {id: short(lead.signature)})}>{t("Explorer ↗")}</a>
          </div>
        </li>)}</ul></>}
      {!busy && !result.leads.length && <p>{kind === "wallet" ? t("No transactions turned up in the recent activity we could check. If you have a transaction ID, choose Transaction ID above to look it up directly.") : result.needsNetwork ? t("Choose the network in the post details above, then check the post again.") : t("Add a public address or transaction ID from the post, then try again.")}</p>}
      {!busy && shareable.length > 0 && <ShareIncidentReport receipts={withAddedReceipts(shareable, added)} />}
      {result.addresses.length > 0 && <details className={s.optional}><summary>{t("Wallet addresses checked")}</summary><ul className={s.items}>{result.addresses.map(a => <li className={s.reference} key={a}><code>{a}</code></li>)}</ul></details>}
      {result.notes.length > 0 && <details className={s.optional}><summary>{t("What the search covered")}</summary><ul>{result.notes.map(n => <li key={n}>{n}</li>)}</ul></details>}
      {result.leads.some(l => l.origin === "history") && <p className={s.note}>{t("The chart shows transfers involving the wallet you searched. For several wallets on the same network, both ends of a transfer must match. A transfer alone can’t tell us whether someone stole the funds.")}</p>}
      {active && <>
        {groups.size > 1 && <div className={s.networkField}><label htmlFor="flow-network">{t("Flow chart network")}</label><select id="flow-network" value={active.report.network} onChange={e => setSelected(e.target.value)}>
          {[...groups].map(([key, g]) => <option key={key} value={key}>{g.report.networkLabel}</option>)}
        </select></div>}
        <FundFlow key={active.report.network + "/" + active.report.signature}
          report={active.report} transfers={[]} additionalEvents={[...active.events,
            ...added.filter(item => item.network === active.report.network).flatMap(item => getEvents(item, item.transfers))]}
          onAddReceipts={receipts => setAdded(current => mergeAddedReceipts(current, receipts))} />
      </>}
      {!busy && matched > 0 && <WalletTimeline windows={walletWindows(matchedReceipts)} />}
      {!busy && checked.length > 0 && !matched && <p>{t("We couldn’t confirm a matching transfer in these transactions.")}</p>}
    </section>}
  </section></>;
}
