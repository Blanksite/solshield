import { describe, expect, it, vi } from "vitest";
import { discoverIncident, type Lead } from "../src/lib/incident-investigation";
import { receiptTransfers } from "../src/lib/incident-receipt-scope";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const first = "0x" + "a".repeat(40);
const second = "0x" + "b".repeat(40);
const third = "0x" + "c".repeat(40);
const hash = "0x" + "1".repeat(64);
const otherHash = "0x" + "2".repeat(64);
const post = "https://x.com/example/status/2125205138260516919?s=20";
const time = 1795515664;
const sample = { network: "robinhood" as const, time, signature: hash, other: second };
const empty = async () => ({ items: [], unsupported: false });

describe("incident intake", () => {
  it.each(["2126714566562513263", "2126625492183007344"])("offers the saved MamahRamonu investigation for post %s when the post is unavailable", async id => {
    const result = await discoverIncident(`https://x.com/MamahRamonu/status/${id}`, null, "", { post: async () => "", history: empty });
    expect(result.savedCase).toBe("/wallet-incident?example=mamahramonu");
  });
  it("extracts distinct addresses from a status, prioritizes exact pairs and omits later activity", async () => {
    const history = vi.fn(async () => ({ items: [sample, { ...sample, other: third, signature: otherHash }, { ...sample, signature: "later", time: time + 86400 }], unsupported: false }));
    const result = await discoverIncident(post, null, "", { post: async () => [first, second, first].join("\n"), history });
    expect(history).toHaveBeenCalledTimes(2);
    expect(result.addresses).toEqual([first, second]);
    expect(result.leads.map(x => x.signature)).toEqual([hash, otherHash]);
  });
  it("returns wallet candidates with their provider timestamps and reports the six-result limit", async () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      network: "base" as const,
      signature: "0x" + i.toString(16).padStart(64, "0"),
      time: 1_700_000_000 + i,
    }));
    const history = async () => ({ items, unsupported: false });
    const result = await discoverIncident(first, null, "", { post: async () => "", history });
    expect(result.leads).toEqual(items.slice(1).reverse().map(row => ({ ...row, origin: "history" })));
    expect(result.notes).toContain("This search returns the first six transaction candidates.");
  });
  it.each([0, -1, NaN, 1.5, 1_700_000_000_000])("omits unusable provider time %s without losing the candidate", async invalidTime => {
    const history = async () => ({ items: [{ ...sample, time: invalidTime }], unsupported: false });
    const result = await discoverIncident(first, null, "", { post: async () => "", history });
    expect(result.leads).toEqual([{ signature: hash, network: "robinhood", origin: "history" }]);
  });
  it("keeps saved-case candidates undated when live history has no matches", async () => {
    const result = await discoverIncident("https://x.com/patt_wtf/status/2125205138260516918", null, "", {
      post: async () => "", history: empty,
    });
    expect(result.leads.length).toBeGreaterThan(0);
    for (const lead of result.leads) expect(lead).not.toHaveProperty("time");
  });
  it("asks for a public lead when text is missing and can continue with a user-provided explorer receipt", async () => {
    const sources = { post: async () => { throw new Error("unavailable"); }, history: empty };
    expect((await discoverIncident(post, null, "", sources)).leads).toHaveLength(0);
    const result = await discoverIncident(post, null, "https://arbiscan.io/tx/" + hash, sources);
    expect(result.leads).toEqual([{ network: "arbitrum", signature: hash, origin: "provided" }]);
  });
  it("accepts raw wallets, prompts for a network for ambiguous EVM hashes, and ignores lookalike URL hosts", async () => {
    const sources = { post: async () => "https://evil.test/tx/" + hash, history: vi.fn(empty) };
    await discoverIncident(first, null, "", sources);
    expect(sources.history).toHaveBeenCalledWith(first, null, null);
    expect((await discoverIncident(hash, null, "", sources)).needsNetwork).toBe(true);
    expect((await discoverIncident(hash, "base", "", sources)).leads[0].network).toBe("base");
    expect((await discoverIncident(post, null, "", sources)).leads).toHaveLength(0);
    await expect(discoverIncident("https://x.com.example.org/a/status/12345678901", null, "", sources)).rejects.toThrow();
  });
  it("handles Solana signatures and image-only posts", async () => {
    const sig = "tHfcLida5ktnWpd6yhQnEkP3KW61SBSoDChsxcEp7Gi9CPpZSERP3kGumttu1aJbqcFz4F3y9M8Xg1x8N2onZUf";
    const sources = { post: async () => "Screenshot https://t.co/abcd", history: empty };
    expect((await discoverIncident(sig, null, "", sources)).leads[0].network).toBe("solana");
    expect((await discoverIncident(post, null, "", sources)).notes.join(" ")).toContain("image");
  });
  it("only draws matching successful transfers and rejects different receipt identities", () => {
    const transfer: IncidentTransfer = { asset: "native", source: first, destination: second, authorityType: "owner", amount: "1", mint: null, instruction: "value" };
    const report = { network: "base", status: "success", signature: hash, transfers: [transfer, { ...transfer, destination: third }] } as IncidentReport;
    const lead: Lead = { network: "base", signature: hash, origin: "history" };
    expect(receiptTransfers(report, lead, [first, second])).toEqual([transfer]);
    expect(receiptTransfers(report, lead, [first])).toHaveLength(2);
    expect(receiptTransfers(report, { ...lead, signature: otherHash }, [first])).toEqual([]);
    expect(receiptTransfers({ ...report, status: "failed" }, lead, [first])).toEqual([]);
  });
});
