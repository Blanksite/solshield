"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";


import TransferAmount from "./TransferAmount";
import { WalletLabel } from "@/components/tools/WalletLabel";
import { usePanelText } from "./panel-language";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Download, LoaderCircle, Search } from "lucide-react";
import type { UniversalTxAutopsyReport } from "@/lib/tx-autopsy";
import type { Eip7702ChainStatus, Eip7702MultiChainReport } from "@/lib/eip7702-inspector";
import s from "./permission-check.module.css";

type Mode = "tx" | "eip7702";

const networkOptions = [
  ["", "Find the network for me"], ["bsc", "BNB Chain"], ["ethereum", "Ethereum"],
  ["base", "Base"], ["arbitrum", "Arbitrum"], ["robinhood", "Robinhood L2"],
  ["optimism", "Optimism"], ["polygon", "Polygon"], ["solana", "Solana"], ["tron", "TRON"],
];

function downloadTextFile(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function transactionFinding(report: UniversalTxAutopsyReport) {
  if (report.status === "failed") return "The transaction failed.";
  if (report.status === "pending") return "The transaction is still pending.";
  if (report.status !== "success") return "The transaction result is unavailable.";
  if (report.chainFamily === "solana" && report.incident.approvals.some(item => item.action === "change-owner")) {
    return "Control of a Solana token account changed hands.";
  }
  if (report.eip7702Tx?.rootCauseCode === "EIP7702_SET_CODE_ONLY") {
    return "This transaction recorded a change to the wallet’s permissions.";
  }
  switch (report.rootCause) {
    case "EIP7702_UNKNOWN_DELEGATE_DRAIN": return "This transaction involved a contract SolShield does not recognize.";
    case "EIP7702_ROOT_KEY_AUTO_SWEEP_OR_COMPROMISE": return "The transaction used the wallet’s main signing key.";
    case "EIP7702_SESSION_KEY_EXECUTION": return "An extra key authorized for this wallet was used.";
    case "OLD_APPROVAL_TRANSFER_FROM":
    case "SPL_DELEGATE_TRANSFER":
    case "TRON_TRC20_APPROVAL_DRAIN": return "Tokens moved using permission the wallet had granted.";
    case "TRON_MULTISIG_PERMISSION_HIJACK": return "Check which addresses can approve activity on this TRON wallet.";
    case "DIRECT_OWNER_TRANSFER": return "The sending wallet signed this transaction directly.";
    case "CONTRACT_INTERACTION": return "The wallet interacted with a smart contract.";
    default: return "There is not enough information to explain this transaction.";
  }
}

export function TransactionFinding({ report }: { report: UniversalTxAutopsyReport }) {
  const locale = useOptionalSiteLanguage()?.lang ?? "en";

  const panelText = usePanelText();
  const trace = report.relayTrace;
  const destination = trace?.destinationLive;
  const scan = report.eip7702WalletScan;
  const tron = report.tronPermissionAudit;
  return (
    <section className={s.result} aria-label={panelText("Transaction check result")}>
      <p className={s.meta}>{report.networkLabel}</p>
      <h3>{panelText(transactionFinding(report))}</h3>
      {report.status === "success" && <p>{panelText("This shows how the transaction was carried out. Only you can confirm whether you meant to approve it.")}</p>}
      <a className={s.inlineLink} href={report.explorerTxUrl} target="_blank" rel="noreferrer">{panelText("Open the transaction receipt")} <ArrowUpRight size={14} aria-hidden="true" /></a>
      {trace?.detected && (
        <section className={s.finding}>
          <h4>{panelText("Did the money move to another network?")}</h4>
          <p>{panelText("This transaction used Relay, a service that moves funds between networks.")}</p>
          <dl className={s.facts}>
            <dt>{panelText("Transfer status")}</dt><dd>{trace.status === "unknown" ? panelText("Could not confirm") : trace.status}</dd>
            <dt>{panelText("Destination network")}</dt><dd>{destination?.chainName ?? trace.destinationChainName ?? panelText("Could not confirm")}</dd>
            {destination?.recipient && <><dt>{panelText("Receiving address")}</dt><dd><code>{destination.recipient}</code></dd></>}
            {destination?.amountReceivedUi != null && <><dt>{panelText("Amount received")}</dt><dd>{destination.amountReceivedUi} {destination.tokenSymbol}</dd></>}
            {destination?.liveRecipientBalanceUi != null && <><dt>{panelText("Balance when checked")}</dt><dd>{destination.liveRecipientBalanceUi} {destination.tokenSymbol}</dd></>}
          </dl>
          <div className={s.actions}>
            <a href={trace.relayExplorerUrl} target="_blank" rel="noreferrer">{panelText("View Relay’s record ↗")}</a>
            {destination?.explorerTxUrl && <a href={destination.explorerTxUrl} target="_blank" rel="noreferrer">{panelText("View receiving transaction ↗")}</a>}
            {destination?.explorerRecipientUrl && <a href={destination.explorerRecipientUrl} target="_blank" rel="noreferrer">{panelText("View receiving address ↗")}</a>}
          </div>
        </section>
      )}
      {scan && scan.delegatedCount > 0 && (
        <section className={s.finding}>
          <h4>{panelText("Contracts that can act for this wallet today")}</h4>
          <ul>{scan.statuses.filter(st => st.reachable && st.parsed.isDelegated).map(st => (
            <li key={st.chainKey}><strong>{st.chainName}</strong> · {st.parsed.knownDelegate?.name ?? panelText("Unrecognized contract")}<br /><code>{st.parsed.delegateAddress}</code></li>
          ))}</ul>
        </section>
      )}
      {tron && (
        <section className={s.finding}>
          <h4>{panelText("Who can approve activity on this TRON wallet?")}</h4>
          <p>{!tron.checked ? panelText("Current signing permissions could not be checked.") : tron.isHijacked
            ? panelText("The wallet has extra signers or requires another key to approve activity. Check whether you set this up.")
            : panelText("The account shows standard single-owner permissions.")}</p>
          {tron.checked && tron.foreignSigners.length > 0 && <ul aria-label={panelText("Other signing addresses")}>{tron.foreignSigners.map(address => <li key={address}><code>{address}</code></li>)}</ul>}
        </section>
      )}
      {report.keyTransfers.length > 0 && (
        <section className={s.finding}>
          <h4>{panelText("Where the money went")}</h4>
          <ul className={s.moves}>{report.keyTransfers.slice(0, 8).map((t, i) => (
            <li key={i}>{report.chainFamily === "evm" && report.incident.transfers[i]
              ? <TransferAmount transfer={report.incident.transfers[i]} report={report.incident} /> : <strong>{t.amount}</strong>}<dl className={s.facts}><dt>{panelText("From")}</dt><dd><code>{t.from}</code></dd><dt>{panelText("To")}</dt><dd><code>{t.to}</code></dd></dl></li>
          ))}</ul>
          {report.keyTransfers.length > 8 && <p><WalletLabel value={"Showing the first 8 of"} />{" "}{report.keyTransfers.length}{" "}<WalletLabel value={"transfers. Download the full data below for all transfers."} /></p>}
        </section>
      )}
      <details className={s.details}>
        <summary>{panelText("Technical details and suggested next steps")}</summary>
        <p><strong><WalletLabel value={report.rootCauseHeadline} /></strong></p>
        <p><WalletLabel value={report.rootCauseExplanation} source /></p>
        <dl className={s.facts}>
          <dt>{report.chainFamily === "solana" ? <WalletLabel value={"Slot"} /> : panelText("Block")}</dt><dd>{report.blockOrSlot?.toLocaleString(locale) ?? panelText("Unavailable")}</dd>
          <dt>{panelText("Earlier token permission used")}</dt><dd>{report.isOldApproval ? panelText("Detected") : panelText("Not established by this check")}</dd>
        </dl>
        {trace?.detected && <p><WalletLabel value={trace.summary} source /></p>}
        {tron?.checked && <p><WalletLabel value={tron.summary} source /></p>}
        {report.emergencyActions.length > 0 && <ul>{report.emergencyActions.map(action => <li key={action}><WalletLabel value={action} source /></li>)}</ul>}
      </details>
      <div className={s.actions}>
        <button type="button" onClick={() => downloadTextFile("solshield-dossier-" + report.txHash.slice(0, 12) + ".md", report.forensicDossierMarkdown, "text/markdown;charset=utf-8")}><Download size={15} aria-hidden="true" /> {panelText("Download report")}</button>
        <button type="button" onClick={() => downloadTextFile("solshield-autopsy-" + report.txHash.slice(0, 12) + ".json", JSON.stringify(report, null, 2), "application/json")}>{panelText("Download full data (JSON)")}</button>
      </div>
    </section>
  );
}

function permissionLabel(status: Eip7702ChainStatus) {
  if (!status.reachable) return "Could not check";
  if (status.parsed.isDelegated) return status.parsed.knownDelegate?.name ?? "Unrecognized contract";
  if (status.parsed.isContractAccount) return "Contract account · no delegation found";
  return "No delegation found";
}

function PermissionFinding({ report }: { report: Eip7702MultiChainReport }) {
  const panelText = usePanelText();
  const count = report.delegatedCount;
  return (
    <section className={s.result} aria-label={panelText("Wallet permission check result")}>
      <p className={s.meta}><WalletLabel value={"Checked"} />{" "}{report.chainsReachable}{" "}<WalletLabel value={"of"} />{" "}{report.chainsChecked}{" "}<WalletLabel value={"networks"} /></p>
      <h3>{report.chainsReachable === 0 ? panelText("We couldn’t check the wallet on any network.")
        : count === 0 ? panelText("No active wallet delegation found on the networks we could check.")
        : panelText("A contract can act for this wallet on " + count + (count === 1 ? " network." : " networks."))}</h3>
      <p>{report.chainsReachable === 0
        ? panelText("Try again when the networks are available.")
        : panelText("This checks one kind of wallet permission (EIP-7702). Token spending approvals and earlier permissions are outside this check.")}</p>
      {report.unknownDelegateCount > 0 && <p><WalletLabel value={"SolShield could not identify the contract on"} />{" "}{report.unknownDelegateCount}{" "}<WalletLabel value={"of those networks. Check whether you recognize the address."} /></p>}
      <ul className={s.networks}>{report.statuses.map(st => (
        <li key={st.chainKey}><strong>{st.chainName}</strong><span>{panelText(permissionLabel(st))}</span>
          {st.reachable && st.parsed.delegateAddress && <code>{st.parsed.delegateAddress}</code>}
        </li>
      ))}</ul>
      {report.chainsReachable > 0 && <details className={s.details}><summary>{panelText("Technical details and permission guidance")}</summary>
        <p>{panelText("Transaction counts (nonce) reported for this address")}</p>
        <ul>{report.statuses.filter(st => st.reachable).map(st => <li key={st.chainKey}>{st.chainName} · {st.nonce ?? panelText("Unavailable")}</li>)}</ul>
        {report.delegatedCount > 0 && <ul>{report.revokeGuidance.map(line => <li key={line}><WalletLabel value={line} source /></li>)}</ul>}
      </details>}
    </section>
  );
}

function requestError(status: number, mode: Mode, fallback?: string) {
  if (status === 400) return mode === "tx"
    ? "Copy the full transaction ID from your wallet’s activity. Choose the network if you know it."
    : "Enter a public Ethereum-compatible wallet address. It starts with 0x and has 42 characters in total.";
  if (status === 404) return "We couldn’t find that transaction. Check the ID and network. Recent transactions may take a little longer to appear.";
  if (status === 429) return "Too many checks were requested. Wait a moment and try again.";
  if (status >= 500) return "The network could not complete this check. Try again in a moment.";
  return fallback || "This check could not be completed. Please try again.";
}

export default function Eip7702RelayAutopsyPanel({
  initialTx = "", initialNetwork = "",
}: { initialTx?: string; initialNetwork?: string }) {
  const panelText = usePanelText();
  const [mode, setMode] = useState<Mode>("tx");
  const [tx, setTx] = useState(initialTx);
  const [wallet, setWallet] = useState("");
  const [network, setNetwork] = useState(initialNetwork);
  const [requestId, setRequestId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autopsy, setAutopsy] = useState<UniversalTxAutopsyReport | null>(null);
  const [permissionReport, setPermissionReport] = useState<Eip7702MultiChainReport | null>(null);
  const pending = useRef<AbortController | null>(null);

  async function runQuery(raw: string, chain: string, relayId: string, active: Mode) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const value = raw.trim();
    setError(null);
    setAutopsy(null);
    setPermissionReport(null);
    if (!value) {
      setLoading(false);
      setError(active === "tx" ? "Enter the transaction ID from your wallet’s activity." : "Enter the public address of the wallet you want to check.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(active === "tx" ? "/api/tx-autopsy" : "/api/eip7702", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify(active === "tx"
          ? { tx: value, chain: chain || undefined, requestId: relayId.trim() || undefined }
          : { address: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(requestError(res.status, active, data.error));
      if (controller.signal.aborted) return;
      if (active === "tx") setAutopsy(data);
      else setPermissionReport(data);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof TypeError ? "We couldn’t reach the service. Check your connection and try again." : err instanceof Error ? err.message : "Please try the check again.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    if (initialTx.trim()) {
      setMode("tx");
      setTx(initialTx);
      setNetwork(initialNetwork);
      void runQuery(initialTx, initialNetwork, "", "tx");
    }
    return () => pending.current?.abort();
  }, [initialTx, initialNetwork]);

  function selectMode(next: Mode) {
    if (mode === next) return;
    pending.current?.abort();
    setMode(next);
    setLoading(false);
    setError(null);
    setAutopsy(null);
    setPermissionReport(null);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void runQuery(mode === "tx" ? tx : wallet, network, requestId, mode);
  }

  return (
    <section className={s.panel} aria-label={panelText("Extra wallet checks")}>
      <div className={s.tabs} role="group" aria-label={panelText("Choose a check")}>
        <button type="button" aria-pressed={mode === "tx"} onClick={() => selectMode("tx")}>{panelText("Check a transaction")}</button>
        <button type="button" aria-pressed={mode === "eip7702"} onClick={() => selectMode("eip7702")}>{panelText("Check wallet permissions")}</button>
      </div>
      <form onSubmit={onSubmit} className={s.form}>
        <label htmlFor="extra-check-input">{mode === "tx" ? panelText("Transaction ID") : panelText("Public wallet address")}</label>
        <p id="extra-check-help" className={s.hint}>{mode === "tx"
          ? panelText("See how a transfer was approved and whether it went through Relay to another network. Supports Solana, TRON and Ethereum-compatible networks.")
          : panelText("See whether a contract currently has permission to act for this wallet on supported Ethereum-compatible networks.")}</p>
        <input id="extra-check-input" aria-describedby="extra-check-help" autoComplete="off" spellCheck={false}
          type="text" value={mode === "tx" ? tx : wallet} onChange={event => mode === "tx" ? setTx(event.target.value) : setWallet(event.target.value)}
          placeholder={mode === "tx" ? panelText("Paste the transaction ID from your wallet") : panelText("Wallet address starting with 0x")} />
        {mode === "tx" && <details className={s.details}><summary>{panelText("Network and bridge settings (optional)")}</summary>
          <div className={s.fields}><label>{panelText("Network")}<select value={network} onChange={event => setNetwork(event.target.value)}>
            {networkOptions.map(([key, label]) => <option value={key} key={key}>{panelText(label)}</option>)}
          </select></label>
          <label>{panelText("Relay request ID")}<input type="text" autoComplete="off" spellCheck={false} value={requestId} onChange={event => setRequestId(event.target.value)} placeholder={panelText("From your Relay receipt")} /></label></div>
        </details>}
        <button type="submit" disabled={loading} className={s.submit}>
          {loading ? <LoaderCircle size={16} aria-hidden="true" className={s.spin} /> : <Search size={16} aria-hidden="true" />}
          {loading ? panelText("Checking…") : mode === "tx" ? panelText("Check transaction") : panelText("Check permissions")}
        </button>
      </form>
      {error && <p role="alert" className={s.error}>{panelText(error)}</p>}
      <div aria-live="polite" aria-atomic="true" className={s.screenReader}>{loading ? panelText("Checking. This may take a moment.") : autopsy || permissionReport ? panelText("Your results are ready below.") : ""}</div>
      {autopsy && <TransactionFinding report={autopsy} />}
      {permissionReport && <PermissionFinding report={permissionReport} />}
    </section>
  );
}
