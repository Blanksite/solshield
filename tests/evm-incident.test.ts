import { describe, expect, it } from "vitest";
import { EVM_CHAINS, evmRpcCall } from "../src/lib/evm-security";
import { analyzeEvmIncident, isEvmTxHash, loadEvmIncident, type EvmIncidentReceipt, type EvmIncidentTransaction } from "../src/lib/evm-incident";

const hash = "0x" + "ab".repeat(32);
const blockHash = "0x" + "cd".repeat(32);
const owner = "0x" + "22".repeat(20);
const sender = "0x" + "33".repeat(20);
const recipient = "0x" + "44".repeat(20);
const contract = EVM_CHAINS.base.canonicalTokens.find(token => token.symbol === "USDC")!.address.toLowerCase();
const word = (value: string) => value.replace(/^0x/, "").padStart(64, "0");
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const approval = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const log = (signature: string, from = owner, to = recipient, raw = "f4240") => ({
  address: contract, topics: [signature, "0x" + word(from), "0x" + word(to)], data: "0x" + word(raw),
});
const tx: EvmIncidentTransaction = {
  hash, from: sender, to: contract, input: "0x23b872dd" + word(owner) + word(recipient) + word("f4240"),
  value: "0x0", blockHash,
};
const receipt: EvmIncidentReceipt = {
  transactionHash: hash, blockHash, blockNumber: "0x100", status: "0x1",
  gasUsed: "0x5208", effectiveGasPrice: "0x3b9aca00", logs: [log(transfer), log(approval, owner, sender, "f".repeat(64))],
};
const data = { transaction: tx, receipt, time: 1_700_000_000, decimals: new Map([[contract, 6]]) };

describe("EVM wallet incident evidence", () => {
  it("requires a 32-byte hash and reports receipt transfers and maximum allowances in USDC", () => {
    expect(isEvmTxHash(hash)).toBe(true);
    expect(isEvmTxHash(owner)).toBe(false);
    const report = analyzeEvmIncident(hash, EVM_CHAINS.base, data, owner);
    expect(report).toMatchObject({ network: "base", walletObserved: true, status: "success", slot: 256, fee: "0.000021" });
    expect(report.transfers[0]).toMatchObject({ amount: "1", unit: "USDC", source: owner, destination: recipient, authority: sender, authorityType: "transfer-from" });
    expect(report.approvals[0]).toMatchObject({ action: "allowance", owner, target: sender, unlimited: true });
  });

  it("keeps NFT IDs distinct and does not attribute a transferFrom caller for unmatched calldata", () => {
    const nft = { ...log(transfer), data: "0x", topics: [...log(transfer).topics, "0x" + word("f")] };
    const report = analyzeEvmIncident(hash, EVM_CHAINS.base, {
      ...data, transaction: { ...tx, input: tx.input.slice(0, -1) + "1" },
      receipt: { ...receipt, logs: [log(transfer), nft, { ...log(transfer), removed: true }] },
    }, owner);
    expect(report.transfers).toHaveLength(2);
    expect(report.transfers[0]).toMatchObject({ authorityType: "unknown" });
    expect(report.transfers[1]).toMatchObject({ tokenId: "15", amount: null, authorityType: "unknown" });
  });

  it("distinguishes pending transactions and reverted receipts and leaves the fee separate", () => {
    const transaction = { ...tx, value: "0xde0b6b3a7640000" };
    expect(analyzeEvmIncident(hash, EVM_CHAINS.base, { ...data, transaction }, sender).transfers[0])
      .toMatchObject({ asset: "native", amount: "1" });
    expect(analyzeEvmIncident(hash, EVM_CHAINS.base, { ...data, transaction, receipt: { ...receipt, status: "0x0" } }, sender))
      .toMatchObject({ status: "failed", fee: "0.000021", transfers: [], approvals: [] });
    expect(analyzeEvmIncident(hash, EVM_CHAINS.base, { ...data, transaction: { ...tx, blockHash: null }, receipt: null }, sender))
      .toMatchObject({ status: "pending", fee: null, slot: null, transfers: [] });
  });

  it("rejects mismatched network IDs and conflicting receipt block hashes", async () => {
    const wrongChain = (async () => "0x1") as typeof evmRpcCall;
    await expect(loadEvmIncident(hash, EVM_CHAINS.base, null, wrongChain)).rejects.toThrow();
    const wrongReceipt = (async (_urls: string[], method: string) => {
      if (method === "eth_chainId") return EVM_CHAINS.base.chainIdHex;
      if (method === "eth_getTransactionByHash") return tx;
      if (method === "eth_getTransactionReceipt") return { ...receipt, blockHash: hash };
      throw new Error("Unexpected enrichment request");
    }) as typeof evmRpcCall;
    await expect(loadEvmIncident(hash, EVM_CHAINS.base, null, wrongReceipt)).rejects.toThrow();
  });
});

