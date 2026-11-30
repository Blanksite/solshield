"use client";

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
  return (
    <p className="break-words">
      {label} · {stakingDepositAmount(payout)} to <AccountLink address={payout.wallet}>{payout.wallet}</AccountLink>
      {" · "}<AccountLink address={payout.tokenAccount}>Destination token account</AccountLink>
    </p>
  );
}

function LifecycleEvidence({ result }: { result: StakingDeepCheck }) {
  const { withdrawals, rewards, activity } = result;
  const snapshot = activity?.snapshot;
  return (
    <>
      {withdrawals && (
        <section aria-label="Withdrawals" className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">Withdrawals</h5>
          {withdrawals.receipts.map(receipt => (
            <div key={receipt.signature} className="space-y-1 rounded-md bg-slate-950/35 p-2.5">
              <ReceiptLink signature={receipt.signature}>Finalized withdrawal · Slot {receipt.slot.toLocaleString("en-US")}</ReceiptLink>
              <PayoutLine label="Net received" payout={receipt.payout} />
              {receipt.fee && <PayoutLine label="Withdrawal fee received" payout={receipt.fee} />}
            </div>
          ))}
          {withdrawals.status === "not-found" && <p>No matching withdrawal verified in {result.signature ? "the supplied transaction" : "the sampled vault history"}.</p>}
          {withdrawals.status === "incomplete" && <p>Withdrawal evidence is incomplete. A finalized receipt with a matching vault debit and wallet credit is needed.</p>}
        </section>
      )}
      {withdrawals && (
        <section aria-label="Staking rewards" className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">Staking rewards</h5>
          {rewards ? (
            <p>Stake Fast describes this as a token lock without promised yield or rewards. No reward payout or recipient was verified.{" "}
              <a className="text-sky-300 underline" href={rewards.source} target="_blank" rel="noopener noreferrer">Stake Fast</a>
            </p>
          ) : <p>Reward terms and payouts are unverified for this vault.</p>}
        </section>
      )}
      {activity && (
        <section aria-label="Current staking activity" className="space-y-1.5 border-t border-white/10 pt-3">
          <h5 className="font-semibold text-slate-100">Current staking activity</h5>
          {snapshot ? (
            <>
              <p>New deposits · {snapshot.deposits === "enabled" ? "Enabled" : "Paused"} on-chain · Slot {snapshot.slot.toLocaleString("en-US")}</p>
              {snapshot.balance && (
                <p><AccountLink address={snapshot.vault}>Vault balance</AccountLink> · {stakingDepositAmount(snapshot.balance)}
                  {snapshot.balance.state === "frozen" && " · Frozen token account"}</p>
              )}
              {snapshot.position && (
                <p><AccountLink address={snapshot.position.address}>Sampled position</AccountLink> · {positionLabels[snapshot.position.state]}
                  {snapshot.position.amountRaw !== undefined && snapshot.balance && " · " + stakingDepositAmount({ amountRaw: snapshot.position.amountRaw, decimals: snapshot.balance.decimals })}
                  {snapshot.position.unlockAt && " · Unlock " + new Date(snapshot.position.unlockAt * 1000).toUTCString()}</p>
              )}
            </>
          ) : <p>Current vault status could not be verified.</p>}
          {activity.latest && (
            <p>Latest verified activity in this check · <ReceiptLink signature={activity.latest.signature}>{activity.latest.action} · Slot {activity.latest.slot.toLocaleString("en-US")}</ReceiptLink>
              {activity.latest.blockTime && " · " + new Date(activity.latest.blockTime * 1000).toUTCString()}</p>
          )}
          {activity.recent === "observed" && <p>A verified deposit or withdrawal occurred in the last {activity.windowDays} days.</p>}
          {activity.recent === "none-in-sample" && <p>No verified deposits or withdrawals in the last {activity.windowDays} days in this sample.</p>}
        </section>
      )}
    </>
  );
}

export function StakingDeepCheckPanel({ reportId }: { reportId: string }) {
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
          <p className="text-xs text-slate-300">Check deposits, withdrawal recipients, rewards, and current vault status.</p>
          <button type="submit" disabled={pending}
            className="inline-flex items-center gap-2 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 disabled:opacity-60">
            <Search aria-hidden className="h-3.5 w-3.5" />
            {pending ? "Checking mainnet…" : "Deep Check staking"}
          </button>
        </div>
        <details className="text-xs text-slate-300">
          <summary className="cursor-pointer text-sky-300">Check a specific transaction</summary>
          <label htmlFor={signatureId} className="mt-2 block">Optional Solana mainnet signature or explorer link</label>
          <input id={signatureId} type="text" value={signature} onChange={(event) => setSignature(event.target.value)}
            maxLength={512} autoComplete="off" spellCheck={false} disabled={pending}
            className="mt-1 w-full rounded-md border border-white/15 bg-[#090C14] px-3 py-2 text-sm text-white" />
        </details>
      </form>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      <div aria-live="polite">
        {result && (
          <div className="space-y-3 border-t border-white/10 pt-3 text-xs text-slate-300">
            <div>
              <h4 className={`text-sm font-semibold ${receipt ? "text-emerald-300" : "text-amber-200"}`}>{titles[result.status]}</h4>
              <p className="mt-1">{result.detail}</p>
              {result.suppliedReceipt && <p className="mt-1 font-medium text-slate-100">{suppliedLabels[result.suppliedReceipt]}</p>}
            </div>
            {receipt && (
              <div className="space-y-1.5">
                <h5 className="font-semibold text-slate-100">Deposit evidence</h5>
                <p>{stakingDepositAmount(receipt)} deposited · Slot {receipt.slot.toLocaleString("en-US")}
                  {receipt.blockTime && <> · {new Date(receipt.blockTime * 1000).toUTCString()}</>}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  <a className="text-sky-300 underline" href={`https://solscan.io/tx/${encodeURIComponent(receipt.signature)}`} target="_blank" rel="noopener noreferrer">View finalized transaction</a>
                  {receipt.sourceAccount && <a className="text-sky-300 underline" href={`https://solscan.io/account/${encodeURIComponent(receipt.sourceAccount)}`} target="_blank" rel="noopener noreferrer">Source token account</a>}
                  {receipt.vaultAccount && <a className="text-sky-300 underline" href={`https://solscan.io/account/${encodeURIComponent(receipt.vaultAccount)}`} target="_blank" rel="noopener noreferrer">Receiving staking vault</a>}
                </div>
              </div>
            )}
            <LifecycleEvidence result={result} />
            {result.remaining.length > 0 && <div className="space-y-1">
              <h5 className="font-semibold text-slate-100">Still needs proof</h5>
              <ul className="list-disc space-y-0.5 pl-4">{result.remaining.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>}
            {result.status !== "unsupported-program" && (
              <p className="text-slate-400">
                {result.inspected} transactions read from {result.sampled} candidate signatures
                {result.unavailableReads > 0 && ` · ${result.unavailableReads} unavailable RPC ${result.unavailableReads === 1 ? "read" : "reads"}`}.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
