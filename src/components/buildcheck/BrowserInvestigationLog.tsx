"use client";

import { useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import {
  browserReceiptUrl,
  publicBrowserNavigationLog,
  publicInteractiveProbes,
} from "@/lib/buildcheck/browser-receipts";
import type { BrowserNavigationReceipt, BrowserRunSummary } from "@/lib/buildcheck/types";

const sourceLabel = {
  input: "Starting page",
  "linked-product": "Linked product page",
  repository: "Linked repository",
  "linked-site": "Linked website",
  "coin-page": "Project page about the coin",
};

const outcomeStyle = {
  opened: { label: "Opened", style: "text-emerald-300" },
  "access-limited": { label: "Access limited", style: "text-amber-300" },
  failed: { label: "Could not open", style: "text-rose-300" },
};

export function BrowserInvestigationLog({ browser }: { browser: BrowserRunSummary }) {
  const { bt, locale } = useBuildText();
  const log = publicBrowserNavigationLog(browser.navigationLog);
  const probes = (browser.stops ?? []).flatMap(
    (stop) => publicInteractiveProbes(stop.interactiveProbes) ?? []
  );
  if (!log?.length) {
    return (
      <section className="p-5">
        <h3 className="font-semibold text-white">{bt("Browser investigation")}</h3>
        {browser.stops.length ? (
          <div className="mt-2 space-y-2 text-sm text-slate-300">
            <p>{bt("This report saved a list of pages. Detailed request results are unavailable.")}</p>
            <ul className="list-disc space-y-1 pl-5">
              {browser.stops.map((stop, index) => <li key={index}>
                {stop.stepLabel} · <code className="break-all">{browserReceiptUrl(stop.url) || bt("Address unavailable")}</code>
              </li>)}
            </ul>
          </div>
        ) : <p className="mt-2 text-sm text-slate-300">{bt("This report has no recorded page visits.")}</p>}
      </section>
    );
  }

  return (
    <section className="space-y-3 p-4 sm:p-5">
      <div>
        <h3 className="font-semibold text-white">{bt("Browser investigation")}</h3>
        <p className="mt-1 max-w-prose text-xs text-slate-300">{bt("Follow each visit and the responses the browser observed. Endpoint paths omit query strings and mask dynamic values.")}</p>
      </div>
      <ol className="space-y-3" aria-label={bt("Page visits in order")}>
        {log.map((row: BrowserNavigationReceipt, index) => {
          const { label, style } = outcomeStyle[row.outcome];
          return (
            <li key={row.target + index} className="rounded-xl border border-white/10 bg-[#090d17] p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-medium text-slate-100">{bt(sourceLabel[row.source])}</h4>
                <span className={"text-xs font-medium " + style}>{bt(label)}{row.status != null ? " · HTTP " + row.status : ""}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-0.5">
                <code className="break-all text-xs text-blue-200">{row.target}</code>
                <span className="text-xs tabular-nums text-slate-400">{row.transport === "http" ? bt("HTTP only") : "Chromium"} · {row.durationMs.toLocaleString(locale)} ms</span>
              </div>
              {row.destination && row.destination !== row.target && (
                <p className="mt-1 break-all text-xs text-slate-300">{bt("Ended at ")}<code className="text-blue-200">{row.destination}</code></p>
              )}
              {row.responses.length > 0 && (
                <details className="mt-3 border-t border-white/10 pt-2.5">
                  <summary className="cursor-pointer text-xs font-medium text-slate-200">
                    {bt(row.responses.length + (row.responses.length === 1 ? " recorded project response" : " recorded project responses"))}
                  </summary>
                  <ul className="mt-2 divide-y divide-white/10">
                    {row.responses.map((response, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-xs">
                        <span className="font-mono text-slate-200">{response.method} {response.status}</span>
                        <code className="break-all text-blue-200">{response.endpoint}</code>
                        {response.json && <span className="text-slate-300">{bt("JSON content type")}</span>}
                        {response.origin === "subdomain" && <span className="text-slate-400">{bt("Subdomain")}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ol>
      {probes.length > 0 && (
        <div className="rounded-xl border border-[#2934FF]/30 bg-[#090d17] p-3.5 sm:p-4 space-y-2">
          <h4 className="text-xs font-mono uppercase tracking-wider text-[#93C5FD]">{bt("Bounded interactive CTA probes (")}{probes.length})
          </h4>
          <ul className="space-y-1.5 text-xs text-slate-300">
            {probes.map((probe, idx) => (
              <li key={`${probe.label}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                <span>{bt("Clicked ")}<strong className="text-white">&ldquo;{probe.label}&rdquo;</strong> ({probe.kind}) →{" "}
                  <span className="font-mono text-emerald-300">{probe.outcome}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  +{probe.newXhrCount} XHR · Δ{probe.domDeltaChars}{bt(" chars")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
