import { describe, expect, it } from "vitest";
import { decideAgentOrder } from "../src/lib/agent-firewall";

// Mirrors the theorems in formal/SolShield/AgentFirewall.lean at the boundaries.
describe("agent firewall decision", () => {
  const scores = [0, 34, 35, 74, 75, 100];
  it("matches the Lean model", () => {
    for (const blockers of [0, 1]) for (const warnings of [0, 1])
      for (const contractRisk of scores) for (const promptScore of scores) for (const domainRisk of scores) {
        const top = Math.max(contractRisk, promptScore, domainRisk);
        const expected = blockers || top >= 75 ? "BLOCK" : warnings || top >= 35 ? "WARN" : "ALLOW";
        expect(decideAgentOrder({ blockers, warnings, contractRisk, promptScore, domainRisk }).decision).toBe(expected);
      }
  });
});
