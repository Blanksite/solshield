import { describe, expect, it, vi } from "vitest";
import * as evmIncident from "../src/lib/evm-incident";
import { runUniversalTxAutopsy } from "../src/lib/tx-autopsy";
import { EVM_CHAINS, evmRpcCall, type EvmChainConfig } from "../src/lib/evm-security";
import { receiptTokenMetadata } from "../src/lib/incident-token-metadata";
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
const data = { transaction: tx, receipt, time: 1_700_000_000, tokens: new Map([[contract, { decimals: 6 }]]) };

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


const cyc = "0x5845684b49aef79a5c0f887f50401c247dca7ac6";
const cycBlock = "0x" + (137_000_360).toString(16);
const nftContract = "0x" + "66".repeat(20);
const rawCyc = 120000000000000n;
const symbolSelector = "0x95d89b41";
const nameSelector = "0x06fdde03";
const decimalsSelector = "0x313ce567";
const cycLog = { ...log(transfer, owner, recipient, rawCyc.toString(16)), address: cyc };

function abiText(value: string) {
  const bytes = Buffer.from(value);
  return "0x" + word("20") + word(bytes.length.toString(16)) + bytes.toString("hex").padEnd(Math.ceil(bytes.length / 32) * 64, "0");
}

function cycMetadata(selector: string) {
  if (selector === decimalsSelector) return "0x" + word("12");
  if (selector === symbolSelector) return abiText("CYC");
  if (selector === nameSelector) return abiText("Cycle Network Token");
  return null;
}

type MetadataRead = { endpoint: string; address: string; selector: string; at: unknown };

function mockReceiptRpc(
  metadata: (call: MetadataRead) => string | null,
  { chain = EVM_CHAINS.bsc, logs = [cycLog], alternateChain = chain.chainIdHex, alternateHash = blockHash }:
    { chain?: EvmChainConfig; logs?: unknown[]; alternateChain?: string; alternateHash?: string } = {},
) {
  const [primary] = chain.rpcUrls;
  const calls: MetadataRead[] = [];
  const rpc = (async ([endpoint]: string[], method: string, params: unknown[]) => {
    switch (method) {
      case "eth_chainId": return endpoint === primary ? chain.chainIdHex : alternateChain;
      case "eth_getTransactionByHash": return tx;
      case "eth_getTransactionReceipt": return { ...receipt, blockNumber: cycBlock, logs };
      case "eth_getBlockByHash": return { hash: blockHash, number: cycBlock, timestamp: "0x123" };
      case "eth_getBlockByNumber": return { hash: endpoint === primary ? blockHash : alternateHash, number: cycBlock, timestamp: "0x123" };
      case "eth_call": {
        const { to, data } = params[0] as { to: string; data: string };
        const call = { endpoint, address: to.toLowerCase(), selector: data, at: params[1] };
        calls.push(call);
        return metadata(call);
      }
      default: throw new Error("Unexpected receipt RPC method " + method);
    }
  }) as typeof evmRpcCall;
  return { calls, chain, rpc };
}

function readTokenReceipt(...args: Parameters<typeof mockReceiptRpc>) {
  const { calls, chain, rpc } = mockReceiptRpc(...args);
  return { calls, report: loadEvmIncident(hash, chain, owner, rpc) };
}

function atReceiptBlock(at: unknown) {
  return at === cycBlock || (at !== null && typeof at === "object" && "blockHash" in at && at.blockHash === blockHash);
}

