import bs58 from "bs58";
import { describe, expect, it, vi } from "vitest";
import { decodeFarmRewardReceipt, findFarmRewardReceipt, inspectFarmReward, KAMINO_FARMS } from "../src/lib/buildcheck/farm-reward-receipt";
import * as payoutRule from "../src/lib/buildcheck/verified-reward";
import { parseBuildCheckInput } from "../src/lib/buildcheck/input-parser";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import type { ParsedStakingTransaction } from "../src/lib/buildcheck/staking-usage";
import fixture from "./fixtures/kamino-harvest-mainnet.json";

const { farm, signature } = fixture;
const wallet = "5uUUd2dro7sUBsoAu9Byu1eAQvdNygQRjFgqkRQWYHJJ";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const direct = { target: parseBuildCheckInput(farm.address), chain: null, browser: { stops: [] } } as unknown as BuildCheckReport;
const history = [{ signature, slot: fixture.transaction.slot, err: null, confirmationStatus: "finalized" }];

function mockRpc() {
  return vi.fn(async (method: string, params: unknown[]) => {
    if (method === "getMultipleAccounts") {
      return { result: { context: { slot: fixture.provenance.farmReadContextSlot }, value: (params[0] as string[]).map(key =>
        key === farm.address ? farm.rpcAccount : null) } };
    }
    if (method === "getSignaturesForAddress") return { result: history };
    if (method === "getTransaction") return { result: fixture.transaction };
    throw new Error("Unexpected RPC " + method);
  });
}

