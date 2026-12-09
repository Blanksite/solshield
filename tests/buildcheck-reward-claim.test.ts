import { describe, expect, it, vi } from "vitest";
import { extractClaimsReceiptsLedger } from "../src/lib/buildcheck/claims-receipts";
import { parseBuildCheckInput } from "../src/lib/buildcheck/input-parser";
import { projectPublicBuildCheckReport } from "../src/lib/buildcheck/report-store";
import { collectStakingRewardClaim } from "../src/lib/buildcheck/staking-reward-claim";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import fixture from "./fixtures/kamino-harvest-mainnet.json";

const { farm, signature, transaction } = fixture;
const report = {
  target: parseBuildCheckInput(farm.address), browser: { stops: [] },
  chain: { mintAddress: farm.address, chainFamily: "solana", accountOwner: farm.rpcAccount.owner },
  claimsVsProof: [], evidenceVersion: 3, componentScores: { claimAlignment: 0 },
} as unknown as BuildCheckReport;

describe("staking rewards in the public BuildCheck ledger", () => {
  it("preserves a single wallet payout and its exact receipt through public sharing", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ result: { value: [farm.rpcAccount] } })
      .mockResolvedValueOnce({ result: [{ signature, slot: transaction.slot, err: null }] })
      .mockResolvedValueOnce({ result: transaction });
    const claim = await collectStakingRewardClaim(report, 6000, rpc);
    expect(claim?.status).toBe("VERIFIED");
    expect(rpc.mock.calls.map(([method]) => method)).toEqual(["getMultipleAccounts", "getSignaturesForAddress", "getTransaction"]);
    expect(claim?.evidence).toContain("5uUUd2dro7sUBsoAu9Byu1eAQvdNygQRjFgqkRQWYHJJ received 23.045016 USDC");
    const saved = projectPublicBuildCheckReport({ ...report, claimsVsProof: [claim!] });
    expect(extractClaimsReceiptsLedger(saved).items).toEqual([
      expect.objectContaining({ status: "VERIFIED", receipt: claim!.evidence,
        category: "live_product", sourceUrl: "https://solscan.io/tx/" + signature }),
    ]);
    for (const lang of ["id", "nl", "fr"] as const) {
      const translated = buildTechnicalText(lang, claim!.evidence);
      expect(translated).not.toBe(claim!.evidence);
      expect(translated).toContain("23.045016 USDC");
    }
  });

  it("does not look up arbitrary addresses, EVM reports, or old reports on read", async () => {
    const rpc = vi.fn();
    const generic = { ...report, chain: { ...report.chain!, accountOwner: undefined } };
    expect(await collectStakingRewardClaim(generic, 6000, rpc)).toBeUndefined();
    expect(await collectStakingRewardClaim({ ...report, chain: { ...report.chain!, chainFamily: "evm" } }, 6000, rpc)).toBeUndefined();
    expect(extractClaimsReceiptsLedger(projectPublicBuildCheckReport(generic)).items).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("keeps a deposit and a missing reward distinct, and a partial read unavailable", async () => {
    const stakingUsage = { status: "observed", mint: farm.address, tradingObserved: false,
      detail: "Deposit", inspected: 1, receipt: { signature, slot: transaction.slot, action: "stake" } } as const;
    const rpc = vi.fn()
      .mockResolvedValueOnce({ result: { value: [farm.rpcAccount] } })
      .mockResolvedValueOnce({ result: [] });
    const scoped = { ...report, stakingUsage };
    const claim = await collectStakingRewardClaim(scoped, 6000, rpc);
    const items = extractClaimsReceiptsLedger(projectPublicBuildCheckReport({ ...scoped, claimsVsProof: [claim!] })).items;
    expect(items.map(row => row.status)).toEqual(["VERIFIED", "UNVERIFIED"]);
    expect(items[1].receipt).toContain("recent finalized transactions");
    expect(items[1].sourceUrl).toBeUndefined();

    const noScope = await collectStakingRewardClaim(scoped, 6000, vi.fn().mockResolvedValue({ result: { value: [null] } }));
    expect(noScope?.status).toBe("UNVERIFIED");
    expect(noScope?.evidence).toContain("No supported reward farm");
    const failed = await collectStakingRewardClaim(scoped, 6000, vi.fn().mockRejectedValue(new Error("RPC offline")));
    expect(failed?.status).toBe("UNVERIFIED");
    expect(failed?.evidence).toContain("could not finish");
    expect(failed?.source?.url).toBeUndefined();
    const expired = vi.fn();
    expect(await collectStakingRewardClaim(scoped, 0, expired)).toEqual(failed);
    expect(expired).not.toHaveBeenCalled();
  });
});
