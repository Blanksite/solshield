"use client";

import { BuildEvidence, useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React, { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { stakingDepositAmount } from "@/lib/buildcheck/report-presentation";
import type { StakingPayout } from "@/lib/buildcheck/stake-fast-lifecycle";
import type { StakingDeepCheck } from "@/lib/buildcheck/staking-deep-check";
import { mainnetSignature } from "@/lib/rings-receipt-input";

const titles: Record<StakingDeepCheck["status"], string> = {
  verified: "Mainnet deposit verified",
  "not-found": "No deposit verified",
  incomplete: "Mainnet data incomplete",
  "unsupported-program": "Staking program unverified or unsupported",
};

const suppliedLabels = {
  deposit: "Supplied transaction confirms a deposit.",
  withdrawal: "Supplied transaction confirms a withdrawal.",
  "not-matched": "The supplied transaction did not verify a deposit or withdrawal for this vault.",
  unavailable: "The supplied transaction could not be read as a finalized receipt.",
};

const positionLabels = {
  staked: "Staked",
  cooldown: "Unstaking · cooldown in progress",
  withdrawable: "Unstaked · available to withdraw",
  empty: "Empty",
  closed: "Position account closed",
};

function ReceiptLink({ signature, children }: { signature: string; children: React.ReactNode }) {
  return <a className="text-sky-300 underline" href={"https://solscan.io/tx/" + encodeURIComponent(signature)}
    target="_blank" rel="noopener noreferrer">{children}</a>;
}

function AccountLink({ address, children }: { address: string; children: React.ReactNode }) {
  return <a className="break-all text-sky-300 underline" href={"https://solscan.io/account/" + encodeURIComponent(address)}
    target="_blank" rel="noopener noreferrer">{children}</a>;
}

function PayoutLine({ label, payout }: { label: string; payout: StakingPayout }) {
  const { bt, locale } = useBuildText();
  return (
    <p className="break-words">
      {bt(label)} · {stakingDepositAmount(payout, locale, { tokens: bt("tokens"), base: bt("base units") })}{bt(" to ")}<AccountLink address={payout.wallet}>{payout.wallet}</AccountLink>
      {" · "}<AccountLink address={payout.tokenAccount}>{bt("Destination token account")}</AccountLink>
    </p>
  );
}

function LifecycleEvidence({ result }: { result: StakingDeepCheck }) {
  const { bt, locale } = useBuildText();
  const { withdrawals, rewards, activity } = result;
  const snapshot = activity?.snapshot;
  return (
    <>
      {withdrawals && (
        <section aria-label={bt("Withdrawals")} className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">{bt("Withdrawals")}</h5>
          {withdrawals.receipts.map(receipt => (
            <div key={receipt.signature} className="space-y-1 rounded-md bg-slate-950/35 p-2.5">
              <ReceiptLink signature={receipt.signature}>{bt("Finalized withdrawal · Slot ")}{receipt.slot.toLocaleString(locale)}</ReceiptLink>
              <PayoutLine label={bt("Net received")} payout={receipt.payout} />
              {receipt.fee && <PayoutLine label={bt("Withdrawal fee received")} payout={receipt.fee} />}
            </div>
          ))}
          {withdrawals.status === "not-found" && <p>{bt("No matching withdrawal verified in ")}{result.signature ? bt("the supplied transaction") : bt("the sampled vault history")}.</p>}
          {withdrawals.status === "incomplete" && <p>{bt("Withdrawal evidence is incomplete. A finalized receipt with a matching vault debit and wallet credit is needed.")}</p>}
        </section>
      )}
      {withdrawals && (
        <section aria-label={bt("Staking rewards")} className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">{bt("Staking rewards")}</h5>
          {rewards ? (
            <p>{bt("Stake Fast describes this as a token lock without promised yield or rewards. No reward payout or recipient was verified.")}{" "}
              <a className="text-sky-300 underline" href={rewards.source} target="_blank" rel="noopener noreferrer">Stake Fast</a>
            </p>
          ) : <p>{bt("Reward terms and payouts are unverified for this vault.")}</p>}
        </section>
      )}
      {activity && (
        <section aria-label={bt("Current staking activity")} className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">{bt("Current staking activity")}</h5>
          {snapshot ? (
            <>
              <p>{bt("New deposits · ")}{snapshot.deposits === "enabled" ? bt("Enabled") : bt("Paused")}{bt(" on-chain · Slot ")}{snapshot.slot.toLocaleString(locale)}</p>
              {snapshot.balance && (
                <p><AccountLink address={snapshot.vault}>{bt("Vault balance")}</AccountLink> · {stakingDepositAmount(snapshot.balance, locale, { tokens: bt("tokens"), base: bt("base units") })}
                  {snapshot.balance.state === "frozen" && bt(" · Frozen token account")}</p>
              )}
              {snapshot.position && (
                <p><AccountLink address={snapshot.position.address}>{bt("Sampled position")}</AccountLink> · {bt(positionLabels[snapshot.position.state])}
                  {snapshot.position.amountRaw !== undefined && snapshot.balance && " · " + stakingDepositAmount({ amountRaw: snapshot.position.amountRaw, decimals: snapshot.balance.decimals }, locale, { tokens: bt("tokens"), base: bt("base units") })}
                  {snapshot.position.unlockAt && bt(" · Unlock ") + new Date(snapshot.position.unlockAt * 1000).toLocaleString(locale, { timeZone: "UTC", timeZoneName: "short" })}</p>
              )}
            </>
          ) : <p>{bt("Current vault status could not be verified.")}</p>}
          {activity.latest && (
            <p>{bt("Latest verified activity in this check · ")}<ReceiptLink signature={activity.latest.signature}>{bt(activity.latest.action)} · Slot {activity.latest.slot.toLocaleString(locale)}</ReceiptLink>
              {activity.latest.blockTime && " · " + new Date(activity.latest.blockTime * 1000).toLocaleString(locale, { timeZone: "UTC", timeZoneName: "short" })}</p>
          )}
          {activity.recent === "observed" && <p>{bt("A verified deposit or withdrawal occurred in the last ")}{activity.windowDays}{bt(" days.")}</p>}
          {activity.recent === "none-in-sample" && <p>{bt("No verified deposits or withdrawals in the last ")}{activity.windowDays}{bt(" days in this sample.")}</p>}
        </section>
      )}
    </>
  );
}

export function StakingDeepCheckPanel({ reportId }: { reportId: string }) {
  const { bt, locale } = useBuildText();
  const signatureId = useId();
  const [signature, setSignature] = useState("");
  const [result, setResult] = useState<StakingDeepCheck>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const value = signature.trim();
    if (value && !mainnetSignature(value)) {
      setError("Enter a Solana mainnet transaction signature or explorer transaction link.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    setResult(undefined);
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportId, claim: "staking", signature: value || undefined }),
      signal: controller.signal,
    };
    try {
      let response = await fetch("/api/buildcheck/deep-check", options);
      if (response.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", { method: "HEAD", signal: controller.signal });
        response = await fetch("/api/buildcheck/deep-check", options);
      }
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true || !data.check) {
        throw new Error(data?.error ?? "Deep Check could not complete. Try again shortly.");
      }
      if (!controller.signal.aborted) setResult(data.check);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Deep Check could not complete.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const receipt = result?.receipt;

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-sky-500/25 bg-sky-500/5 p-3 sm:p-4">
      <form onSubmit={run} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-300">{bt("Check deposits, withdrawal recipients, rewards, and current vault status.")}</p>
          <button type="submit" disabled={pending}
            className="inline-flex items-center gap-2 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 disabled:opacity-60">
            <Search aria-hidden className="h-3.5 w-3.5" />
            {pending ? bt("Checking mainnet…") : bt("Deep Check staking")}
          </button>
        </div>
        <details className="text-xs text-slate-300">
          <summary className="cursor-pointer text-sky-300">{bt("Check a specific transaction")}</summary>
          <label htmlFor={signatureId} className="mt-2 block">{bt("Optional Solana mainnet signature or explorer link")}</label>
          <input id={signatureId} type="text" value={signature} onChange={(event) => setSignature(event.target.value)}
            maxLength={512} autoComplete="off" spellCheck={false} disabled={pending}
            className="mt-1 w-full rounded-md border border-white/15 bg-[#090C14] px-3 py-2 text-sm text-white" />
        </details>
      </form>
      {error && <p role="alert" className="text-xs text-rose-300"><BuildEvidence text={error} /></p>}
      <div aria-live="polite">
        {result && (
          <div className="space-y-3 border-t border-white/10 pt-3 text-xs text-slate-300">
            <div>
              <h4 className={`text-sm font-semibold ${receipt ? "text-emerald-300" : "text-amber-200"}`}>{bt(titles[result.status])}</h4>
              <p className="mt-1"><BuildEvidence text={result.detail} /></p>
              {result.suppliedReceipt && <p className="mt-1 font-medium text-slate-100">{bt(suppliedLabels[result.suppliedReceipt])}</p>}
            </div>
            {receipt && (
              <div className="space-y-1.5">
                <h5 className="font-semibold text-slate-100">{bt("Deposit evidence")}</h5>
                <p>{stakingDepositAmount(receipt, locale, { tokens: bt("tokens"), base: bt("base units") })}{bt(" deposited · Slot ")}{receipt.slot.toLocaleString(locale)}
                  {receipt.blockTime && <> · {new Date(receipt.blockTime * 1000).toLocaleString(locale, { timeZone: "UTC", timeZoneName: "short" })}</>}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  <a className="text-sky-300 underline" href={`https://solscan.io/tx/${encodeURIComponent(receipt.signature)}`} target="_blank" rel="noopener noreferrer">{bt("View finalized transaction")}</a>
                  {receipt.sourceAccount && <a className="text-sky-300 underline" href={`https://solscan.io/account/${encodeURIComponent(receipt.sourceAccount)}`} target="_blank" rel="noopener noreferrer">{bt("Source token account")}</a>}
                  {receipt.vaultAccount && <a className="text-sky-300 underline" href={`https://solscan.io/account/${encodeURIComponent(receipt.vaultAccount)}`} target="_blank" rel="noopener noreferrer">{bt("Receiving staking vault")}</a>}
                </div>
              </div>
            )}
            <LifecycleEvidence result={result} />
            {result.remaining.length > 0 && <div className="space-y-1">
              <h5 className="font-semibold text-slate-100">{bt("Still needs proof")}</h5>
              <ul className="list-disc space-y-0.5 pl-4">{result.remaining.map((item) => <li key={item}><BuildEvidence text={item} /></li>)}</ul>
            </div>}
            {result.status !== "unsupported-program" && (
              <p className="text-slate-400">
                {result.inspected}{bt(" transactions read from ")}{result.sampled}{bt(" candidate signatures")}{result.unavailableReads > 0 && bt(` · ${result.unavailableReads} unavailable RPC ${result.unavailableReads === 1 ? "read" : "reads"}`)}.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