describe("Kamino Farms reward receipt", () => {
  it("attributes the real finalized harvest to its credited wallet, preserving amount and precision", async () => {
    const rpc = mockRpc();
    expect(await findFarmRewardReceipt(direct, undefined, rpc)).toEqual({
      signature, slot: 445306754, farm: farm.address, wallet, mint: usdc, amountRaw: "23045016", decimals: 6,
    });
    expect(rpc.mock.calls).toEqual([
      ["getMultipleAccounts", [[farm.address], { encoding: "base64", commitment: "finalized", dataSlice: { offset: 0, length: 104 } }]],
      ["getSignaturesForAddress", [farm.address, { limit: 12, commitment: "finalized" }]],
      ["getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" }]],
    ]);
  });

  const invalid: Array<[string, (tx: ParsedStakingTransaction) => void]> = [
    ["failed transaction", tx => { tx.meta.err = "failed"; }],
    ["a deposit that moves funds into the vault", tx => {
      const harvest = tx.transaction.message.instructions[1];
      const deposit = tx.meta.innerInstructions![0].instructions[0];
      const info = deposit.parsed!.info!;
      const [, , , , , recipient, vault] = harvest.accounts!;
      Object.assign(info, { source: recipient, destination: vault, authority: wallet });
      tx.transaction.message.instructions[1] = { ...deposit, stackHeight: 1 };
      tx.meta.innerInstructions = [];
      tx.meta.preTokenBalances![0].uiTokenAmount.amount = "23045016";
      tx.meta.postTokenBalances![0].uiTokenAmount.amount = "0";
      const vaultBefore = BigInt(tx.meta.preTokenBalances![1].uiTokenAmount.amount);
      tx.meta.postTokenBalances![1].uiTokenAmount.amount = String(vaultBefore + 23_045_016n);
    }],
    ["withdrawal instruction with the same reward mint and transfer", tx => {
      tx.transaction.message.instructions[1].data = bs58.encode(Buffer.alloc(16));
    }],
    ["ordinary SPL transfer beside an unrelated harvest", tx => { tx.meta.innerInstructions![0].index = 0; }],
    ["credit to the fee destination only", tx => {
      tx.meta.innerInstructions![0].instructions[0].parsed!.info!.destination = tx.transaction.message.instructions[1].accounts![7];
      tx.meta.postTokenBalances![0].uiTokenAmount.amount = "0";
      tx.meta.postTokenBalances![2].uiTokenAmount.amount = "23045016";
    }],
    ["wrong farm", tx => { tx.transaction.message.instructions[1].accounts![2] = usdc; }],
    ["unknown program", tx => { tx.transaction.message.instructions[1].programId = usdc; }],
    ["nested transfer detached from the harvest", tx => { tx.meta.innerInstructions![0].instructions[0].stackHeight = 3; }],
    ["missing owner", tx => { tx.meta.postTokenBalances![0].owner = undefined; }],
    ["inconsistent wallet owner", tx => { tx.meta.postTokenBalances![0].owner = farm.address; }],
    ["wrong reward mint", tx => { tx.meta.postTokenBalances![0].mint = farm.address; }],
    ["credit amount mismatch", tx => { tx.meta.postTokenBalances![0].uiTokenAmount.amount = "23045015"; }],
    ["missing source debit", tx => { tx.meta.postTokenBalances![1].uiTokenAmount.amount = tx.meta.preTokenBalances![1].uiTokenAmount.amount; }],
    ["program ID text alone", tx => { tx.transaction.message.instructions = []; }],
    ["zero net credit", tx => { tx.meta.postTokenBalances![0].uiTokenAmount.amount = "0"; }],
  ];
  it.each(invalid)("declines %s", (_, alter) => {
    const tx = structuredClone(fixture.transaction) as ParsedStakingTransaction;
    alter(tx);
    expect(decodeFarmRewardReceipt(tx, farm.address)).toBeUndefined();
  });

  it("uses the payout rule's decision before issuing a receipt", () => {
    const decision = vi.spyOn(payoutRule, "verifiedReward").mockReturnValueOnce(undefined);
    try {
      expect(decodeFarmRewardReceipt(structuredClone(fixture.transaction), farm.address)).toBeUndefined();
      expect(decision).toHaveBeenCalledOnce();
      expect(decision).toHaveBeenCalledWith({
        matchingFinalizedHarvest: true, matchingAccounts: true, matchingAsset: true,
        walletBefore: 0n, walletAfter: 23_045_016n,
        vaultBefore: 33_667_491_190n, vaultAfter: 33_644_446_174n,
        rewardToWallet: 23_045_016n, feesToTreasury: 0n,
      });
    } finally {
      decision.mockRestore();
    }
  });

  it("accounts for a separate treasury transfer without adding it to the payout", () => {
    const tx = structuredClone(fixture.transaction);
    const transfers = tx.meta.innerInstructions[0].instructions;
    const fee = structuredClone(transfers[0]);
    fee.parsed.info.destination = tx.transaction.message.instructions[1].accounts![7];
    fee.parsed.info.tokenAmount.amount = "10";
    transfers.push(fee);
    const balances = tx.meta.postTokenBalances;
    balances[2].uiTokenAmount.amount = "10";
    balances[1].uiTokenAmount.amount = String(BigInt(balances[1].uiTokenAmount.amount) - 10n);
    expect(decodeFarmRewardReceipt(tx, farm.address)?.amountRaw).toBe("23045016");
    balances[1].uiTokenAmount.amount = String(BigInt(balances[1].uiTokenAmount.amount) + 1n);
    expect(decodeFarmRewardReceipt(tx, farm.address)).toBeUndefined();
  });

  it("does not associate a delegated farm with a project just because it paid the project's token", async () => {
    const report = {
      target: parseBuildCheckInput(usdc),
      chain: { mintAddress: usdc, chainFamily: "solana", dexPair: { websites: ["https://project.example"] } },
      browser: { stops: [{ url: "https://project.example", title: "Our staking rewards", textExcerpt: "Rewards paid in USDC",
        outboundSolanaAddresses: [KAMINO_FARMS, farm.address], stakingProgramIds: [KAMINO_FARMS] }] },
    } as unknown as BuildCheckReport;
    const rpc = mockRpc();
    expect(await findFarmRewardReceipt(report, signature, rpc)).toBeUndefined();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it.each([
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ])("skips farm RPC when the website only links its known token mint (%s)", async programId => {
    const report = {
      target: parseBuildCheckInput(usdc),
      chain: { mintAddress: usdc, chainFamily: "solana", tokenReport: { programId }, dexPair: { websites: ["https://project.example"] } },
      browser: { stops: [{ url: "https://project.example", title: "Project staking", textExcerpt: "Stake our token.", outboundSolanaAddresses: [usdc] }] },
    } as unknown as BuildCheckReport;
    const rpc = vi.fn();
    expect(await inspectFarmReward(report, undefined, rpc)).toEqual({ status: "unsupported" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires the owner and discriminator of the farm account", async () => {
    for (const account of [{ ...farm.rpcAccount, owner: usdc }, { ...farm.rpcAccount, data: [Buffer.alloc(104).toString("base64"), "base64"] }]) {
      const rpc = vi.fn().mockResolvedValue({ result: { value: [account] } });
      expect(await findFarmRewardReceipt(direct, signature, rpc)).toBeUndefined();
      expect(rpc).toHaveBeenCalledTimes(1);
    }
  });

  it("distinguishes a recognized farm with empty history from an unsupported account", async () => {
    const emptyHistory = vi.fn()
      .mockResolvedValueOnce({ result: { value: [farm.rpcAccount] } })
      .mockResolvedValueOnce({ result: [] });
    expect(await inspectFarmReward(direct, undefined, emptyHistory)).toEqual({ status: "unverified", farm: farm.address });
    expect(emptyHistory).toHaveBeenCalledTimes(2);

    const missingFarm = vi.fn().mockResolvedValueOnce({ result: { value: [null] } });
    expect(await inspectFarmReward(direct, undefined, missingFarm)).toEqual({ status: "unsupported" });
    expect(missingFarm).toHaveBeenCalledTimes(1);
  });

  it("keeps an unavailable or mismatched finalized transaction distinct from a checked transaction with no reward", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ result: { value: [farm.rpcAccount] } }).mockResolvedValueOnce({ result: null });
    await expect(findFarmRewardReceipt(direct, signature, rpc)).rejects.toThrow("unavailable");
    const mismatch = vi.fn().mockResolvedValueOnce({ result: { value: [farm.rpcAccount] } })
      .mockResolvedValueOnce({ result: history.map(row => ({ ...row, slot: row.slot + 1 })) }).mockResolvedValueOnce({ result: fixture.transaction });
    await expect(findFarmRewardReceipt(direct, undefined, mismatch)).rejects.toThrow("unavailable");
  });
});
