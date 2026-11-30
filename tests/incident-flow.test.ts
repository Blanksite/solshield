import { describe, expect, it, vi } from "vitest";
import { followIncidentTransfer } from "../src/lib/incident-flow";
import { incidentAmount, type IncidentReport, type IncidentTransfer } from "../src/lib/wallet-incident";

const incoming: IncidentTransfer = {
  instruction: "1.2", asset: "token", mint: "mint-a", amount: "12.5",
  source: "source", destination: "received-account", destinationOwner: "recipient", authorityType: "unknown",
};
const original: IncidentReport = {
  network: "solana", networkLabel: "Solana mainnet", nativeSymbol: "SOL", explorerBase: "", signature: "anchor",
  wallet: null, walletObserved: false, status: "success", slot: 100, time: null, fee: null, feePayer: null,
  signers: [], transfers: [incoming], approvals: [], balances: [], notes: [],
};
const outgoing = { ...incoming, instruction: "2", source: incoming.destination, destination: "other" };
const row = (slot: number) => ({ signature: "sig-" + slot, slot, err: null });
const receipt = (slot: number, transfers = [outgoing]): IncidentReport =>
  ({ ...original, signature: row(slot).signature, slot, transfers });

describe("fund flow", () => {
  it("follows the receiving account and same asset, excluding failed, duplicate and same-slot entries", async () => {
    const history = vi.fn(async () => [row(105), { ...row(104), err: "failed" }, row(105), row(101), row(100), row(99)]);
    const read = vi.fn(async (sig: string) => sig === "sig-101" ? receipt(101) : receipt(105, [
      { ...outgoing, source: "recipient" }, { ...outgoing, mint: "mint-b" }, { ...outgoing, source: "other" }, outgoing,
    ]));
    const result = await followIncidentTransfer(original, "1.2", history, read);
    expect(history).toHaveBeenCalledWith("received-account", "anchor");
    expect(read.mock.calls).toEqual([["sig-101"], ["sig-105"]]);
    expect(result?.transfers.map(t => [t.slot, t.transfer.instruction])).toEqual([[101, "2"], [105, "2"]]);
    expect(result).toMatchObject({ reviewed: 2, incomplete: 0, olderActivity: false });
  });

  it("bounds reads and preserves partial results when individual receipts are missing or inconsistent", async () => {
    const history = async () => [106, 105, 104, 103, 102, 101].map(row);
    const read = vi.fn(async (sig: string) => {
      if (sig === "sig-106") throw new Error("RPC unavailable");
      if (sig === "sig-105") return null;
      if (sig === "sig-104") return receipt(99);
      if (sig === "sig-103") return { ...receipt(103), status: "failed" as const };
      return { ...receipt(102), notes: ["Partial instruction data."] };
    });
    const result = await followIncidentTransfer(original, "1.2", history, read);
    expect(read).toHaveBeenCalledTimes(5);
    expect(result).toMatchObject({ olderActivity: true, reviewed: 1, incomplete: 5, transfers: [{ signature: "sig-102" }] });
  });

  it("requires a successful Solana root and a traceable transfer before looking up history", async () => {
    const history = vi.fn(async () => []);
    for (const report of [{ ...original, network: "base" as const }, { ...original, status: "failed" as const },
      { ...original, transfers: [{ ...incoming, mint: null }] }, { ...original, transfers: [] }]) {
      expect(await followIncidentTransfer(report, "1.2", history)).toBeNull();
    }
    expect(history).not.toHaveBeenCalled();
    const sol = { ...incoming, asset: "sol" as const, mint: null };
    const solOut = { ...sol, source: sol.destination, destination: "next" };
    const branch = await followIncidentTransfer({ ...original, transfers: [sol] }, "1.2", async () => [row(101)],
      async () => ({ ...receipt(101), transfers: [solOut, { ...solOut, asset: "token" }] }));
    expect(branch?.transfers.map(t => t.transfer)).toEqual([solOut]);
  });

  it("renders reported units and unknown amounts without guessing token precision", () => {
    expect(incidentAmount({ ...incoming, unit: "base units", amount: "1234567890" }, "ETH")).toBe("1234567890 base units");
    expect(incidentAmount({ ...incoming, tokenId: "7", amount: null }, "ETH")).toBe("NFT #7");
    expect(incidentAmount({ ...incoming, amount: null }, "SOL")).toBe("Amount unavailable");
  });
});
