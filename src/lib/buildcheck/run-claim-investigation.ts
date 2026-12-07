import { investigableBuildClaims } from "./claim-investigation";
import { checkFeeFlowClaim } from "./fee-flow-check";
import { checkScannerClaim } from "./scanner-functional-check";
import type { BuildCheckReport, ClaimInvestigation, ClaimInvestigationKind } from "./types";

function unavailable(claim: ClaimInvestigationKind, detail: string): ClaimInvestigation {
  return { claim, status: "unavailable", summary: detail, checkedAt: new Date().toISOString(), steps: [] };
}

/** Enforce one deadline across the whole check, including any upstream calls. */
export async function runClaimInvestigation(
  report: BuildCheckReport, claim: ClaimInvestigationKind, timeoutMs: number, signal?: AbortSignal,
): Promise<ClaimInvestigation> {
  const timedOut = () => unavailable(claim, "The check exceeded its time budget. Run Deep Check again to retry.");
  if (timeoutMs <= 0 || signal?.aborted) return timedOut();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<ClaimInvestigation>(resolve => {
    // A verifier can return the receipts already collected when its network reads abort.
    controller.signal.addEventListener("abort", () => {
      fallbackTimer = setTimeout(() => resolve(timedOut()), 200);
    }, { once: true });
  });
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, timeoutMs);
  try {
    const verify = claim === "scanner" ? checkScannerClaim : checkFeeFlowClaim;
    return await Promise.race([verify(report, { signal: controller.signal }), deadline]);
  } catch {
    return unavailable(claim, "A source could not be checked. Run Deep Check again to retry.");
  } finally {
    clearTimeout(timer);
    clearTimeout(fallbackTimer);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function attachClaimInvestigations(
  report: BuildCheckReport, options: { timeoutMs: number; enableScanner: boolean },
): Promise<void> {
  const subjects = investigableBuildClaims(report);
  if (!subjects.length) return;
  const results = await Promise.all(subjects.map(({ kind }) =>
    kind === "scanner" && !options.enableScanner
      ? unavailable(kind, "Product checks were disabled for this scan.")
      : runClaimInvestigation(report, kind, options.timeoutMs)));
  report.investigationSubjects = subjects.map(({ kind, source, url, feeSharePercent }) =>
    ({ kind, source, url, feeSharePercent }));
  report.claimInvestigations = results;
  for (const result of results) {
    const id = "deep-check:" + result.claim;
    const claim = result.claim === "scanner"
      ? "Solana scanner returns input-specific mint data for the tested tokens"
      : "Project fees fund purchases and burns of the project's token";
    const status = result.status === "verified" ? "VERIFIED" : result.status === "contradicted" ? "CONTRADICTED"
      : result.status === "partial" ? "MIXED" : "UNVERIFIED";
    const evidenceUrl = result.steps.find(step => step.status === "verified" && step.url)?.url;
    const row = { id, claim, status, evidence: result.summary, source: { label: "Deep Check", url: evidenceUrl } } as const;
    report.claimsVsProof = [...(report.claimsVsProof ?? []).filter(previous => previous.id !== id), row];
  }
}
