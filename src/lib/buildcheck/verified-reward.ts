import { Buffer } from "node:buffer";
import { verifiedRewardWasm } from "./verified-reward.generated";

export interface RewardEvidence {
  matchingFinalizedHarvest: boolean;
  matchingAccounts: boolean;
  matchingAsset: boolean;
  walletBefore: bigint;
  walletAfter: bigint;
  vaultBefore: bigint;
  vaultAfter: bigint;
  rewardToWallet: bigint;
  feesToTreasury: bigint;
}

const maxU64 = (1n << 64n) - 1n;
const maxU128 = (1n << 128n) - 1n;

function unsigned(value: bigint, max: bigint): boolean {
  return typeof value === "bigint" && value >= 0n && value <= max;
}

type RewardKernel = (
  flags: number,
  walletBefore: bigint, walletAfter: bigint, vaultBefore: bigint, vaultAfter: bigint,
  rewardLow: bigint, rewardHigh: bigint, feeLow: bigint, feeHigh: bigint,
) => bigint;
let kernel: RewardKernel | undefined;

export function verifiedReward(e: RewardEvidence): bigint | undefined {
  // The WebAssembly ABI truncates i64s. Reject out-of-range values before calling it.
  if (!unsigned(e.walletBefore, maxU64) || !unsigned(e.walletAfter, maxU64) ||
      !unsigned(e.vaultBefore, maxU64) || !unsigned(e.vaultAfter, maxU64) ||
      !unsigned(e.rewardToWallet, maxU128) || !unsigned(e.feesToTreasury, maxU128)) return;

  if (!kernel) {
    const module = new WebAssembly.Module(Buffer.from(verifiedRewardWasm, "base64"));
    kernel = new WebAssembly.Instance(module).exports.verified_reward as RewardKernel;
  }
  const flags = (e.matchingFinalizedHarvest === true ? 1 : 0) |
    (e.matchingAccounts === true ? 2 : 0) |
    (e.matchingAsset === true ? 4 : 0);
  const result = kernel(flags, e.walletBefore, e.walletAfter, e.vaultBefore, e.vaultAfter,
    e.rewardToWallet & maxU64, e.rewardToWallet >> 64n,
    e.feesToTreasury & maxU64, e.feesToTreasury >> 64n);
  // Wasm returns i64 as a signed bigint, including valid rewards above i64::MAX.
  if (result !== 0n) return BigInt.asUintN(64, result);
}
