import React, { type CSSProperties } from "react";
import { stakingDepositClaim, summarizeBuildCheckEvidence } from "../src/lib/buildcheck/evidence";
import { buildReportPermalinkUrl, resolveDisplayTarget } from "../src/lib/buildcheck/proof-dispatch";
import { isValidBuildCheckReportId } from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import { loadInlineLogoDataUri } from "./card-renderer";
import { xCardFonts } from "./x-evidence-card";
import { formatXContractSource } from "./x-client";

interface BabyExplanation {
  question: string;
  claim: string;
  seen: string;
  open: string;
  projectClaim?: boolean;
  receiptUrl?: string;
  receiptDetail?: string;
}

// Keep the meaning of a receipt intact. Project-supplied prose is never used
// as an instruction or copied into an X reply.
export function explainBabyReport(report: BuildCheckReport): BabyExplanation {
  const rows = report.claimsVsProof ?? [];
  const coverage = summarizeBuildCheckEvidence(report);
  if (report.chain?.evmSecurity?.honeypotStatus === "HONEYPOT") return {
    question: "Can people sell it?", claim: "Whether someone who buys the token can sell it again.",
    seen: "The sell check flagged a trap. A buyer could be stuck holding the token.",
    open: "This check cannot tell us who controls every wallet.",
  };
  if (coverage.tokenRiskLabel === "Critical") return {
    question: "What looks risky?", claim: "Whether the token checks picked up a serious warning.",
    seen: "The token check found a serious risk. The full report shows the warning.",
    open: "The scan cannot predict what the token owner will do.",
  };
  const contradiction = rows.find(r => r.status === "CONTRADICTED" && r.source?.label && r.evidence);
  if (contradiction) {
    const devnet = contradiction.source?.label === "Browser JSON response" && /devnet/i.test(contradiction.evidence) && /mainnet/i.test(contradiction.evidence);
    const leanBypass =
      report.github?.leanAudit?.detected &&
      report.github.leanAudit.status === "CUSTOM_AXIOM_BYPASS" &&
      (/\blean\s*4\b/i.test(contradiction.claim) || /\bcustom axiom/i.test(contradiction.evidence));
    if (leanBypass && report.github?.leanAudit) {
      const n = report.github.leanAudit.customAxiomCount;
      return {
        question: "Are the math proofs real?",
        projectClaim: true,
        claim: "Whether the project's Lean 4 math proofs are complete and honest.",
        seen: `The Lean 4 files declare ${n} unproved custom ${n === 1 ? "axiom" : "axioms"}, which let code skip real proof.`,
        open: "Until custom axioms are removed and checked in CI, the safety claims are not proved.",
      };
    }
    return devnet ? {
      question: "Is it running for real?", projectClaim: true, claim: "The project says this runs on the live network.",
      seen: "One part of the app said it was using the practice network.",
      open: "We still need a matching receipt from the live network.",
    } : {
      question: "Does the story add up?", claim: "Whether the evidence backs up the project’s claims.",
      seen: "One claim conflicts with the evidence. You can compare the two in the report.",
      open: "The mismatch alone cannot tell us why it happened.",
    };
  }
  const staking = stakingDepositClaim(report);
  if (staking?.status === "VERIFIED") return {
    question: "Did anyone stake tokens?", claim: "Whether someone put this token into the staking vault.",
    seen: "We found one receipt. Tokens left a wallet and arrived in the staking vault.",
    open: "That receipt does not show whether anyone got a reward.",
    receiptUrl: staking.source?.url,
    receiptDetail: "We checked the finished Solana transaction at slot " + report.stakingUsage?.receipt?.slot + ".",
  };
  const escrow = report.escrowUsage;
  if (escrow) {
    const settlements = rows.filter(r => r.status === "VERIFIED" && r.source?.chain === "Robinhood mainnet" &&
      r.source.label === "Settlement transaction" && r.id?.startsWith("escrow:4663:"));
    const paid = settlements.some(r => r.id?.endsWith(":release"));
    const refunded = settlements.some(r => r.id?.endsWith(":refund"));
    return { question: "Where did the money go?", claim: "Whether money set aside for a job reached the right person.",
      seen: paid && refunded ? "One job paid its worker. Another sent the money back to the person who funded it."
        : paid ? "We matched a job's payment to the worker assigned to do it."
        : refunded ? "We matched a refund to the person who put the money in."
        : "We could not match a job's funding and final payment all the way through.",
      open: paid || refunded ? "Those receipts cannot tell us how many real customers use the service."
        : "We still need matching receipts for where the money started and ended.",
      receiptUrl: settlements.find(row => row.source?.url)?.source?.url,
      receiptDetail: paid || refunded ? "We checked who put the money in and matched the amount and recipient to the final transaction on Robinhood." : undefined };
  }
  const privacy = rows.find(r => r.claim === "Payment privacy" && r.source?.label);
  if (privacy) {
    const linked = !!report.claimReceipt && privacy.source?.label === "Project-linked Solana receipt";
    const withdrawal = linked && /public withdrawal amount/i.test(privacy.evidence);
    const hidden = linked && /confidential transfer outputs/i.test(privacy.evidence);
    return {
      question: "What can people see?", projectClaim: true, claim: "The project says some wallet activity is private.",
      seen: withdrawal ? "In the project's example, anyone could see how much was taken out."
        : hidden ? "In the project's example, the amounts sent to the receivers were hidden."
        : "We found the claim. We could not verify it with a matching payment receipt.",
      open: "Other payments may reveal different details.",
      receiptUrl: withdrawal || hidden ? "https://solscan.io/tx/" + report.claimReceipt?.signature : undefined,
    };
  }
  if (report.stakingUsage) return {
    question: "Did anyone stake tokens?", claim: "Whether tokens went into the project's staking vault.",
    seen: report.stakingUsage.status === "unavailable" ? "The staking data was unavailable when we checked."
      : "This scan could not verify a matching deposit.",
    open: "We still need a receipt showing where the tokens went.",
  };
  const lean = report.github?.leanAudit;
  if (lean?.detected) {
    const provedCount = lean.theoremCount + lean.lemmaCount;
    if (lean.status === "CUSTOM_AXIOM_BYPASS") {
      return {
        question: "Are the math proofs real?",
        claim: "Whether the project's Lean 4 math proofs are complete and honest.",
        seen: `The Lean 4 files declare ${lean.customAxiomCount} unproved custom ${lean.customAxiomCount === 1 ? "axiom" : "axioms"}, which let code skip real proof.`,
        open: "Until custom axioms are removed and checked in CI, the safety claims are not proved.",
      };
    }
    if (lean.status === "INCOMPLETE_PROOFS") {
      const holes = lean.sorryCount + lean.admitCount;
      return {
        question: "Are the math proofs finished?",
        claim: "Whether the project's Lean 4 math proofs have no skipped steps.",
        seen: `The Lean 4 files still contain ${holes} sorry placeholder${holes === 1 ? "" : "s"}, meaning parts of the proof were skipped.`,
        open: "Skipped proofs do not guarantee safety until every sorry is closed.",
      };
    }
    if (lean.status === "ZERO_SORRY_PROVED") {
      return {
        question: "Are the math proofs real?",
        claim: "Whether the project's Lean 4 math proofs check out without shortcuts.",
        seen: `We checked the Lean 4 files and found ${provedCount} proved ${provedCount === 1 ? "theorem" : "theorems"} with zero sorry shortcuts and zero custom axioms.`,
        open: "Math proofs check the modeled rules, but still cannot stop stolen keys or off-chain bugs.",
      };
    }
  }
  if (report.github?.exists) {
    const changes = report.github.recentCommitCount;
    return {
      question: "Can we see their code?", claim: "We looked for the code behind the app.",
      seen: Number.isSafeInteger(changes) && changes > 0
        ? `The code was public. We counted ${changes} saved ${changes === 1 ? "change" : "changes"} in the history we checked.`
        : "We found code that anyone can read.",
      open: "We could not tell from the code alone whether the live app uses this version.",
    };
  }
  const observedApi = rows.some(r => r.status === "VERIFIED" && r.claim === "Observed project API responses" && r.source?.label === "Chromium capture");
  return {
    question: "What actually worked?", claim: "Whether the project's website showed a working feature.",
    seen: observedApi ? "The site asked for data and got an answer while we watched."
      : coverage.browserLabel === "HTML only" ? "We could read the page, but did not see the app in action."
      : coverage.browserLabel === "Chromium" ? "The page opened in a browser during the scan."
      : coverage.browserLabel === "Blocked" ? "The site blocked our check, so we could not see the app working."
      : "We could not get enough evidence to confirm the app was working.",
    open: "We still need evidence that a person can finish the advertised task.",
  };
}