describe("receipt token metadata", () => {
  it("retains only block-specific historical metadata across repeated lookups", async () => {
    let archiveAvailable = false;
    const { rpc, calls, chain } = mockReceiptRpc(call =>
      call.at === "latest" || archiveAvailable ? cycMetadata(call.selector) : null);
    const read = (hash: string) => receiptTokenMetadata([cyc], chain, chain.rpcUrls[0],
      { blockNumber: cycBlock, blockHash: hash }, rpc, Date.now() + 5000);
    expect((await read(blockHash)).get(cyc)).toMatchObject({ currentDecimals: 18 });
    archiveAvailable = true;
    expect((await read(blockHash)).get(cyc)).toMatchObject({ decimals: 18, name: "Cycle Network Token" });
    calls.length = 0;
    archiveAvailable = false;
    expect((await read(blockHash)).get(cyc)).toMatchObject({ decimals: 18, symbol: "CYC" });
    expect(calls).toHaveLength(0);
    const other = await read("0x" + "ef".repeat(32));
    expect(other.get(cyc)?.decimals).toBeUndefined();
    expect(other.get(cyc)?.currentDecimals).toBe(18);
  });

  it("scales both CYC transfers exactly with one lookup per field and skips NFT emitters", async () => {
    const nft = { ...log(transfer), address: nftContract, data: "0x", topics: [...log(transfer).topics, "0x" + word("f")] };
    const { report, calls } = readTokenReceipt(call => atReceiptBlock(call.at) ? cycMetadata(call.selector) : null, { logs: [cycLog, cycLog, nft] });
    const transfers = (await report)?.transfers;
    expect(transfers).toHaveLength(3);
    for (const row of transfers!.slice(0, 2)) {
      expect(row).toMatchObject({ amount: "0.00012", unit: "CYC", tokenName: "Cycle Network Token" });
    }
    expect(transfers![2]).toMatchObject({ tokenId: "15", amount: null });
    expect(calls.every(call => call.address === cyc && atReceiptBlock(call.at))).toBe(true);
    expect(calls.map(call => call.selector).sort()).toEqual([decimalsSelector, nameSelector, symbolSelector].sort());
  });

  it("prioritizes the selected wallet across at most five distinct token contracts", async () => {
    const unrelated = Array.from({ length: 6 }, (_, i) => ({
      ...log(transfer, sender, recipient), address: "0x" + String(i + 1).padStart(40, "0"),
    }));
    const logs = [unrelated[0], ...unrelated, cycLog];
    const { report, calls } = readTokenReceipt(call => cycMetadata(call.selector), { logs });
    const transfers = (await report)?.transfers;
    expect(transfers).toHaveLength(logs.length);
    expect(transfers?.at(-1)).toMatchObject({ mint: cyc, amount: "0.00012", unit: "CYC" });
    const expected = [cyc, ...unrelated.slice(0, 4).map(row => row.address)].sort();
    expect([...new Set(calls.map(call => call.address))].sort()).toEqual(expected);
    expect(calls).toHaveLength(5 * 3);
    expect(transfers?.find(row => row.mint === unrelated[4].address)?.unit).toBe("base units");
  });

  it("uses the receipt's token metadata in bare-hash autopsy", async () => {
    const { rpc } = mockReceiptRpc(call => atReceiptBlock(call.at) ? cycMetadata(call.selector) : null);
    const receiptRpc = vi.spyOn(evmIncident, "receiptRpc").mockImplementation(rpc);
    try {
      const autopsy = await runUniversalTxAutopsy(hash, { scanWalletEip7702: false });
      expect(autopsy?.network).toBe("bsc");
      expect(autopsy?.incident.transfers[0]).toMatchObject({
        amount: "0.00012", unit: "CYC", tokenName: "Cycle Network Token", tokenMetadataBlock: "receipt",
      });
      expect(autopsy?.keyTransfers[0].amount).toContain("0.00012 CYC");
    } finally {
      receiptRpc.mockRestore();
    }
  });

  it("keeps a valid bytes32 symbol and discards unsafe metadata while preserving the amount", async () => {
    const bytes32Symbol = "0x" + Buffer.from("CYC").toString("hex").padEnd(64, "0");
    const { report } = readTokenReceipt(call => {
      if (call.selector === nameSelector) return abiText("Open <wallet>");
      if (call.selector === symbolSelector) return bytes32Symbol;
      return cycMetadata(call.selector);
    });
    const row = (await report)?.transfers[0];
    expect(row).toMatchObject({ rawAmount: String(rawCyc), amount: "0.00012", unit: "CYC", tokenMetadataBlock: "receipt" });
    expect(row?.tokenName).toBeUndefined();
  });

  it("treats zero as a valid precision", async () => {
    const { report } = readTokenReceipt(call =>
      call.selector === decimalsSelector ? "0x" + word("0") : cycMetadata(call.selector));
    expect((await report)?.transfers[0]).toMatchObject({ amount: String(rawCyc), unit: "CYC" });
  });

  it.each(["0x12", "0x" + word("100")])("retains raw units when decimals() returns invalid ABI data %s", async invalid => {
    const { report } = readTokenReceipt(call =>
      call.selector === decimalsSelector ? invalid : cycMetadata(call.selector));
    const row = (await report)?.transfers[0];
    expect(row).toMatchObject({ amount: String(rawCyc), unit: "base units" });
    expect(row?.currentTokenAmount).toBeUndefined();
  });

  it("keeps receipt evidence raw when only the current metadata is available", async () => {
    const { report } = readTokenReceipt(call => call.at === "latest" ? cycMetadata(call.selector) : null);
    expect((await report)?.transfers[0]).toMatchObject({
      amount: String(rawCyc), unit: "base units", currentTokenAmount: "0.00012", tokenMetadataBlock: "latest",
    });
  });

  it("preserves the transfer when no metadata is available", async () => {
    const { report } = readTokenReceipt(() => null);
    const row = (await report)?.transfers[0];
    expect(row).toMatchObject({ amount: String(rawCyc), unit: "base units", mint: cyc });
    expect(row?.currentTokenAmount).toBeUndefined();
  });

  it.each([
    { alternateChain: "0x1", alternateHash: blockHash },
    { alternateChain: EVM_CHAINS.base.chainIdHex, alternateHash: hash },
  ])("rejects an alternate provider whose chain or receipt block differs", async proof => {
    const [, alternate] = EVM_CHAINS.base.rpcUrls;
    const { report, calls } = readTokenReceipt(call =>
      call.endpoint === alternate && atReceiptBlock(call.at) ? cycMetadata(call.selector) : null, { chain: EVM_CHAINS.base, ...proof });
    expect((await report)?.transfers[0]).toMatchObject({ amount: String(rawCyc), unit: "base units" });
    expect(calls.filter(call => call.endpoint === alternate && atReceiptBlock(call.at))).toHaveLength(0);
  });

  it("reads historical metadata from the matching alternate provider before using latest", async () => {
    const [, alternate] = EVM_CHAINS.base.rpcUrls;
    const { report, calls } = readTokenReceipt(call =>
      call.endpoint === alternate && atReceiptBlock(call.at) ? cycMetadata(call.selector) : null, { chain: EVM_CHAINS.base });
    expect((await report)?.transfers[0]).toMatchObject({ amount: "0.00012", unit: "CYC" });
    expect(calls.some(call => call.at === "latest")).toBe(false);
  });
});
