import { describe, expect, it } from "vitest";
import data from "../src/app/wallet-incident/patt-case.json";

describe("Patt incident evidence snapshot", () => {
  it("retains only complete matches to the two reported addresses and the common recipient", () => {
    const events = data.transfers;
    expect(new Set(events.map(e => e.hash)).size).toBe(8);
    expect(new Set(events.map(e => e.from))).toEqual(new Set([data.wallet1, data.wallet2]));
    expect(new Set(events.map(e => e.to))).toEqual(new Set([data.recipient]));
    expect(new Set(events.map(e => e.chainId)).size).toBe(5);
    expect(events.every(e => /^0x[0-9a-f]{64}$/.test(e.hash) && /^[\d]+(?:\.\d+)?$/.test(e.amount))).toBe(true);
    expect(events.map(e => e.time)).toEqual(events.map(e => e.time).sort((a,b) => a-b));
  });
  it("backs every RPC label with a mined block and identifies the verified direct USDG call", () => {
    for (const e of data.transfers.filter(e => e.proof === "rpc")) {
      expect("blockHash" in e && e.blockHash).toMatch(/^0x[0-9a-f]{64}$/);
      expect("slot" in e && Number(e.slot)).toBeGreaterThan(0);
    }
    expect(data.transfers.find(e=>e.asset === "USDG")).toMatchObject({
      proof: "rpc", amount: "393.698295", inputSelector: "0xa9059cbb",
      action: "Direct token transfer", txFrom: data.wallet1,
    });
  });
});
