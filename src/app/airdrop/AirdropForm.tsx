"use client";

import { useToolText } from "@/components/ToolText";

import { useRef, useState, type FormEvent } from "react";
import ReportAgent from "@/components/ReportAgent";
import { reviewClaim } from "@/lib/report-agent-evidence";
import { ArrowRight, ChevronDown, FileCode2, Link2, LoaderCircle } from "lucide-react";
import type { AirdropResult } from "@/lib/airdrop-check";
import type { ClaimEffect } from "@/lib/airdrop-effects";
import s from "./airdrop.module.css";

const titles = {
  "link-only": "Domain check only", unverified: "Transaction effects unverified",
  partial: "Partial simulation", simulated: "Simulation complete",
};
const domainLabels = {
  VERIFIED: "Recognized domain", SUSPICIOUS: "Suspicious domain", TYPOSQUAT_CRITICAL: "Phishing indicators",
  UNVERIFIED: "Unrecognized domain", DEV_LOCAL: "Local domain",
};

function Effect({ item }: { item: ClaimEffect }) {
  const t = useToolText();
  const token = item.asset && item.asset !== "SOL";
  let text: string;
  switch (item.kind) {
    case "delegate": text = "Permission to move " + (item.amount ? "up to " + item.amount + " token" : "tokens"); break;
    case "owner": text = "Account authority changed"; break;
    case "account-funding": text = item.amount + " SOL held in a new token account"; break;
    case "balance": text = (item.amount?.startsWith("-") ? "" : "+") + item.amount + (token ? " token" : " SOL") + " balance change"; break;
  }
  return <li><strong>{t(text)}</strong>{token && <small>{t("Mint")} · {item.asset}</small>}
    <small>{t("Account")} · {item.account}</small>{item.target && <small>{t("New authority")} · {item.target}</small>}</li>;
}

function Result({ result }: { result: AirdropResult }) {
  const t = useToolText();
  const { effects, domain } = result;
  const caution = result.warnings.length > 0 || domain?.status === "TYPOSQUAT_CRITICAL" || domain?.status === "SUSPICIOUS";
  return <section className={s.result} aria-label={t("Check results")}>
    <span className={s.kicker}>{t("Check results")}{result.network ? " · " + result.network : ""}</span>
    <h2>{t(titles[result.status])}</h2>
    {domain && <p className={caution ? s.caution : s.detail}><strong>{domain.hostname}</strong> · {t(domainLabels[domain.status])}{domain.closestVerifiedBrand ? " · " + domain.closestVerifiedBrand : ""}</p>}
    <p>{t(result.note)}</p>
    {result.wallet && <div className={s.address}>
      <strong>{t(result.perspective === "example" ? "Example address · your wallet may see different effects" : result.perspective === "fee-payer" ? "Showing effects for the fee payer" : "Address inspected")}</strong>
      <code>{result.wallet}</code>
    </div>}
    {result.warnings.length > 0 && <div className={s.warning}><h3>{t("Review before claiming")}</h3><ul>{result.warnings.map(w => <li key={w}>{t(w)}</li>)}</ul></div>}
    {result.evm && <>
      <h3>{t("Events for this address")}</h3>
      {result.evm.events.length ? <ul className={s.effects}>{result.evm.events.map((event, i) => <li key={i}>{t(event)}</li>)}</ul>
        : <p>{t("No supported transfer or approval events for this address were reported.")}</p>}
      {result.evm.gasUsed && <p className={s.fee}><strong>{t("Gas used in simulation")}</strong> · {result.evm.gasUsed} {t("units")}</p>}
    </>}
    {effects && <>
      <h3>{t("Effects on this address")}</h3>
      {effects.effects.length ? <ul className={s.effects}>{effects.effects.map((item, i) => <Effect key={i} item={item} />)}</ul> : <p>{t("No balance or permission changes were observed in the inspected accounts.")}</p>}
      <p className={s.fee}><strong>{t("Network fee")}</strong> {effects.feeLamports === null ? t("Unavailable from this RPC.") :
        effects.feeLamports + " lamports" + " · " + t(effects.feePaidByWallet ? "included in this address’s SOL balance change." : "paid by another address.")}</p>
    </>}
  </section>;
}

