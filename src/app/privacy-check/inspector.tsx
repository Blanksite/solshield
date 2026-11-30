"use client";

import { useRef, useState } from "react";
import { Eye, LockKeyhole, ScanLine, CircleHelp } from "lucide-react";
import { inspectRingTransaction, type PrivacyPreview } from "@/lib/rings-inspector";
import { localExplanation, operationLabels, questions, ringVisibility, type PrivacyQuestion } from "@/lib/rings-visibility";
import examples from "./examples.json";
import ReceiptLookup from "./receipt-lookup";
import type { RingReceipt } from "@/lib/rings-receipt";
import styles from "./privacy-check.module.css";

const fieldNames = { sender: "Sender wallet", recipient: "Recipient wallet", asset: "Payment asset", amount: "Payment amount" };
const statuses = {
  Public: { icon: Eye, style: styles.public },
  Encrypted: { icon: LockKeyhole, style: styles.encrypted },
  Unverified: { icon: CircleHelp, style: styles.unverified },
};
type Explanation = { source: "local" | "venice"; text: string };

export default function Inspector() {
  const [mode, setMode] = useState<"preview" | "receipt">("preview");
  return <>
    <div className={styles.modes} role="group" aria-label="Inspection mode">
      <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>Before signing</button>
      <button type="button" aria-pressed={mode === "receipt"} onClick={() => setMode("receipt")}>Mainnet receipt</button>
    </div>
    <Inspection key={mode} receiptMode={mode === "receipt"} />
  </>;
}

function Inspection({ receiptMode }: { receiptMode: boolean }) {
  const [receipt, setReceipt] = useState<RingReceipt | null>(null);
  const [input, setInput] = useState("");
  const [preview, setPreview] = useState<PrivacyPreview | null>(null);
  const [error, setError] = useState("");
  const [example, setExample] = useState<(typeof examples)[number] | null>(null);
  const [question, setQuestion] = useState<PrivacyQuestion>("overview");
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);

  function resetAnswer() {
    revision.current++;
    setBusy(false);
    setExplanation(null);
  }

  function inspect(value: string, selected: typeof example = null) {
    resetAnswer();
    setError("");
    setPreview(null);
    setExample(selected);
    try {
      setPreview(inspectRingTransaction(value));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to read this transaction.");
    }
  }

  async function explain() {
    if (!preview) return;
    const { operation } = preview;
    const current = ++revision.current;
    setBusy(true);
    setExplanation(null);
    let answer: Explanation = { source: "local", text: localExplanation(operation, question) };
    try {
      const response = await fetch("/api/privacy-check/explain", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, question }), signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        const data = await response.json();
        if ((data.source === "local" || data.source === "venice") && typeof data.text === "string") answer = data;
      }
    } catch { /* The verified local explanation is available offline. */ }
    if (revision.current === current) {
      setExplanation(answer);
      setBusy(false);
    }
  }

  const visibility = preview && ringVisibility(preview.operation);
  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="input-title">
        {receiptMode ? <ReceiptLookup onResult={value => {
          resetAnswer();
          setReceipt(value);
          setPreview(value?.preview ?? null);
        }} /> : <>
        <h2 id="input-title">Inspect a transaction</h2>
        <p className={styles.muted}>The decoder runs on your device. You can preview an unsigned transaction without connecting a wallet.</p>
        <fieldset className={styles.examples}>
          <legend>Try a devnet example</legend>
          {examples.map(item => <button type="button" key={item.signature} aria-pressed={example?.signature === item.signature}
            onClick={() => { setInput(item.base64); inspect(item.base64, item); }}>
            {item.kind === "transfer" ? "Confidential transfer" : "Public withdrawal"}
          </button>)}
        </fieldset>
        <form onSubmit={e => { e.preventDefault(); inspect(input, example); }}>
          <label htmlFor="ring-payload">Serialized transaction (Base64)</label>
          <textarea id="ring-payload" placeholder="Paste a serialized Solana transaction…" value={input} spellCheck={false} autoCapitalize="none" autoCorrect="off"
            onChange={e => { setInput(e.target.value); setPreview(null); setExample(null); setError(""); resetAnswer(); }} />
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.action} type="submit" disabled={!input.trim()}><ScanLine size={17} /> Check visibility</button>
        </form>
        </>}
      </section>
      <section className={styles.panel} aria-labelledby="result-title">
        <h2 id="result-title">What is visible on-chain?</h2>
        <div aria-live="polite" aria-atomic="true">
          {preview && visibility ? <>
            <h3 className={styles.verdict}>{operationLabels[preview.operation]}</h3>
            <p className={styles.muted}>{preview.detail}</p>
            {receipt && <div className={styles.receiptProof}>
              <p className={styles.finalized}>Finalized on Solana mainnet</p>
              <dl>
                {preview.publicWithdrawalSol && <div><dt>Public withdrawal</dt><dd>{preview.publicWithdrawalSol} SOL</dd></div>}
                <div><dt>Network fee</dt><dd>{receipt.feeSol} SOL</dd></div>
                <div><dt>Slot</dt><dd>{receipt.slot.toLocaleString("en-US")}</dd></div>
              </dl>
              <a className={styles.explorer} href={"https://explorer.solana.com/tx/" + receipt.signature} target="_blank" rel="noreferrer">View mainnet transaction ↗</a>
            </div>}
            <dl className={styles.results}>{(Object.keys(fieldNames) as (keyof typeof fieldNames)[]).map(field => {
              const value = visibility[field];
              const { icon: Icon, style } = statuses[value];
              return <div key={field}><dt>{fieldNames[field]}</dt><dd className={style}><Icon size={15} aria-hidden="true" />{value}</dd></div>;
            })}</dl>
            {example && <a className={styles.explorer} target="_blank" rel="noreferrer" href={"https://explorer.solana.com/tx/" + example.signature + "?cluster=devnet"}>View devnet transaction ↗</a>}
          </> : <p className={styles.empty}>{receiptMode ? "Look up a signature to see its finalized receipt and payment visibility." : "Choose an example or inspect your transaction to see who and what is visible."}</p>}
        </div>
        {preview && preview.operation !== "unverified" && <div className={styles.explain}>
          <label htmlFor="privacy-question">Ask Venice AI</label>
          <select id="privacy-question" value={question} onChange={e => { resetAnswer(); setQuestion(e.target.value as PrivacyQuestion); }}>
            {Object.entries(questions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <p className={styles.small}>The explanation request contains only the operation type and your selected question.</p>
          <button type="button" className={styles.secondary} onClick={explain} disabled={busy}>{busy ? "Getting explanation…" : "Explain visibility"}</button>
          {explanation && <p className={styles.answer} role="status"><strong>{explanation.source === "venice" ? "Venice AI" : "Local explanation"}</strong>{explanation.text}</p>}
        </div>}
        <p className={styles.scope}>Supports direct Default Ring confidential transfers and SOL withdrawals. {receiptMode ? "Finalization confirms execution. The visibility labels describe the supported instruction format." : "This preview reads the instruction format. It cannot verify the proof, predict execution or rule out other ways to link wallets."}</p>
      </section>
    </div>
  );
}
