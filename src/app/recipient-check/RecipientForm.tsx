"use client";

import { useToolText } from "@/components/ToolText";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, Fingerprint, LockKeyhole, TriangleAlert } from "lucide-react";
import { compareRecipientAddresses, type RecipientAddressValidation, type RecipientComparison, type RecipientNetwork } from "@/lib/recipient-check";
import ContactPanel from "./ContactPanel";
import s from "./recipient-check.module.css";

function errorMessage(value: RecipientAddressValidation, network: RecipientNetwork, field: "destination" | "trusted reference") {
  if (value.ok) return "";
  if (value.reason === "empty") return "Enter the " + field + " address.";
  if (value.reason === "checksum") return "The mixed-case EVM checksum is invalid. Copy the address again from its source.";
  return network === "solana" ? "Enter a complete Solana address using base58 characters." : "Enter a complete EVM address with 0x followed by 40 hexadecimal characters.";
}

function Comparison({ result, expected, actual }: { result: Extract<RecipientComparison, { columns: unknown }>; expected: string; actual: string }) {
  const t = useToolText();
  const matched = result.status === "match";
  const section = useRef<HTMLElement>(null);
  useEffect(() => { section.current?.focus(); }, [result]);
  // Restore the input's valid checksum casing for display. The matcher has already
  // normalized EVM addresses and aligned insertions, deletions and substitutions.
  const reference = expected.trim();
  const destination = actual.trim();
  let refPosition = 0;
  let destPosition = 0;
  const rows = result.columns.map(column => {
    const left = column.expected ? reference[refPosition++] : "";
    const right = column.actual ? destination[destPosition++] : "";
    return { changed: column.changed, left, right, refPosition, destPosition };
  });
  const differences = rows.filter(row => row.changed);
  return (
    <section ref={section} tabIndex={-1} className={matched ? s.match : s.mismatch} aria-labelledby="recipient-result-title" id="recipient-result">
      <div className={s.resultHeading}>
        <span className={s.resultIcon}>{matched ? <Check size={20} aria-hidden="true" /> : <TriangleAlert size={20} aria-hidden="true" />}</span>
        <div>
          <h2 id="recipient-result-title">{matched ? t("Addresses match") : t("Addresses differ")}</h2>
          <p>{t(matched ? "The destination matches the reference you supplied. Confirm the recipient and network in your wallet before sending." :
            result.edits + (result.edits === 1 ? " character edit separates" : " character edits separate") + " these addresses. Reconfirm the destination with the recipient before sending.")}</p>
          {matched && reference !== destination && <p>{t("Only letter casing differs between these two EVM addresses.")}</p>}
        </div>
      </div>
      <div className={s.addressPair}>
        {(["right", "left"] as const).map(side => <div key={side}>
          <div className={s.addressLabel}>{side === "right" ? t("Destination") : t("Trusted reference")}</div>
          <code dir="ltr"><span className={s.srOnly}>{side === "right" ? destination : reference}</span>
            <span aria-hidden="true">{rows.map((row, index) => row.changed
              ? <mark key={index} className={s.changed}>{row[side] || "·"}</mark>
              : <span key={index}>{row[side]}</span>)}</span>
          </code>
        </div>)}
      </div>
      {!matched && <details className={s.differences}>
        <summary>{t("Character differences")}</summary>
        <ul>{differences.map((row, index) => <li key={index}>
          {row.right ? t("Destination character {0} is “{1}”", row.destPosition, row.right) : t("Gap in destination")} · {" "}
          {row.left ? t("reference character {0} is “{1}”", row.refPosition, row.left) : t("gap in reference")}.
        </li>)}</ul>
      </details>}
    </section>
  );
}

