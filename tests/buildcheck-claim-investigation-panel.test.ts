import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaimInvestigationPanel } from "../src/components/buildcheck/ClaimInvestigationPanel";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";
import type { BuildCheckReport, ClaimInvestigation, InvestigationSubject } from "../src/lib/buildcheck/types";

const subject: InvestigationSubject = { kind: "scanner", source: "project-site", url: "https://example.org/product" };
const check: ClaimInvestigation = {
  claim: "scanner", status: "partial", summary: "A recorded check", checkedAt: "2026-12-06T06:01:00Z",
  steps: [
    { label: "USDC report", status: "verified", detail: "First comparison", url: "https://example.org/usdc" },
    { label: "Wrapped SOL report", status: "unavailable", detail: "Still missing", url: "javascript:void(0)" },
  ],
};

function render(overrides: Partial<BuildCheckReport>) {
  const report = { id: "fixture", target: { kind: "website", normalizedUrl: "https://example.org/" }, ...overrides } as BuildCheckReport;
  return renderToStaticMarkup(createElement(ClaimInvestigationPanel, { report }));
}

describe("claim-specific checks in the report", () => {
  it("adds actions only for supported claims with an accessible saved report", () => {
    expect(render({})).toBe("");
    expect(render({ investigationSubjects: [subject], shareable: false })).toBe("");
    const html = render({ investigationSubjects: [subject] });
    expect(html).toContain("Test the scanner");
    expect(html).toContain(subject.url);
    expect(html).not.toContain("Trace creator fees");
  });

  it("displays archived results and scoped links regardless of whether the report can be rechecked", () => {
    const html = render({ investigationSubjects: [subject], claimInvestigations: [check] });
    expect(html).toContain("Recheck this claim");
    expect(html).toContain("A recorded check");
    expect(html).toContain("Still missing");
    expect(html).toContain("https://example.org/usdc");
    expect(html).not.toContain("javascript:");
    const readOnly = render({ claimInvestigations: [check], shareable: false });
    expect(readOnly).toContain("A recorded check");
    expect(readOnly).not.toContain("<button");
  });

  it.each(["id", "nl", "fr"] as const)("translates check controls, generated evidence and scope in %s", lang => {
    for (const en of ["Trace creator fees", "Recheck this claim", "Evidence unavailable", "Reopen USDC report",
      "One fee-funded purchase and burn is verified. The project's overall fee allocation remains unverified."]) {
      expect(buildTechnicalText(lang, en)).not.toBe(en);
    }
    const en = "The project uses 65% of fees to buy back and burn its token.";
    expect(buildTechnicalText(lang, en)).not.toBe(en);
    expect(buildTechnicalText(lang, en)).toContain("65");
  });
});
