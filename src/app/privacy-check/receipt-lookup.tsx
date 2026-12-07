"use client";

import { useToolText } from "@/components/ToolText";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { mainnetSignature } from "@/lib/rings-receipt-input";
import type { RingReceipt } from "@/lib/rings-receipt";
import styles from "./privacy-check.module.css";

const examples = [
  { name: "Confidential transfer", signature: "nkjAyc6t4A2FEvVw72W2U85J4gUCifbNjC4HPogxKmrstiDXyNGi7qMmcwR7Nk6abCTiQKuHU6uTULs9DFS14nZ" },
  { name: "Public withdrawal", signature: "22VXPwAnZuwv1b4QK4c8DFT68UjxkShXoqjCQVXR2RyJYh83MxB62DMw5wnJX6VZPtd4uUvrQhkLmAQiDebZgGwU" },
];

export default function ReceiptLookup({ onResult }: { onResult: (value: RingReceipt | null) => void }) {
  const t = useToolText();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function reset(value: string) {
    active.current?.abort();
    active.current = null;
    setInput(value);
    setBusy(false);
    setError("");
    onResult(null);
  }

  async function lookup(value: string) {
    reset(value);
    const signature = mainnetSignature(value);
    if (!signature) {
      setError("Paste a mainnet transaction signature or a transaction link from Solana Explorer, Solscan or Orb.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const response = await fetch("/api/privacy-check/receipt", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signature }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Could not load this receipt.");
      if (body.signature !== signature || !body.preview) throw new Error("The receipt could not be verified.");
      if (!controller.signal.aborted) onResult(body);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.name === "Error" ? cause.message : "Could not reach mainnet history. Please try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void lookup(input);
  }

  return <>
    <h2 id="input-title">{t("Look up a finalized transaction")}</h2>
    <p className={styles.muted}>{t("SolShield sends the public signature to its Solana mainnet RPC to retrieve the receipt.")}</p>
    <fieldset className={styles.examples}>
      <legend>{t("Try a mainnet receipt")}</legend>
      {examples.map(item => <button key={item.signature} type="button" onClick={() => void lookup(item.signature)}
        aria-pressed={input === item.signature}>{t(item.name)}</button>)}
    </fieldset>
    <form onSubmit={submit}>
      <label htmlFor="receipt-input">{t("Transaction signature or explorer link")}</label>
      <input id="receipt-input" className={styles.signatureInput} value={input} maxLength={512}
        placeholder={t("Paste a signature or transaction link")} autoCorrect="off" autoCapitalize="none" spellCheck={false}
        onChange={event => reset(event.target.value)} aria-invalid={!!error} aria-describedby={error ? "receipt-error" : undefined} />
      {error && <p id="receipt-error" role="alert" className={styles.error}>{t(error)}</p>}
      <button type="submit" disabled={busy || !input.trim()} className={styles.action}>
        <Search size={17} /> {busy ? t("Reading mainnet…") : t("Look up receipt")}
      </button>
    </form>
  </>;
}
