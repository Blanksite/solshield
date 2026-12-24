import { hasObservedChainDeployment, isEvmChainEvidence, stakingUsageLabel, summarizeBuildCheckEvidence } from "../src/lib/buildcheck/evidence";
import { resolveDisplayTarget } from "../src/lib/buildcheck/proof-dispatch";
import { claimSummary, primaryClaim, shownBuildScore } from "../src/lib/buildcheck/report-presentation";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";

const browserFindings = {
  Chromium: "The scan captured the site in a browser.",
  "HTML only": "Only site HTML was available. Live app behavior is unverified.",
  Blocked: "The site blocked the browser check. Live behavior is unverified.",
  Unavailable: "No browser evidence was available to verify live app behavior.",
} as const;

export function summarizeXReport(report: BuildCheckReport) {
  const evidence = summarizeBuildCheckEvidence(report);
  const { subjectLabel } = resolveDisplayTarget(report);
  const ticker = /^\$[a-z0-9_]{1,12}$/i.test(subjectLabel) ? subjectLabel : null;
  const github = report.github;
  const count = github?.exists ? github.recentCommitCount : 0;
  const commits = count === 1 ? "1 recent commit" : `${count} recent commits`;
  const chain = report.chain;
  const token = chain?.tokenReport;
  const chainSeen = Boolean(chain && hasObservedChainDeployment(chain));
  const revoked = token && chain && !isEvmChainEvidence(chain) && token.mintAuthority === null && token.freezeAuthority === null;
  const usageSentence = report.stakingUsage ? stakingUsageLabel(report.stakingUsage) : browserFindings[evidence.browserLabel];
  let lead = github?.exists && count > 0 ? `We sampled ${commits} from the public repo.`
    : github?.exists ? "We found a public repo." : revoked ? "Mint and freeze authorities are revoked."
    : chainSeen ? "The on-chain deployment was observed." : "Public code and on-chain deployment are unverified.";
  if (evidence.tokenRiskLabel === "Critical" || evidence.tokenRiskLabel === "Caution") {
    lead = `Token checks flagged ${evidence.tokenRiskLabel === "Critical" ? "critical risk" : evidence.tokenRiskReason?.toLowerCase() ?? "a caution signal"}.`;
  }
  const claim = primaryClaim(report);
  const risk = evidence.tokenRiskLabel === "Critical" || (evidence.tokenRiskLabel === "Caution" && !evidence.tokenRiskReason);
  const lean = github?.leanAudit;
  const leanNote =
    lean?.detected && lean.status === "ZERO_SORRY_PROVED"
      ? ` Lean 4: ${lean.theoremCount + lean.lemmaCount} theorems verified (0 sorry, 0 custom axioms).`
      : lean?.detected && lean.status === "CUSTOM_AXIOM_BYPASS"
        ? ` Lean 4 flag: ${lean.customAxiomCount} unproved custom axiom(s).`
        : lean?.detected && lean.status === "INCOMPLETE_PROOFS"
          ? ` Lean 4 flag: ${lean.sorryCount + lean.admitCount} sorry/admit placeholder(s).`
          : "";
  const baseExplanation =
    claim && (!risk || claim.status === "CONTRADICTED")
      ? claimSummary(claim)
      : `${lead} ${usageSentence}`;
  const explanation =
    leanNote && !/lean\s*4/i.test(baseExplanation)
      ? `${baseExplanation}${leanNote}`
      : baseExplanation;
  return {
    ticker, score: shownBuildScore(report), explanation,
  };
}
