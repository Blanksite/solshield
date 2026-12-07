import { BuildEvidence, BuildLabel } from "@/components/buildcheck/BuildTechnicalText";
import { BuildTime, BuildNumber } from "@/components/buildcheck/BuildTechnicalText";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { LanguageSelect } from "@/components/SiteLanguage";
import { BuildCheckPageText } from "@/components/buildcheck/BuildCheckPageText";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { parseCompareReportId, snapshotHeight } from "@/lib/buildcheck/holder-comparison";
import { getBuildCheckReportPermalink } from "@/lib/buildcheck/report-store";
import { loadTokenScanHistory } from "@/lib/buildcheck/token-history";
import style from "../compare/holders.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Token scan history · SolShield BuildCheck" };


const statusLabel = {
  VERIFIED: "Verified",
  CONTRADICTED: "Contradicted",
  MIXED: "Mixed",
  UNVERIFIED: "Unverified",
};

export default async function TokenHistoryPage({ searchParams }: {
  searchParams: Promise<{ report?: string | string[] }>;
}) {
  const params = await searchParams;
  const id = typeof params.report === "string" ? parseCompareReportId(params.report) : null;
  const report = id ? await getBuildCheckReportPermalink(id) : null;
  const history = report ? await loadTokenScanHistory(report) : null;
  const back = report && id ? "/buildcheck?report=" + encodeURIComponent(id) : "/buildcheck";

  return (
    <main className={`solshield-subpage ${style.page}`}>
      <div className={style.wrap}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <Link className={style.back} href={back}><ArrowLeft size={16} /> BuildCheck</Link>
          <div className="flex flex-wrap items-center gap-2"><LanguageSelect /><ThemeToggleButton /></div>
        </div>
        <h1><BuildCheckPageText name="history" /></h1>
        {!history ? (
          <p className={style.notice}><BuildCheckPageText name="historyHint" /></p>
        ) : (
          <>
            <section aria-labelledby="token-identity" className="space-y-1">
              <p className={style.eyebrow}>{history.identity.networkLabel}</p>
              <h2 id="token-identity">{history.name || history.symbol || <BuildLabel text={"Token"} />}{history.name && history.symbol && history.name !== history.symbol ? " · $" + history.symbol : ""}</h2>
              <code>{history.identity.address}</code>
              <p className="pt-3 text-sm text-slate-300">
                <BuildCheckPageText name="historyLead" />
              </p>
            </section>
            {history.entries.length === 1 && (
              <p className={style.notice}><BuildCheckPageText name="historyOne" /></p>
            )}
            <p className="sr-only" id="report-order"><BuildLabel text="Reports from newest to oldest" /></p>
            <ol className="mt-6 space-y-3" aria-labelledby="report-order">
              {history.entries.map(entry => {
                const selected = entry.id === history.active.id;
                const snapshot = entry.holder?.snapshot;
                const height = snapshotHeight(snapshot);
                const top = snapshot?.walletTop5Pct;
                const change = entry.change;
                const view = "/buildcheck?report=" + encodeURIComponent(entry.id);
                const compare = "/buildcheck/compare?from=" + encodeURIComponent(entry.id) + "&to=" + encodeURIComponent(history.active.id);
                return (
                  <li key={entry.id} className={"rounded-xl border bg-[#101725] p-4 sm:p-5 " + (selected ? "border-indigo-400/70" : "border-slate-700/70")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <time dateTime={entry.time} className="font-semibold text-slate-100"><BuildTime value={entry.time} /> UTC</time>
                        {selected && <span className="text-xs font-medium text-indigo-200"><BuildCheckPageText name="selected" /></span>}
                      </div>
                      <Link href={view} className={style.back}><BuildCheckPageText name="open" /> <ArrowUpRight size={15} /></Link>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                      <div><dt className="text-xs text-slate-400"><BuildCheckPageText name="assessment" /></dt><dd className="mt-1"><BuildLabel text={entry.verdict} />{entry.score !== null ? " · " + entry.score + "/100" : ""}</dd></div>
                      <div><dt className="text-xs text-slate-400"><BuildCheckPageText name="risk" /></dt><dd className="mt-1"><BuildLabel text={entry.tokenRisk} /></dd></div>
                      <div><dt className="text-xs text-slate-400"><BuildCheckPageText name="evidence" /></dt><dd className="mt-1">{entry.coverage}/4 · <BuildLabel text={entry.browser} /></dd></div>
                      <div>
                        <dt className="text-xs text-slate-400"><BuildCheckPageText name="top5" /></dt>
                        <dd className="mt-1 tabular-nums"><BuildNumber style="percent" value={top} /></dd>
                        {height != null && <dd className="mt-1 text-xs text-slate-400">{snapshot?.block != null ? <BuildLabel text={"Block "} /> : "Slot "}<BuildNumber value={height} /></dd>}
                      </div>
                    </dl>
                    {!selected && (
                      <div className="mt-4 space-y-2 border-t border-slate-700/70 pt-3 text-sm">
                        {change !== null && <p className="text-slate-200"><BuildLabel text={"Top-five share from earlier to later scan · "} /><BuildNumber style="points" signed value={change} /></p>}
                        {entry.comparisonNote && <p className="text-slate-300"><BuildEvidence text={entry.comparisonNote} /></p>}
                        {entry.claimChanges.length > 0 && (
                          <details className="text-slate-300">
                            <summary className="cursor-pointer"><BuildLabel text={"Claims with a changed status ("} />{entry.claimChanges.length})</summary>
                            <ul className="space-y-2 pt-2">
                              {entry.claimChanges.map(claim => (
                                <li key={claim.id} className="break-words">
                                  <span className="font-medium text-slate-100"><BuildEvidence text={claim.claim} /></span>
                                  <span className="ml-2 text-xs"><BuildLabel text={statusLabel[claim.previousStatus]} /> → <BuildLabel text={statusLabel[claim.currentStatus]} /></span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                          <Link className={style.back} href={compare}><BuildCheckPageText name="compare" /></Link>
                          <Link className={style.back} href={"/buildcheck/history?report=" + encodeURIComponent(entry.id)}><BuildCheckPageText name="selectCompare" /></Link>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </main>
  );
}
