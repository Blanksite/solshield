import { Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { describe, expect, it, vi } from "vitest";
import { readDetoxRevokeReceipts } from "../src/lib/detox-revoke-status";
import { EVM_CHAINS, type evmRpcCall } from "../src/lib/evm-security";

const evmTx = (digit: string) => "0x" + digit.repeat(64);
const solTx = (digit: number) => bs58.encode(new Uint8Array(64).fill(digit));

describe("Wallet Detox revoke transaction status", () => {
  it("tracks each EVM transaction independently and requires a receipt matching the hash", async () => {
    const hashes = ["1", "2", "3", "4"].map(evmTx);
    const rpc: typeof evmRpcCall = async <T>(_urls: string[], method: string, params: unknown[]) => {
      if (method === "eth_chainId") return EVM_CHAINS.base.chainIdHex as T;
      const hash = params[0];
      if (hash === hashes[0]) return null;
      return {
        transactionHash: hash === hashes[3] ? hashes[0] : hash,
        blockHash: evmTx("a"),
        status: hash === hashes[2] ? "0x0" : "0x1",
      } as T;
    };
    expect(await readDetoxRevokeReceipts("evm:base", hashes, rpc)).toEqual([
      { hash: hashes[0], status: "pending" },
      { hash: hashes[1], status: "confirmed" },
      { hash: hashes[2], status: "failed" },
      { hash: hashes[3], status: "pending" },
    ]);
  });

  it("leaves an EVM hash pending when the RPC is on a different network", async () => {
    const hash = evmTx("5");
    const rpc: typeof evmRpcCall = async <T>(_urls: string[], method: string) => {
      expect(method).toBe("eth_chainId");
      return EVM_CHAINS.ethereum.chainIdHex as T;
    };
    expect(await readDetoxRevokeReceipts("evm:base", [hash], rpc)).toEqual([{ hash, status: "pending" }]);
  });

  it("waits for a confirmed or finalized Solana status and distinguishes execution errors", async () => {
    const hashes = [1, 2, 3].map(solTx);
    const statuses = vi.spyOn(Connection.prototype, "getSignatureStatuses").mockResolvedValue({
      context: { slot: 2 },
      value: [
        { slot: 1, confirmations: 0, err: null, confirmationStatus: "processed" },
        { slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" },
        { slot: 1, confirmations: null, err: "BlockhashNotFound", confirmationStatus: "finalized" },
      ],
    });
    try {
      expect(await readDetoxRevokeReceipts("sol:devnet", hashes)).toEqual([
        { hash: hashes[0], status: "pending" },
        { hash: hashes[1], status: "confirmed" },
        { hash: hashes[2], status: "failed" },
      ]);
    } finally {
      statuses.mockRestore();
    }
  });
});