export default function AirdropForm({ networks }: { networks: { key: string; label: string }[] }) {
  const t = useToolText();
  const unsigned = useRef<HTMLTextAreaElement>(null);
  const [kind, setKind] = useState<"link" | "transaction">("link");
  const [link, setLink] = useState(""), [tx, setTx] = useState(""), [wallet, setWallet] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [result, setResult] = useState<AirdropResult | null>(null);
  function clear() { setError(""); setResult(null); }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const input = String(fields.get("input") ?? "").trim();
    const publicAddress = String(fields.get("wallet") ?? "").trim();
    clear(); setBusy(true);
    try {
      const response = await fetch("/api/airdrop", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ kind, input, wallet: publicAddress, network: fields.get("network") }),
        signal: AbortSignal.timeout(42000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.status) throw new Error(response.status === 429 ? "Too many checks. Please wait a moment and try again."
        : [401, 403].includes(response.status) ? "Your session expired. Reload this page and try again."
        : data?.error || "The checker is unavailable. Please try again.");
      setResult(data);
    } catch (err) { setError(err instanceof TypeError || (err instanceof DOMException && err.name === "TimeoutError") ? "The request timed out or the connection was interrupted. Please try again." : err instanceof Error ? err.message : "The check failed."); }
    finally { setBusy(false); }
  }
  return <>
    <form onSubmit={submit} className={s.form}>
      <fieldset disabled={busy}>
        <legend className={s.sr}>{t("Input type")}</legend>
        <div className={s.modes}>{(["link", "transaction"] as const).map(mode =>
          <button type="button" key={mode} aria-pressed={kind === mode} onClick={() => { setKind(mode); clear(); }}>
            {mode === "link" ? <Link2 size={16} /> : <FileCode2 size={16} />}{mode === "link" ? t("Claim link") : t("Transaction data")}
          </button>)}</div>
        <div className={s.inputRow}>
        {kind === "link" ? <label>{t("Paste your claim link")}
          <input name="input" required value={link} onChange={e => { setLink(e.target.value); clear(); }} inputMode="url" autoCorrect="off" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={2048} placeholder="https://example.org/claim" />
        </label> : <label>{t("Paste the unsigned transaction")}
          <textarea ref={unsigned} name="input" required rows={4} value={tx} onChange={e => { setTx(e.target.value); clear(); }} autoCorrect="off" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={24576} placeholder={t("Solana Base64 or EVM transaction JSON")} />
        </label>}
        <label className={s.network}>{t("Network")}
          <select name="network" defaultValue="auto" onChange={clear}>
            <option value="auto">{t("Auto-detect")}</option><option value="solana">Solana</option>
            {networks.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}
          </select>
        </label>
        </div>
        <details className={s.advanced}><summary>{t("Add a wallet address (optional)")} <ChevronDown size={15} /></summary>
          <label>{t("Public wallet address")} <input name="wallet" value={wallet} onChange={e => { setWallet(e.target.value); clear(); }} autoCorrect="off" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={44} /></label>
          <p>{kind === "link" ? t("For a Solana Action, we share this public address with the action provider. Leave it blank to use an example address.") : t("Leave blank to use the transaction sender or Solana fee payer.")}</p>
        </details>
        <button className={s.submit} type="submit">{busy ? <><LoaderCircle size={17} className={s.spin} /> {t("Checking…")}</> : <>{kind === "link" ? t("Check link") : t("Preview transaction")} <ArrowRight size={17} /></>}</button>
      </fieldset>
    </form>
    <div aria-live="polite">{error && <p className={s.warning} role="alert">{t(error)}</p>}{result && <Result result={result} />}</div>
    {result && <ReportAgent agent="claim" brief={reviewClaim(result)} onPreview={result.status === "link-only" ? () => {
      setKind("transaction"); clear(); requestAnimationFrame(() => unsigned.current?.focus());
    } : undefined} />}
  </>;
}

