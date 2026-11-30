import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupRingReceipt } from "../src/lib/rings-receipt";
import { mainnetSignature } from "../src/lib/rings-receipt-input";
import fixtures from "./fixtures/rings-mainnet-receipts.json";

const genesis = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
let endpoint = 0;
function mockRpc(result: unknown, network = genesis) {
  vi.stubEnv("SOLANA_RPC_URL", "https://mock.invalid/" + ++endpoint);
  const fn = vi.fn<typeof fetch>(async (_, init) => {
    const { method, params } = JSON.parse(String(init?.body));
    if (method === "getGenesisHash") return Response.json({ jsonrpc: "2.0", id: 1, result: network });
    expect(method).toBe("getTransaction");
    expect(params[1]).toEqual({ commitment: "finalized", encoding: "base64", maxSupportedTransactionVersion: 1 });
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
function tx(kind: keyof typeof fixtures) {
  return { slot: fixtures[kind].slot, meta: { err: null, fee: 5000 }, transaction: [fixtures[kind].base64, "base64"] };
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("mainnet receipt input", () => {
  const sig = fixtures.transfer.signature;
  it("uses the same signature for raw input and recognized mainnet explorer links", () => {
    for (const input of [sig, " " + sig + " ", "https://explorer.solana.com/tx/" + sig + "?cluster=mainnet-beta",
      "https://solscan.io/tx/" + sig, "https://orbmarkets.io/tx/" + sig]) expect(mainnetSignature(input)).toBe(sig);
  });
  it("rejects wallet addresses, other networks and unrelated links", () => {
    for (const input of ["1".repeat(32), "z".repeat(88), "https://example.org/tx/" + sig,
      "https://explorer.solana.com/tx/" + sig + "?cluster=devnet", "https://solscan.io/account/" + sig]) {
      expect(mainnetSignature(input)).toBeNull();
    }
  });
});

describe("finalized Rings receipts", () => {
  it("keeps the fee separate from a confidential transfer and decodes the exact public withdrawal", async () => {
    for (const kind of ["transfer", "withdrawal"] as const) {
      mockRpc(tx(kind));
      const result = await lookupRingReceipt(fixtures[kind].signature);
      if (!("receipt" in result)) throw new Error("Expected a receipt");
      expect(result.receipt.feeSol).toBe("0.000005");
      expect(result.receipt.slot).toBe(fixtures[kind].slot);
      expect(result.receipt.preview.operation).toBe(kind);
      expect(result.receipt.preview.publicWithdrawalSol).toBe(kind === "withdrawal" ? "0.048" : undefined);
    }
  });
  it("rejects mismatched receipts and missing transaction status", async () => {
    mockRpc(tx("withdrawal"));
    await expect(lookupRingReceipt(fixtures.transfer.signature)).rejects.toThrow("identity mismatch");
    mockRpc({ ...tx("transfer"), meta: { fee: 5000 } });
    await expect(lookupRingReceipt(fixtures.transfer.signature)).rejects.toThrow("Incomplete");
  });
  it("distinguishes an unavailable signature from a failed settlement", async () => {
    mockRpc(null);
    expect(await lookupRingReceipt(fixtures.transfer.signature)).toMatchObject({ status: 404 });
    mockRpc({ ...tx("withdrawal"), meta: { err: { InstructionError: [0, "Custom"] }, fee: 5000 } });
    expect(await lookupRingReceipt(fixtures.withdrawal.signature)).toMatchObject({ status: 422 });
  });
  it("does not query payment history against a different cluster", async () => {
    const fn = mockRpc(null, "devnet");
    await expect(lookupRingReceipt(fixtures.transfer.signature)).rejects.toThrow("Mainnet");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
