import { describe, expect, it } from "vitest";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import type { BuildCheckReport, ClaimVsProofRow, StakingUsage } from "../src/lib/buildcheck/types";
import { explainBabyReport } from "../worker/x-baby-card";

const mint = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
const otherMint = "So11111111111111111111111111111111111111112";
const signature = "5gSGhEE7RhF1F1eGP3EDVoBBLMiMbvndzFm6RWY2bD3LGV7BxZMzrom7FYj1WUc8XF8Vui9QZYf5KbQU4JZPi6Hq";
const createdAt = "2026-11-22T18:45:00Z";
const base: BuildCheckReport = {
  ...buildDeterministicBuildCheck({
    id: "bc_1111222233", createdAt, elapsedMs: 300,
    target: { kind: "token_ca", rawInput: mint, mintAddress: mint },
    github: null, domain: null, chain: null, xPost: null,
    browser: { mode: "http-fallback", executableLabel: "HTTP", stops: [], notes: [], totalXhrObserved: 0,
      discoveredGithubRepos: [], discoveredWebsiteUrls: [], discoveredXUrls: [], discoveredSolanaAddresses: [] },
  }),
  inferenceMode: "deterministic-fallback", modelsUsed: [], visionSummary: null,
  privacyAttestation: "Fixture", claimsVsProof: [],
};
// Old reports retained the signature and slot before balance deltas were persisted.
const staking: StakingUsage = { mint, status: "observed", inspected: 3, tradingObserved: true,
  detail: "One deposit found.", receipt: { signature, slot: 42567123, action: "stake" } };
const receiptSource = "Project-linked Solana receipt";

describe("plain-language explanations keep the original evidence limits", () => {
  it("reads an older deposit receipt and keeps reward payments open", () => {
    const { seen, open } = explainBabyReport({ ...base, evidenceVersion: undefined, evidenceCoverage: undefined, stakingUsage: staking });
    expect(seen).toMatch(/one receipt.*staking vault/i);
    expect(open).toMatch(/does not show.*reward/i);
  });

  it.each([
    ["different mint", { ...staking, mint: otherMint }],
    ["missing receipt", { ...staking, receipt: undefined }],
    ["invalid slot", { ...staking, receipt: { ...staking.receipt!, slot: 0 } }],
    ["unverified deposit", { ...staking, status: "unverified" as const }],
  ] as const)("leaves a %s unconfirmed even if trading was observed", (_, stakingUsage) => {
    const { seen, open } = explainBabyReport({ ...base, stakingUsage });
    expect(seen).toMatch(/could not verify a matching deposit/i);
    expect(open).toMatch(/need a receipt/i);
  });

  it("puts a sourced mainnet/devnet contradiction ahead of a separate valid receipt", () => {
    const conflict: ClaimVsProofRow = { claim: "Runs on mainnet", status: "CONTRADICTED",
      evidence: "The project claims mainnet but returned devnet.", source: { label: "Browser JSON response" } };
    const { seen, open, projectClaim } = explainBabyReport({ ...base, stakingUsage: staking, claimsVsProof: [conflict] });
    expect(projectClaim).toBe(true);
    expect(seen).toMatch(/one part.*practice network/i);
    expect(open).toMatch(/matching receipt from the live network/i);
    const generic = explainBabyReport({ ...base, claimsVsProof: [{ ...conflict, source: { label: "Project website" } }] });
    expect(generic.seen).toMatch(/conflicts with the evidence/i);
    expect(generic.seen).not.toMatch(/practice network/i);
  });

  it.each([
    ["public withdrawal amount", true, receiptSource, /anyone could see how much was taken out/i],
    ["confidential transfer outputs", true, receiptSource, /amounts sent to the receivers were hidden/i],
    ["public withdrawal amount", false, receiptSource, /could not verify/i],
    ["confidential transfer outputs", true, "Project website", /could not verify/i],
    ["a transaction with an unknown instruction", true, receiptSource, /could not verify/i],
  ] as const)("limits '%s' to a matching example (receipt %s, source %s)", (evidence, linked, label, expected) => {
    const { seen, open } = explainBabyReport({ ...base,
      claimReceipt: linked ? { signature, slot: 42567123 } : undefined,
      claimsVsProof: [{ claim: "Payment privacy", status: linked ? "MIXED" : "UNVERIFIED", evidence, source: { label } }],
    });
    expect(seen).toMatch(expected);
    expect(open).toMatch(/other payments may reveal different details/i);
  });

  it("requires sourced settlement rows for both the worker payment and the refund", () => {
    const escrowUsage: NonNullable<BuildCheckReport["escrowUsage"]> = { chainId: 4663, projectConfig: "fixture", asset: "fixture",
      checkedAt: createdAt, logsSampled: 2, status: "observed", jobs: [] };
    const release: ClaimVsProofRow = { id: "escrow:4663:1:release", claim: "Worker payment", status: "VERIFIED",
      evidence: "Matched to a funded job.", source: { chain: "Robinhood mainnet", label: "Settlement transaction" } };
    const refund: ClaimVsProofRow = { ...release, id: "escrow:4663:2:refund", claim: "Refund" };
    const explain = (claimsVsProof: ClaimVsProofRow[]) => explainBabyReport({ ...base, escrowUsage, claimsVsProof });
    const both = explain([release, refund]);
    expect(both.seen).toMatch(/paid its worker.*sent the money back/i);
    expect(both.open).toMatch(/cannot tell us how many real customers/i);
    expect(explain([release, { ...refund, status: "MIXED" }]).seen).toMatch(/payment to the worker assigned/i);
    const incomplete = explain([{ ...release, status: "UNVERIFIED" }, { ...refund, source: { chain: "Robinhood testnet", label: "Settlement transaction" } }]);
    expect(incomplete.seen).toMatch(/could not match/i);
    expect(incomplete.open).toMatch(/need matching receipts/i);
  });
});
