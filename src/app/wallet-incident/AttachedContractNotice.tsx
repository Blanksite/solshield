"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { summarizeAttachedContracts, type AttachedContract, type AttachedContracts } from "@/lib/attached-contracts";
import type { Eip7702MultiChainReport } from "@/lib/eip7702-inspector";
import { useWalletCopy } from "./WalletText";
import s from "./attached-contract.module.css";

const short = (value: string) => value.slice(0, 8) + "…" + value.slice(-6);
const names = (items: AttachedContract[]) => [...new Set(items.flatMap(item => item.networks.map(network => network.name)))].join(", ");

/** The warning itself. Renders nothing when every attached contract is one we recognize. */
export function AttachedContractWarning({ result, reveal = false }: { result: AttachedContracts; reveal?: boolean }) {
  const { t } = useWalletCopy();
  const box = useRef<HTMLElement>(null);
  const found = result.unrecognized.length > 0;
  // The check finishes after the transaction list, so bring the warning back into view once.
  useEffect(() => { if (found && reveal) box.current?.scrollIntoView({ block: "nearest" }); }, [found, reveal]);
  if (!found) return null;
  return <section ref={box} role="alert" className={s.warning}>
    <h2><ShieldAlert size={24} aria-hidden="true" /> {t("A contract we don’t recognize can still act for this wallet")}</h2>
    <p>{t("Attached right now on {networks}. If you didn’t set this up, money you send to this wallet could be taken.", { networks: names(result.unrecognized) })}</p>
    <dl>
      <div><dt>{t("Wallet")}</dt><dd><code>{short(result.wallet)}</code></dd></div>
      {result.unrecognized.map(item => <div key={item.contract}><dt>{t("Contract")}</dt>
        <dd><a href={item.networks[0].explorerUrl + "/address/" + item.contract} target="_blank" rel="noreferrer"><code>{item.contract}</code></a></dd></div>)}
    </dl>
    <h3>{t("What to do now")}</h3>
    <ol>
      <li>{t("Don’t send more funds to this address.")}</li>
      <li>{t("If you turned on a smart account in your wallet app, check there whether this contract belongs to it.")}</li>
      <li>{t("If you didn’t, someone may have your recovery phrase or private key. Create a new wallet with a new phrase on a clean device.")}</li>
    </ol>
  </section>;
}

function Check({ address }: { address: string }) {
  const { t } = useWalletCopy();
  const [result, setResult] = useState<AttachedContracts | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setFailed(false);
    (async () => {
      try {
        const response = await fetch("/api/eip7702", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
        });
        const report = await response.json() as Eip7702MultiChainReport;
        if (!response.ok || !Array.isArray(report?.statuses)) throw new Error("Unavailable");
        const summary = summarizeAttachedContracts(report);
        if (!summary.checked) throw new Error("Unavailable");
        if (!controller.signal.aborted) setResult(summary);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [address, attempt]);

  if (failed) return <p className={s.quiet} role="status">{t("We couldn’t check whether a contract can act for {wallet}.", { wallet: short(address) })}{" "}
    <button type="button" onClick={() => setAttempt(n => n + 1)}>{t("Try again")}</button></p>;
  if (!result) return <p className={s.quiet} role="status">{t("Checking whether a contract can act for {wallet}…", { wallet: short(address) })}</p>;
  const { unrecognized, recognized, checked, unreachable } = result;
  return <>
    <AttachedContractWarning result={result} reveal />
    {recognized.map(item => <p key={item.contract} className={s.quiet}>
      {t("{name}, a contract we recognize, can act for {wallet} on {networks}.", { name: item.name ?? "", wallet: short(address), networks: names([item]) })}</p>)}
    {!unrecognized.length && !recognized.length && <p className={s.quiet} role="status">
      {t("No contract is attached to {wallet} on the {count} networks we checked. This can’t rule out a stolen recovery phrase or an old token approval.", { wallet: short(address), count: checked })}</p>}
    {unreachable > 0 && <p className={s.quiet}>{t("Networks we couldn’t check: {count}.", { count: unreachable })}</p>}
  </>;
}

export default function AttachedContractNotice({ addresses }: { addresses: string[] }) {
  return <div className={s.notice}>{addresses.map(address => <Check key={address} address={address} />)}</div>;
}