export default function RecipientForm() {
  const t = useToolText();
  const [network, setNetwork] = useState<RecipientNetwork>("solana");
  const [destination, setDestination] = useState("");
  const [reference, setReference] = useState("");
  const [result, setResult] = useState<RecipientComparison | null>(null);
  const destinationField = useRef<HTMLTextAreaElement>(null);
  const referenceField = useRef<HTMLTextAreaElement>(null);
  const isSolana = network === "solana";
  const destError = result?.status === "invalid" ? errorMessage(result.actual, network, "destination") : "";
  const refError = result?.status === "invalid" ? errorMessage(result.expected, network, "trusted reference") : "";

  function clear() {
    setDestination("");
    setReference("");
    setResult(null);
  }
  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const comparison = compareRecipientAddresses(network, reference, destination);
    setResult(comparison);
    if (comparison.status === "invalid") {
      if (!comparison.actual.ok) destinationField.current?.focus();
      else referenceField.current?.focus();
    }
  }

  return <div className={s.grid}>
    <div className={s.mainPanel}>
      <form className={s.panel} onSubmit={compare} autoComplete="off" noValidate>
        <div className={s.panelHead}><Fingerprint size={23} aria-hidden="true" /><h2>{t("Compare addresses")}</h2></div>
        <fieldset className={s.formats}>
          <legend>{t("Address format")}</legend>
          <div className={s.radioGroup}>
            {(["solana", "evm"] as const).map(option => <label key={option}>
              <input type="radio" name="address-format" value={option} checked={option === network}
                onChange={() => { clear(); setNetwork(option); }} />
              <span>{option === "solana" ? "Solana" : "EVM"}</span>
            </label>)}
          </div>
          {!isSolana && <p className={s.help}>{t("Ethereum, Base and other EVM networks use the same address format. Confirm the intended chain in your wallet.")}</p>}
        </fieldset>
        <div className={s.field}>
          <label htmlFor="recipient-destination">{t("Destination address")}</label>
          <p id="recipient-destination-help" className={s.help}>{t("Paste the address you are about to send funds to.")}</p>
          <textarea id="recipient-destination" ref={destinationField} value={destination} onChange={e => { setDestination(e.target.value); setResult(null); }}
            rows={2} spellCheck={false} autoCapitalize="none" autoComplete="off" autoCorrect="off" dir="ltr" placeholder={isSolana ? t("Paste a Solana address") : "0x…"}
            aria-invalid={Boolean(destError)} aria-describedby={"recipient-destination-help" + (destError ? " recipient-destination-error" : "")} />
          {destError && <p id="recipient-destination-error" className={s.fieldError}>{t(destError)}</p>}
        </div>
        <div className={s.field}>
          <label htmlFor="recipient-reference">{t("Trusted reference")}</label>
          <p id="recipient-reference-help" className={s.help}>{t("Get this from the recipient through a separate channel, or use a saved contact.")}</p>
          <textarea id="recipient-reference" ref={referenceField} value={reference} onChange={e => { setReference(e.target.value); setResult(null); }}
            rows={2} spellCheck={false} autoCapitalize="none" autoComplete="off" autoCorrect="off" dir="ltr" placeholder={t("Paste the independently confirmed address")}
            aria-invalid={Boolean(refError)} aria-describedby={"recipient-reference-help" + (refError ? " recipient-reference-error" : "")} />
          {refError && <p id="recipient-reference-error" className={s.fieldError}>{t(refError)}</p>}
        </div>
        <div className={s.actions}>
          <button className={s.compare} type="submit">{t("Compare addresses")} <ArrowRight size={17} aria-hidden="true" /></button>
          <button className={s.clear} type="button" disabled={!destination && !reference && !result}
            onClick={() => { clear(); destinationField.current?.focus(); }}>{t("Clear")}</button>
        </div>
        <p className={s.private}><LockKeyhole size={14} aria-hidden="true" /> {t("Both addresses stay in this browser.")}</p>
      </form>
      <div className={s.srOnly} role="status">{result?.status === "invalid" ? [destError, refError].filter(Boolean).map(message => t(message)).join(" ") : ""}</div>
      {result && result.status !== "invalid" && <Comparison result={result} expected={reference} actual={destination} />}
    </div>
    <ContactPanel key={network} network={network} reference={reference} onUse={contact => {
      setReference(contact.address);
      setResult(null);
    }} />
  </div>;
}