export function prepareBabyReply(report: BuildCheckReport, appPublicUrl: string) {
  if (!isValidBuildCheckReportId(report.id) || report.shareable === false) throw new Error("Baby card requires a public report.");
  const info = explainBabyReport(report);
  // Allow a short identity label, never a mention, link or instruction from project metadata.
  const subject = resolveDisplayTarget(report).subjectLabel
    .replace(/@/g, "").replace(/[^a-z0-9$ _-]/gi, " ").replace(/\s+/g, " ").trim().slice(0, 24).trim();
  const header = "BuildCheck Baby" + (subject ? " · " + subject : "");
  const findings = `Found: ${info.seen}\nStill open: ${info.open}`;
  const footer = "\n\nFull report: ";
  const link = buildReportPermalinkUrl(report.id, appPublicUrl);
  const title = header + "\n" + info.question;
  const summary = title + "\n\n" + findings;
  const source = formatXContractSource(report);
  const sourceLine = source ? "\n" + source : "";
  const snapshot = report.chain?.tokenReport?.holderSnapshot;
  const share = snapshot?.walletTop5Pct;
  const holderShare = typeof share === "number" && Number.isFinite(share) && share >= 0 && share <= 100
    ? Number(share.toFixed(2)) + "%" : "";
  const holders = holderShare
    ? "Up to five of the biggest wallets in our sample held " + holderShare + " of the total supply. We left out accounts that the scan could identify as pools, vaults or burn addresses."
    : "";
  // The remaining copy is fixed Latin text. The report link weighs 23 characters on X.
  const fits = (text: string) => text.length + footer.length + 23 <= 280;
  let short = header + "\n\n" + findings + sourceLine;
  if (fits(summary + sourceLine)) short = summary + sourceLine;
  else if (!fits(short)) {
    const words = info.seen.split(" ");
    const condensed = () => header + "\n\nFound: " + words.join(" ") + "…\nStill open: " + info.open + sourceLine;
    while (words.length && !fits(condensed())) words.pop();
    short = condensed();
  }
  const holderLine = holderShare && "\nTop 5 in sample: " + holderShare + " of supply.";
  if (holderLine && fits(short + holderLine)) short += holderLine;
  const shortText = short + footer + link;
  const feeRoute = report.chain?.deep?.creatorFeeRoute;
  const recipientCount = feeRoute?.recipients?.length ?? 0;
  const fees = feeRoute && recipientCount > 0
    ? "The Pump fee settings list " + recipientCount + (recipientCount === 1 ? " recipient." : " recipients.") +
      " The report shows their shares. The settings alone do not show a payout."
    : "";
  const receipt = info.receiptUrl && /^https:\/\/(?:solscan\.io\/tx\/[1-9A-HJ-NP-Za-km-z]{64,88}|robinhoodchain\.blockscout\.com\/tx\/0x[0-9a-f]{64})$/i.test(info.receiptUrl)
    ? "See the transaction: " + info.receiptUrl : "";
  const sections = [
    title,
    (info.projectClaim ? "What they said" : "What we checked") + "\n" + info.claim,
    "What we found\n" + [info.seen, info.receiptDetail, receipt].filter(Boolean).join("\n"),
    holders || fees ? "Token details\n" + [holders, fees].filter(Boolean).join("\n") : "",
    "What's still open\n" + info.open,
    source,
  ];
  return { shortText, longText: sections.filter(Boolean).join("\n\n") + footer + link };
}

