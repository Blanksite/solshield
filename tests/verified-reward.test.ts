import { describe, expect, it } from "vitest";
import { verifiedReward, type RewardEvidence } from "../src/lib/buildcheck/verified-reward";

const valid: RewardEvidence = {
  matchingFinalizedHarvest: true,
  matchingAccounts: true,
  matchingAsset: true,
  walletBefore: 10n,
  walletAfter: 13n,
  vaultBefore: 20n,
  vaultAfter: 15n,
  rewardToWallet: 3n,
  feesToTreasury: 2n,
};

describe("staking payout WebAssembly binding", () => {
  it("reports the net wallet reward, excluding fees", () => {
    expect(verifiedReward(valid)).toBe(3n);
  });

  it.each(["matchingFinalizedHarvest", "matchingAccounts", "matchingAsset"] as const)(
    "rejects matching balances when %s is false",
    flag => expect(verifiedReward({ ...valid, [flag]: false })).toBeUndefined(),
  );

  it("rejects treasury-only payouts and decreasing wallet balances", () => {
    expect(verifiedReward({ ...valid, walletAfter: 10n, rewardToWallet: 0n, feesToTreasury: 5n })).toBeUndefined();
    expect(verifiedReward({ ...valid, walletAfter: 9n })).toBeUndefined();
  });

  it("retains the full unsigned range of a wallet reward across the i64 ABI", () => {
    const max = (1n << 64n) - 1n;
    expect(verifiedReward({
      ...valid, walletBefore: 0n, walletAfter: max, vaultBefore: max, vaultAfter: 0n,
      rewardToWallet: max, feesToTreasury: 0n,
    })).toBe(max);
  });

  it.each(["walletBefore", "walletAfter", "vaultBefore", "vaultAfter"] as const)(
    "rejects out-of-range %s even if its low 64 bits would pass",
    field => {
      const modulus = 1n << 64n;
      for (const offset of [modulus, -modulus]) {
        expect(verifiedReward({ ...valid, [field]: valid[field] + offset })).toBeUndefined();
      }
    },
  );

  it.each(["rewardToWallet", "feesToTreasury"] as const)(
    "does not discard high bits or wrap negative values in %s",
    field => {
      for (const offset of [1n << 64n, 1n << 128n, -(1n << 128n)]) {
        expect(verifiedReward({ ...valid, [field]: valid[field] + offset })).toBeUndefined();
      }
    },
  );
});
