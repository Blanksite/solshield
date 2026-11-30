import { describe, expect, it, vi } from "vitest";
import { parseTraceAnchor, runIncidentTrace } from "../src/lib/incident-trace";
import { mamahramonuTrace } from "../src/lib/incident-trace-mamahramonu";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const hash = (seed: string) => "0x" + seed.repeat(64);
const wallet = (seed: string) => "0x" + seed.repeat(40);
const movement: IncidentTransfer = {
  instruction: "log 1", asset: "token", mint: wallet("b"), amount: "100", unit: "USDC",
  source: wallet("a"), destination: wallet("c"), authorityType: "unknown",
};

function receipt(id: string, time: number, slot: number, transfers: IncidentTransfer[]): IncidentReport {
  return {
    network: "base", networkLabel: "Base", explorerBase: "https://basescan.org", nativeSymbol: "ETH",
    signature: hash(id), wallet: null, walletObserved: false, status: "success", slot, time, feePayer: null,
    fee: null, signers: [], transfers, approvals: [], balances: [], notes: [],
  };
}

describe("Trace Further", () => {
  it("requires a full transaction hash and supported EVM network", () => {
    expect(parseTraceAnchor({ hash: wallet("a"), network: "base", direction: "forward", instruction: "log 1" })).toBeNull();
    expect(parseTraceAnchor({ hash: hash("a"), network: "solana", direction: "forward", instruction: "log 1" })).toBeNull();
    expect(parseTraceAnchor({ hash: hash("A"), network: "base", direction: "forward", instruction: "log 1" })?.hash).toBe(hash("a"));
  });

  it("follows the original mint and labels attribution as unconfirmed when funds may be pooled", async () => {
    const receipts = new Map([
      [hash("a"), receipt("a", 2500, 5, [movement])],
      [hash("b"), receipt("b", 2501, 6, [{ ...movement, source: movement.destination, destination: wallet("d") }])],
      [hash("c"), receipt("c", 2502, 7, [{ ...movement, source: movement.destination, destination: wallet("d"), mint: wallet("e") }])],
      [hash("d"), receipt("d", 2500, 5, [{ ...movement, source: movement.destination, destination: wallet("d") }])],
    ]);
    const history = vi.fn(async () => [
      { hash: hash("c"), time: 2502 }, { hash: hash("b"), time: 2501 }, { hash: hash("d"), time: 2500 },
    ]);
    const result = await runIncidentTrace({ network: "base", hash: hash("a"), instruction: "log 1", direction: "forward" }, {
      read: async (_, id) => receipts.get(id) ?? null, history,
    });
    expect(history).toHaveBeenCalledWith("base", movement.destination, 4300);
    expect(result?.paths).toHaveLength(2);
    expect(result?.paths[1].title).toMatch(/attribution unconfirmed/);
    expect(result?.paths[1].steps[1].receipts).toEqual([{ network: "base", hash: hash("b") }]);
  });

  it("searches the sender's earlier incoming transfers and shows the starting receipt if the index is unavailable", async () => {
    const first = receipt("a", 2500, 5, [movement]);
    const inbound = receipt("b", 2490, 4, [{ ...movement, source: wallet("d"), destination: movement.source }]);
    const anchor = { network: "base", hash: hash("a"), instruction: "log 1", direction: "backward" } as const;
    const history = vi.fn(async () => [{ hash: hash("b"), time: 2490 }]);
    const read = async (_: string, id: string) => id === first.signature ? first : inbound;
    const result = await runIncidentTrace(anchor, { read, history });
    expect(history).toHaveBeenCalledWith("base", movement.source, 2500);
    expect(result?.paths[1].steps[0].receipts[0].hash).toBe(hash("b"));
    const partial = await runIncidentTrace(anchor, { read, history: async () => { throw new Error("Index offline"); } });
    expect(partial?.paths).toHaveLength(1);
    expect(partial?.limitations[0]).toContain("Wallet history was unavailable");
  });

  it("reconciles both NEAR Intents payouts and the CCTP mint to the DAI conversion", () => {
    const { paths, context, outcome } = mamahramonuTrace();
    expect(paths.map(path => path.steps.length)).toEqual([3, 3, 3, 1]);
    expect(paths.slice(0, 3).map(path => path.payout)).toEqual([
      { amount: "11,982.317586", asset: "USDC" },
      { amount: "634.834635", asset: "USDC" },
      { amount: "9,804.180397", asset: "USDC" },
    ]);
    expect(outcome).toMatchObject({ amount: "22,421.332618", asset: "DAI", network: "ethereum" });
    const refs = [...paths.flatMap(path => path.steps), ...context!].flatMap(step => step.receipts);
    expect(refs).toHaveLength(16);
    expect(new Set(refs.map(ref => ref.hash)).size).toBe(16);
    expect(refs.every(ref => /^0x[0-9a-f]{64}$/.test(ref.hash))).toBe(true);
  });
});