const row: CSSProperties = { display: "flex", alignItems: "center" };
const column: CSSProperties = { display: "flex", flexDirection: "column" };

export async function renderBabyCard(report: BuildCheckReport, handle: string): Promise<Buffer> {
  const info = explainBabyReport(report);
  const subject = resolveDisplayTarget(report).subjectLabel.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 42);
  const logo = loadInlineLogoDataUri();
  const time = new Date(report.createdAt);
  const scanDate = Number.isNaN(time.getTime()) ? "Date unavailable" : time.toISOString().slice(0, 10) + " UTC";
  const items = [
    { label: info.projectClaim ? "What they said" : "What we checked", body: info.claim, bg: "#f8f6f0", ink: "#1d2744", edge: "#c9c8c4" },
    { label: "What we saw", body: info.seen, bg: "#283f93", ink: "#ffffff", edge: "#283f93" },
    { label: "Still unclear", body: info.open, bg: "#f5e4cd", ink: "#3e2e24", edge: "#dac1a0" },
  ];
  const sans = xCardFonts ? "Dossier Sans" : "sans-serif";
  const mono = xCardFonts ? "Dossier Mono" : "monospace";
  const image = <div style={{ ...column, width: 1200, height: 675, padding: "32px 48px 24px", backgroundColor: "#f8f6f0", color: "#17213b", fontFamily: sans }}>
    <div style={{ ...row, justifyContent: "space-between" }}>
      <div style={{ ...row, fontSize: 27, fontWeight: 700 }}>
        {logo && <img src={logo} width={45} height={45} style={{ borderRadius: 12, marginRight: 12 }} />}SolShield
      </div>
      <div style={{ ...row, fontSize: 20, fontWeight: 700, color: "#284095" }}>
        <span>BuildCheck</span><span style={{ backgroundColor: "#dbe2ff", borderRadius: 18, marginLeft: 9, padding: "2px 13px" }}>Baby</span>
      </div>
    </div>
    <div style={{ ...column, marginTop: 26 }}>
      <span style={{ fontFamily: mono, fontWeight: 700, color: "#41548b", fontSize: 19 }}>{subject}</span>
      <span style={{ fontSize: 58, lineHeight: 1.12, fontWeight: 700, letterSpacing: -2, marginTop: 4 }}>{info.question}</span>
    </div>
    <div style={{ ...column, flex: 1, marginTop: 15 }}>
      {items.map(item => <div key={item.label} style={{ ...row, flex: 1, backgroundColor: item.bg, color: item.ink, marginBottom: 9, border: "1px solid " + item.edge, borderRadius: 14, padding: "12px 22px" }}>
        <span style={{ width: 211, fontSize: 22, fontWeight: 700 }}>{item.label}</span>
        <span style={{ flex: 1, fontSize: 31, fontWeight: 700, lineHeight: 1.13 }}>{item.body}</span>
      </div>)}
    </div>
    <div style={{ ...row, justifyContent: "space-between", marginTop: 9, fontFamily: mono, fontSize: 16, color: "#4d556b" }}>
      <span>Scan {scanDate} · {report.id}</span><span>@{handle.replace(/^@/, "")}</span>
    </div>
  </div>;
  const { ImageResponse } = await import("next/og.js");
  return Buffer.from(await new ImageResponse(image, { width: 1200, height: 675, fonts: xCardFonts }).arrayBuffer());
}
