import { afterEach, describe, expect, it, vi } from "vitest";
import type { BuildCheckReport, ClaimInvestigation } from "../src/lib/buildcheck/types";
import { investigableBuildClaims } from "../src/lib/buildcheck/claim-investigation";
import { attachClaimInvestigations, runClaimInvestigation } from "../src/lib/buildcheck/run-claim-investigation";
import { projectPublicBuildCheckReport } from "../src/lib/buildcheck/report-store";
import { checkScannerClaim } from "../src/lib/buildcheck/scanner-functional-check";
import { checkFeeFlowClaim } from "../src/lib/buildcheck/fee-flow-check";

vi.mock("../src/lib/buildcheck/scanner-functional-check", () => ({ checkScannerClaim: vi.fn() }));
vi.mock("../src/lib/buildcheck/fee-flow-check", () => ({ checkFeeFlowClaim: vi.fn() }));

function project(text: string, url = "https://alpha.example/product"): BuildCheckReport {
  return {
    id: "bc_investigate", verdict: "UNPROVEN_HYPE",
    target: { kind: "website", normalizedUrl: "https://alpha.example/", rawInput: "https://alpha.example/" },
    browser: { stops: [{ url, title: "", textExcerpt: text, statusCode: 200 }] }, claimsVsProof: [],
  } as unknown as BuildCheckReport;
}
const statement = "Our token scanner is live. We use 25% of creator fees to buy back and burn our token.";
const result = (claim: ClaimInvestigation["claim"]): ClaimInvestigation =>
  ({ claim, status: "partial", summary: "One step verified.", checkedAt: "2026-12-01T00:00:00Z", steps: [] });
afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

describe("per-claim investigation routing", () => {
  it("attributes two distinct project claims and retains a public source link", () => {
    expect(investigableBuildClaims(project(statement, "https://alpha.example/product?key=secret"))).toMatchObject([
      { kind: "scanner", source: "project-site", url: "https://alpha.example/product" },
      { kind: "fee-flow", feeSharePercent: 25 },
    ]);
  });
  it("ignores roadmap promises, unrelated websites and uncorroborated X posts", () => {
    expect(investigableBuildClaims(project("Our token scanner is coming soon. We plan to buy back and burn using creator fees."))).toEqual([]);
    expect(investigableBuildClaims(project("Want to try a token scanner? We recommend a third-party token scanner."))).toEqual([]);
    expect(investigableBuildClaims(project("A token scanner will be available in December."))).toEqual([]);
    const report = project(statement, "https://dexscreener.com/solana/a");
    report.target = { kind: "x_post", xTweetId: "123", rawInput: "https://x.com/fan/status/123" };
    report.xPost = { tweetId: "123", handle: "fan", textContent: statement } as BuildCheckReport["xPost"];
    expect(investigableBuildClaims(report)).toEqual([]);
  });
  it("retains the stated scope when a matching official account supplies the claim", () => {
    const report = project("");
    report.xPost = { handle: "alpha", textContent: "We buy back tokens using creator fees and burn 10% of supply." } as BuildCheckReport["xPost"];
    report.chain = { deep: { metadata: { twitterUrl: "https://x.com/Alpha" } } } as BuildCheckReport["chain"];
    expect(investigableBuildClaims(report)).toMatchObject([{ kind: "fee-flow", source: "project-post", feeSharePercent: undefined }]);
  });
  it("saves claim outcomes, removes captured page text and restores the checks on a shared report", async () => {
    vi.mocked(checkScannerClaim).mockResolvedValue(result("scanner"));
    vi.mocked(checkFeeFlowClaim).mockResolvedValue(result("fee-flow"));
    const report = project(statement);
    await attachClaimInvestigations(report, { enableScanner: true, timeoutMs: 300 });
    expect(checkScannerClaim).toHaveBeenCalledOnce();
    expect(checkFeeFlowClaim).toHaveBeenCalledOnce();
    expect(investigableBuildClaims(report)[0].text).toBe("Our token scanner is live.");
    const archived = projectPublicBuildCheckReport(report);
    expect(archived.browser.stops[0].textExcerpt).toBe("");
    expect(archived.claimInvestigations).toEqual([result("scanner"), result("fee-flow")]);
    expect(archived.claimsVsProof.map(row => [row.id, row.status])).toEqual([
      ["deep-check:scanner", "MIXED"], ["deep-check:fee-flow", "MIXED"],
    ]);
    expect(JSON.stringify(archived)).not.toContain("Our token scanner is live");
    expect(investigableBuildClaims(archived).map(({kind}) => kind)).toEqual(["scanner", "fee-flow"]);
  });
  it("does not call disabled scanners or run checks without an eligible claim", async () => {
    const report = project("Our token scanner is live.");
    await attachClaimInvestigations(report, { enableScanner: false, timeoutMs: 100 });
    expect(report.claimInvestigations?.[0].status).toBe("unavailable");
    const other = project("We make games.");
    await attachClaimInvestigations(other, { enableScanner: true, timeoutMs: 100 });
    expect(other.claimInvestigations).toBeUndefined();
    expect(checkScannerClaim).not.toHaveBeenCalled();
    expect(checkFeeFlowClaim).not.toHaveBeenCalled();
  });
  it("aborts a slow upstream and reports a source failure without marking a claim false", async () => {
    vi.useFakeTimers();
    vi.mocked(checkScannerClaim).mockImplementation(() => new Promise(() => {}));
    const pending = runClaimInvestigation(project(statement), "scanner", 100);
    await vi.advanceTimersByTimeAsync(300);
    expect(await pending).toMatchObject({ status: "unavailable" });
    expect(vi.mocked(checkScannerClaim).mock.calls[0][1]?.signal?.aborted).toBe(true);
    vi.mocked(checkFeeFlowClaim).mockRejectedValue(new Error("private upstream diagnostic"));
    const failed = await runClaimInvestigation(project(statement), "fee-flow", 100);
    expect(failed.status).toBe("unavailable");
    expect(JSON.stringify(failed)).not.toContain("private upstream diagnostic");
  });
  it("retains completed receipts when later steps time out", async () => {
    vi.useFakeTimers();
    const saved = { ...result("fee-flow"), steps: [{ label: "Payout", detail: "1 SOL", status: "verified" as const }] };
    vi.mocked(checkFeeFlowClaim).mockImplementation((_report, options) => new Promise(resolve => {
      options?.signal?.addEventListener("abort", () => resolve(saved), { once: true });
    }));
    const pending = runClaimInvestigation(project(statement), "fee-flow", 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual(saved);
  });
});
