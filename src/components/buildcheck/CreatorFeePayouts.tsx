"use client";

import { useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import type { PumpCreatorFeeHistory, PumpFeeAsset } from "@/lib/buildcheck/types";



function amount(raw: bigint, asset: PumpFeeAsset, locale: string) {
  const decimals = asset === "USDC" ? 6 : 9;
  const digits = raw.toString().padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
  return BigInt(digits.slice(0, -decimals)).toLocaleString(locale) + (fraction ? separator + fraction : "") + " " + asset;
}

export function CreatorFeePayouts({ history }: { history: PumpCreatorFeeHistory }) {
  const { bt, locale } = useBuildText();
  const receiptDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  const totals = new Map<PumpFeeAsset, bigint>();
  for (const receipt of history.payouts) {
    for (const recipient of receipt.recipients) {
      totals.set(receipt.asset, (totals.get(receipt.asset) ?? 0n) + BigInt(recipient.amountRaw));
    }
  }
  return (
    <section className="space-y-3 border-t border-white/10 pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h5 className="text-sm font-semibold text-white">{bt("Verified creator fee payouts")}</h5>
        {totals.size > 0 && (
          <span className="text-sm font-semibold tabular-nums text-emerald-300">
            {[...totals].map(([asset, total]) => amount(total, asset, locale)).join(" · ")}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-400">
        {history.scope === "token"
          ? bt("This sample follows the sharing account for this token.")
          : bt("This sample follows the creator wallet. Its fee vaults can pool proceeds from multiple tokens.")}
        {" "}{bt("SOL, wrapped SOL and USDC are shown separately.")}</p>
      {history.unavailable ? (
        <p className="text-xs text-amber-200">{bt("The RPC did not return the payout history for this scan.")}</p>
      ) : (
        <p className="text-xs text-slate-400">
          {history.sampled}{bt(" recent signatures sampled (limit ")}{history.limit}). {history.read}{bt(" of ")}{history.requested}{bt(" successful receipts loaded.")}{history.oldestSlot !== null ? bt(" Earliest sampled slot ") + history.oldestSlot.toLocaleString(locale) + "." : ""}
          {" "}{bt("Amounts cover verified payouts in this sample.")}</p>
      )}
      {!history.unavailable && history.payouts.length === 0 && (
        <p className="text-sm text-slate-300">{bt("No payout could be verified in this sample.")}</p>
      )}
      {history.payouts.map(payout => (
        <div key={payout.signature + ":" + payout.instruction} className="space-y-2 rounded-lg border border-white/10 px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-slate-300">
            <span>
              {payout.program} · Slot {payout.slot.toLocaleString(locale)}
              {payout.blockTime ? " · " + receiptDate.format(payout.blockTime * 1000) + " UTC" : ""}
            </span>
            <a className="text-sky-300 underline" target="_blank" rel="noopener noreferrer"
              href={"https://solscan.io/tx/" + encodeURIComponent(payout.signature)}>{bt("View transaction")}</a>
          </div>
          {payout.recipients.map(recipient => (
            <div key={recipient.destination} className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <a className="break-all font-mono text-sky-300 hover:underline" target="_blank" rel="noopener noreferrer"
                  href={"https://solscan.io/account/" + encodeURIComponent(recipient.address)}>{recipient.address}</a>
                {recipient.destination !== recipient.address && (
                  <a className="ml-2 inline-block text-slate-400 underline" target="_blank" rel="noopener noreferrer"
                    href={"https://solscan.io/account/" + encodeURIComponent(recipient.destination)}>{bt("Token account")}</a>
                )}
              </div>
              <span className="shrink-0 tabular-nums text-slate-200">{amount(BigInt(recipient.amountRaw), payout.asset, locale)}</span>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
