"use client";

import { useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import React from "react";
import { ExternalLink } from "lucide-react";
import { mainnetSignature } from "@/lib/rings-receipt-input";
import { saleAmount } from "@/lib/buildcheck/selling-presentation";
import type { SolanaSellingSample } from "@/lib/buildcheck/types";



export function WhoIsSellingPanel({ sample, symbol }: { sample: SolanaSellingSample; symbol?: string }) {
  const { bt, locale } = useBuildText();
  const dateTime = new Intl.DateTimeFormat(locale, {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
});
  const checked = new Date(sample.checkedAt);
  const receipts = (sample.receipts ?? []).filter(row => typeof row.signature === "string" &&
    mainnetSignature(row.signature) === row.signature && Number.isFinite(new Date(row.blockTime * 1000).getTime()));
  return (
    <section id="whos-selling" aria-labelledby="whos-selling-title" className="scroll-mt-24 rounded-xl border border-white/10 bg-[#0e1220] px-5 py-5 sm:px-7">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <h3 id="whos-selling-title" className="text-lg font-semibold text-white">{bt("Who’s Selling?")}</h3>
          <p className="mt-1 text-sm text-slate-300">{bt("Finalized " + (symbol || bt("Token")) + " sales from the sampled Solana pool over the 24 hours before this check.")}</p>
        </div>
        {sample.venue && (
          <a className="inline-flex items-center gap-1.5 text-xs text-sky-300 hover:underline"
            href={"https://solscan.io/account/" + encodeURIComponent(sample.pool)} target="_blank" rel="noopener noreferrer">
            {sample.venue}{bt(" pool ")}<ExternalLink aria-hidden size={13} />
          </a>
        )}
      </div>
      {receipts.length > 0 && (
        <ul className="mt-3 divide-y divide-white/10">
          {receipts.map((receipt, index) => (
            <li key={receipt.signature + ":" + index} className="grid gap-1.5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:gap-4">
              <div className="min-w-0">
                <p className="font-medium text-slate-100">{bt(saleAmount(receipt, locale))} {symbol || bt("tokens")}{bt(" sold")}</p>
                <a className="break-all font-mono text-xs text-sky-300 hover:underline"
                  href={"https://solscan.io/account/" + encodeURIComponent(receipt.wallet)} target="_blank" rel="noopener noreferrer">
                  {receipt.wallet}
                </a>
              </div>
              <p className="text-xs text-slate-400">{dateTime.format(receipt.blockTime * 1000)}</p>
              <a className="inline-flex items-center gap-1.5 justify-self-start text-xs font-medium text-sky-300 underline"
                href={"https://solscan.io/tx/" + receipt.signature} target="_blank" rel="noopener noreferrer">{bt("View transaction ")}<ExternalLink aria-hidden size={13} />
              </a>
            </li>
          ))}
        </ul>
      )}
      {sample.status === "unsupported" && <p className="mt-3 text-sm text-slate-300">{bt("Sale verification is available for Pump.fun and PumpSwap pools.")}</p>}
      {sample.status === "unavailable" && <p className="mt-3 text-sm text-slate-300">{bt("Finalized pool data was unavailable for this check.")}</p>}
      {sample.status === "partial" && <p className="mt-3 text-sm text-slate-300">{bt("Some transactions could not be read in full.")}</p>}
      {sample.status === "sampled" && !receipts.length && <p className="mt-3 text-sm text-slate-300">{bt("No sales verified in the sampled transactions.")}</p>}
      {(sample.status === "sampled" || sample.status === "partial") && (
        <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">
          {sample.inspected}{bt(" finalized transactions checked")}{Number.isFinite(checked.getTime()) && " · " + dateTime.format(checked)}.
        </p>
      )}
    </section>
  );
}
