import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attestIncidentReceipt } from "../src/lib/incident-share-proof";
import { caseFromAttestedReceipts, getSharedIncidentReport, saveSharedIncidentReport } from "../src/lib/incident-share-store";
import type { IncidentReport } from "../src/lib/wallet-incident";

const sender = "0x" + "1".repeat(40);
const receiver = "0x" + "2".repeat(40);
const signature = "0x" + "3".repeat(64);
const report: IncidentReport = {
  network: "bsc", networkLabel: "BNB Smart Chain", explorerBase: "https://bscscan.com", nativeSymbol: "BNB",
  signature, wallet: null, walletObserved: false, status: "success", slot: 100, time: 1700000000,
  feePayer: sender, fee: "0.0002", signers: [sender],
  transfers: [{ instruction: "log 5", asset: "token", amount: "12345678901234567890123", unit: "base units",
    mint: "0x" + "4".repeat(40), source: sender, destination: receiver, authorityType: "unknown" }],
  approvals: [{ instruction: "log 4", action: "allowance", account: sender, owner: receiver }],
  balances: [], notes: ["Receipt coverage only."],
};
function signed(doc = report) { return JSON.parse(JSON.stringify(attestIncidentReceipt(doc))) as IncidentReport; }
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "solshield-share-"));
  vi.stubEnv("SOLSHIELD_INCIDENT_SHARE_DIR", dir);
  vi.stubEnv("SOLSHIELD_API_SECRET", "fictitious-test-key");
  for (const name of ["UPSTASH_REDIS_REST_URL","UPSTASH_REDIS_REST_TOKEN","KV_REST_API_URL","KV_REST_API_TOKEN"]) vi.stubEnv(name, "");
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await rm(dir, { recursive: true }); });

describe("shared wallet incident snapshots", () => {
  it("concurrently saves a single immutable snapshot and reopens it from disk without fetching anything", async () => {
    const fetchSpy = vi.fn(() => { throw new Error("unexpected network access"); });
    vi.stubGlobal("fetch", fetchSpy);
    const payload = caseFromAttestedReceipts([{ report: signed() }]);
    const [first, second] = await Promise.all([saveSharedIncidentReport(payload), saveSharedIncidentReport(payload)]);
    expect(second).toEqual(first);
    expect(await readdir(dir)).toEqual([first.id + ".json"]);
    expect(await getSharedIncidentReport(first.id)).toEqual(first);
    expect(first.receipts[0].transfers[0].amount).toBe("12345678901234567890123");
    expect(first.receipts[0].shareProof).toBeUndefined();
    expect(first.receipts[0].explorerBase).toBe("https://bscscan.com");
    expect(await getSharedIncidentReport("../" + first.id)).toBeNull();
    expect(await getSharedIncidentReport("wi_" + "0".repeat(32))).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects forged, altered, duplicate and mismatched receipt selections", () => {
    const valid = signed();
    for (const rows of [
      [{report}], [{report:{...valid, time: null}}], [{report:{...valid, explorerBase:"https://example.org"}}],
      [{report:valid, transferInstructions:["log 99"]}], [{report:valid}, {report:valid}], [],
    ]) expect(() => caseFromAttestedReceipts(rows)).toThrow();
  });

  it("excludes an absent wallet filter and honors scoped transfer selections", () => {
    const absent = "0x" + "9".repeat(40);
    const limited = caseFromAttestedReceipts([{ report: signed({ ...report, wallet: absent }) }]);
    expect(JSON.stringify(limited)).not.toContain(absent);
    expect(limited.receipts[0].transfers).toEqual([]);
    const selection = caseFromAttestedReceipts([{ report: signed(), transferInstructions: ["log 5"] }]);
    expect(selection.receipts[0].approvals).toEqual([]);
    expect(selection.receipts[0].transfers).toEqual(report.transfers);
    expect(selection.receipts[0].notes).toContain("This snapshot shows the selected transfer evidence from this receipt.");
  });

  it("never claims a distributed save succeeded if the configured storage is unreachable", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
    const offline = vi.fn(async () => new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", offline);
    await expect(saveSharedIncidentReport(caseFromAttestedReceipts([{report:signed()}]))).rejects.toThrow(/could not be reached/);
    expect(await readdir(dir)).toEqual([]);
  });

  it("uses the same immutable record for Redis retries and treats a missing key differently from an outage", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
    let stored: string | null = null;
    let refuseWrite = true;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, request: RequestInit) => {
      const [op, , raw, mode] = JSON.parse(String(request.body)) as string[];
      if (op === "MGET") return Response.json({ result: [stored] });
      expect(op).toBe("SET");
      expect(mode).toBe("NX");
      if (refuseWrite) return new Response("unavailable", { status: 503 });
      if (stored) return Response.json({ result: null }); // Original record wins.
      stored = raw;
      return Response.json({ result: "OK" });
    }));
    const snapshot = caseFromAttestedReceipts([{report:signed()}]);
    await expect(saveSharedIncidentReport(snapshot)).rejects.toThrow("not saved");
    refuseWrite = false;
    const first = await saveSharedIncidentReport(snapshot);
    expect(await saveSharedIncidentReport(snapshot)).toEqual(first);
    expect(await getSharedIncidentReport(first.id)).toEqual(first);
    expect(await readdir(dir)).toEqual([]);
  });

  it("requires explicitly durable storage in a hosted environment", async () => {
    vi.stubEnv("SOLSHIELD_INCIDENT_SHARE_DIR", "");
    vi.stubEnv("VERCEL", "1");
    const snapshot = caseFromAttestedReceipts([{ report: signed() }]);
    await expect(saveSharedIncidentReport(snapshot)).rejects.toThrow(/shared storage/);
  });
});
