import { lookupRingReceipt } from "../rings-receipt";
import { mainnetSignature } from "../rings-receipt-input";
import { isAccessLimitedBrowserStop, selectProjectBrowserStop } from "./evidence";
import type { BuildCheckReport } from "./types";

export function privacyExampleSignatures(links: Array<{ label: string; href: string }>): string[] {
  return Array.from(new Set(links.flatMap(link => {
    if (!/\b(?:private|shielded|confidential|rings)\s+(?:transfer|payment|deposit|withdrawal)\b/i.test(link.label)) return [];
    const signature = link.href.startsWith("https://") && mainnetSignature(link.href);
    return signature ? [signature] : [];
  }))).slice(0, 2);
}

export async function attachPrivacyReceipt(report: BuildCheckReport, lookup = lookupRingReceipt) {
  const row = report.claimsVsProof.find(item => item.claim === "Payment privacy" && item.source?.label === "Project website");
  const hostname = report.domain?.hostname ?? report.target.hostname;
  if (!row || !hostname) return;
  const page = selectProjectBrowserStop(report.browser, hostname);
  if (!page || isAccessLimitedBrowserStop(page)) return;
  for (const signature of (page.privacyExampleSignatures ?? []).slice(0, 2)) {
    if (mainnetSignature(signature) !== signature) continue;
    const result = await lookup(signature).catch(() => null);
    if (!result || !("receipt" in result) || result.receipt.signature !== signature) continue;
    const { preview, slot } = result.receipt;
    if (preview.operation !== "transfer" && preview.operation !== "withdrawal") continue;
    report.claimReceipt = { signature, slot };
    const observed = preview.operation === "withdrawal" ? "a public withdrawal amount" : "confidential transfer outputs";
    row.evidence = row.evidence.split(". ")[0] + ". Its linked mainnet example shows " + observed + " at slot " + slot + ".";
    row.status = "MIXED";
    row.source = { label: "Project-linked Solana receipt", chain: "Solana mainnet" };
    return;
  }
}
