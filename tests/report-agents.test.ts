import { describe, expect, it, vi } from "vitest";
import { reviewClaim, reviewIncident } from "../src/lib/report-agent-evidence";
import { localPlan, parseAgentRequest, type AgentRequest } from "../src/lib/report-agent";
import { planReview } from "../src/lib/report-agent-plan";
import type { IncidentReport } from "../src/lib/wallet-incident";

const receipt: IncidentReport = {
  status: "success", network: "solana", networkLabel: "Solana", explorerBase: "", nativeSymbol: "SOL", signature: "local-receipt",
  wallet: "owner", walletObserved: true, slot: 1, time: null, fee: "0.000005", feePayer: "payer",
  signers: ["payer"], notes: [], balances: [], approvals: [],
  transfers: [{ instruction: "2.1", asset: "token", mint: "mint", amount: "16", source: "account",
    sourceOwner: "owner", destination: "destination", authority: "delegate", authorityType: "delegate" }],
};
const request: AgentRequest = { agent: "claim", focus: "assets", available: ["movement", "coverage"], signals: ["partial"] };
describe("report agents", () => {
  it("requests an unsigned payload for a link-only review", () => {
    const brief = reviewClaim({ status: "link-only", note: "", warnings: [] });
    expect(brief.next).toContain("unsigned");
    expect(brief.findings.find(f => f.check === "permission")?.details[0]).toContain("could not be verified");
  });
  it("gives a flagged domain priority even when there is no transaction", () => {
    const brief = reviewClaim({ status: "link-only", domain: { hostname: "example.test", status: "SUSPICIOUS", closestVerifiedBrand: null }, warnings: [], note: "" });
    expect(brief.next).toContain("confirm the claim domain");
  });
  it("preserves separate evidence for an EVM approval, movement and wallet perspective", () => {
    const brief = reviewClaim({ status: "partial", note: "", warnings: [], wallet: "account", perspective: "example",
      evm: { events: ["Approval for spender · 10 tokens", "Outgoing 3 tokens"] } });
    expect(brief.signals).toEqual(expect.arrayContaining(["partial", "example-wallet", "permission-change", "outgoing"]));
    expect(brief.findings.find(f => f.check === "movement")?.details).toEqual(["Outgoing 3 tokens"]);
  });
  it("keeps simulated EVM request warnings distinct from executed effects", () => {
    const brief = reviewClaim({ status: "unverified", note: "", warnings: ["Request attaches 1 ETH"] });
    expect(brief.findings.find(f => f.check === "request")?.details[0]).toContain("1 ETH");
    expect(brief.signals).not.toContain("outgoing");
  });
  it("identifies delegated transfers even if no approval was recorded in this receipt", () => {
    const brief = reviewIncident(receipt);
    expect(brief.signals).toContain("delegate-used");
    expect(brief.findings.find(f => f.check === "movement")?.details[0]).toContain("16 tokens");
    expect(brief.findings.find(f => f.check === "permission")?.details[0]).toContain("Earlier approvals");
  });
  it.each(["failed", "pending", "metadata-unavailable"] as const)("suppresses movement inferred from a %s receipt", status => {
    const brief = reviewIncident({ ...receipt, status });
    expect(brief.findings.some(f => f.check === "movement")).toBe(false);
    expect(brief.findings.find(f => f.check === "fee")?.details[0]).toContain("0.000005");
  });
  it("respects the wallet perspective and preserves zero allowances", () => {
    const absent = reviewIncident({ ...receipt, wallet: "absent", walletObserved: false });
    expect(absent.findings.some(f => f.check === "movement")).toBe(false);
    const brief = reviewIncident({ ...receipt, approvals: [{ account: "a", owner: "owner", action: "allowance", amount: "0", instruction: "log 0" }] });
    expect(brief.findings.find(f => f.check === "permission")?.details[0]).toContain("0 tokens");
  });
  it("rejects private input and cross-agent fields", () => {
    expect(parseAgentRequest({ ...request, signature: receipt.signature })).toBeNull();
    expect(parseAgentRequest({ ...request, signals: ["wallet-address"] })).toBeNull();
    expect(parseAgentRequest({ ...request, available: ["coverage", "authority"] })).toBeNull();
    expect(parseAgentRequest(request)).toBeTruthy();
  });
  it("accepts a grounded plan and falls back on omitted checks or network failure", async () => {
    const fetchPlan = (order: string[]) => vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ order }) } }] }));
    expect(await planReview(request, "test", fetchPlan(["coverage", "movement"]))).toEqual({ source: "venice", order: ["coverage", "movement"] });
    expect(await planReview(request, "test", fetchPlan(["coverage"]))).toEqual(localPlan(request));
    expect(await planReview(request, "test", vi.fn(async () => { throw new Error(); }))).toEqual(localPlan(request));
  });
});
