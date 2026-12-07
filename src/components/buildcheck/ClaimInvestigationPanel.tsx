"use client";

import React, { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { BuildEvidence, BuildTime, useBuildText } from "./BuildTechnicalText";
import { investigableBuildClaims } from "@/lib/buildcheck/claim-investigation";
import type { BuildCheckReport, ClaimInvestigation, ClaimInvestigationKind, InvestigationStatus, InvestigationSubject } from "@/lib/buildcheck/types";

const titles: Record<ClaimInvestigationKind, string> = {
  scanner: "Token scanner",
  "fee-flow": "Creator fee trail",
};
const actions: Record<ClaimInvestigationKind, string> = {
  scanner: "Test the scanner",
  "fee-flow": "Trace creator fees",
};
const sourceLabels: Record<InvestigationSubject["source"], string> = {
  "project-site": "Project website",
  "project-post": "Project post",
  "token-metadata": "Token metadata",
};
const statusLabels: Record<InvestigationStatus, [string, string]> = {
  verified: ["Verified", "text-emerald-300"],
  partial: ["Partially verified", "text-sky-300"],
  contradicted: ["Contradicted", "text-rose-300"],
  unverified: ["Unverified", "text-amber-200"],
  unavailable: ["Evidence unavailable", "text-slate-300"],
  unsupported: ["Check unsupported", "text-slate-300"],
};

function EvidenceLink({ href, label, fallback = false }: { href?: string; label: string; fallback?: boolean }) {
  const { bt } = useBuildText();
  if (href) {
    try {
      const url = new URL(href);
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
        return <a href={url.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-300 underline">
          {bt(label)}<ExternalLink aria-hidden className="h-3 w-3" />
        </a>;
      }
    } catch { /* Archived source URLs can be incomplete. */ }
  }
  return fallback ? bt(label) : null;
}

function Status({ value }: { value: InvestigationStatus }) {
  const { bt } = useBuildText();
  const [label, color] = statusLabels[value];
  return <span className={`text-xs font-semibold ${color}`}>{bt(label)}</span>;
}

function ClaimCheck({ reportId, kind, subject, saved, canRun }: {
  reportId: string;
  kind: ClaimInvestigationKind;
  subject?: InvestigationSubject & { text: string };
  saved?: ClaimInvestigation;
  canRun: boolean;
}) {
  const { bt } = useBuildText();
  const [current, setCurrent] = useState<ClaimInvestigation>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const result = current ?? saved;

  async function run() {
    if (active.current || !canRun || !subject) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    const options = {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportId, claim: kind }), signal: controller.signal,
    };
    try {
      let response = await fetch("/api/buildcheck/deep-check", options);
      if (response.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", { method: "HEAD", signal: controller.signal });
        response = await fetch("/api/buildcheck/deep-check", options);
      }
      if (!response.ok) {
        const messages: Record<number, string> = {
          429: "Deep Check is busy. Try again shortly.",
          404: "This shared report is unavailable.",
          409: "This claim is unavailable for this report.",
        };
        if (!controller.signal.aborted) setError(messages[response.status] ?? "Deep Check could not complete. Try again shortly.");
        return;
      }
      const data = await response.json();
      const check: ClaimInvestigation | undefined = data.investigation;
      if (data.ok !== true || !check || check.claim !== kind || !Object.hasOwn(statusLabels, check.status) ||
        typeof check.summary !== "string" || !Array.isArray(check.steps) ||
        !check.steps.every(step => step && Object.hasOwn(statusLabels, step.status) && typeof step.detail === "string" && typeof step.label === "string") ||
        !Number.isFinite(Date.parse(check.checkedAt))) {
        throw new Error("Deep Check could not complete. Try again shortly.");
      }
      if (!controller.signal.aborted) setCurrent(check);
    } catch {
      if (!controller.signal.aborted) setError("Deep Check could not complete. Try again shortly.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return <section aria-label={bt(titles[kind])} className="space-y-3 rounded-xl border border-sky-500/25 bg-[#090C14] p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <h4 className="text-sm font-semibold text-white">{bt(titles[kind])}</h4>
        {subject && <p className="break-words text-sm text-slate-200"><BuildEvidence text={subject.text} /></p>}
        {subject && <div className="text-xs text-slate-400">
          {bt("Source: ")}<EvidenceLink href={subject.url} label={sourceLabels[subject.source]} fallback />
        </div>}
      </div>
      {subject && canRun && <button type="button" disabled={pending} onClick={run}
        className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/10 disabled:opacity-60">
        {bt(pending ? "Checking evidence…" : result ? "Recheck this claim" : actions[kind])}
      </button>}
    </div>
    {error && <p role="alert" className="text-xs text-rose-300">{bt(error)}</p>}
    <div aria-live="polite" aria-busy={pending}>
      {result && <div className="space-y-3 border-t border-white/10 pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Status value={result.status} />
          {Number.isFinite(Date.parse(result.checkedAt)) && <time className="text-[11px] text-slate-400" dateTime={result.checkedAt}>
            <BuildTime value={result.checkedAt} /> UTC
          </time>}
        </div>
        <p className="break-words text-sm leading-relaxed text-slate-200"><BuildEvidence text={result.summary} /></p>
        {result.steps.length > 0 && <ol className="space-y-2 border-l border-slate-600 pl-3 text-xs">
          {result.steps.map((step, index) => <li key={index} className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-slate-100"><BuildEvidence text={step.label} /></span>
              <Status value={step.status} />
            </div>
            <p className="break-words leading-relaxed text-slate-300"><BuildEvidence text={step.detail} /></p>
            <EvidenceLink href={step.url} label="Open evidence" />
          </li>)}
        </ol>}
      </div>}
    </div>
  </section>;
}

export function ClaimInvestigationPanel({ report }: { report: BuildCheckReport }) {
  const subjects = investigableBuildClaims(report);
  return <>{(["scanner", "fee-flow"] as const).map(kind => {
    const subject = subjects.find(s => s.kind === kind);
    const saved = report.claimInvestigations?.find(item => item.claim === kind);
    if (!saved && (!subject || report.shareable === false)) return null;
    return <ClaimCheck key={`${report.id}:${kind}`} reportId={report.id} kind={kind}
      subject={subject} saved={saved} canRun={report.shareable !== false} />;
  })}</>;
}
