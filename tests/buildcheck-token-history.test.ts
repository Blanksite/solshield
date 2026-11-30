import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTokenScanHistory } from "../src/lib/buildcheck/token-history";
import { identifyReportToken } from "../src/lib/buildcheck/report-token";
import { readTokenHistoryReferences } from "../src/lib/buildcheck/token-history-index";
import { saveBuildCheckReportPermalink } from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport, ClaimStatus } from "../src/lib/buildcheck/types";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import { runUpstashCommand } from "../src/lib/upstash-rest";
import { rankHolderAccounts } from "../src/lib/holder-concentration";

vi.mock("../src/lib/upstash-rest", async importOriginal => ({
  ...await importOriginal<typeof import("../src/lib/upstash-rest")>(),
  runUpstashCommand: vi.fn(),
}));

const address = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
const now = Date.parse("2026-11-28T03:00:00Z");
const day = 86_400_000;

function report(id: string, age: number, slot: number, share: number, status: ClaimStatus = "UNVERIFIED", network = "Solana Mainnet"): BuildCheckReport {
  const createdAt = new Date(now - age * day).toISOString();
  const snapshot = rankHolderAccounts([{ address, owner: address, uiAmount: share, pctOfSupply: share }], "rpc", slot).snapshot;
  const base = buildDeterministicBuildCheck({
    id, createdAt, elapsedMs: 1200, target: { kind: "token_ca", rawInput: address, mintAddress: address },
    github: null, domain: null, chain: null, xPost: null,
    browser: { mode: "http-fallback", executableLabel: "HTTP", stops: [], notes: [], totalXhrObserved: 0,
      discoveredGithubRepos: [], discoveredWebsiteUrls: [], discoveredXUrls: [], discoveredSolanaAddresses: [] },
  });
  return { ...base, id, createdAt, elapsedMs: 1200, inferenceMode: "deterministic-fallback",
    modelsUsed: [], visionSummary: null, privacyAttestation: "Fixture", evidenceVersion: 3,
    evidenceCoverage: { observed: 1, browserLabel: "HTML only", missing: [], tokenRiskLabel: "Unverified" },
    claimsVsProof: [{ id: "staking-demo", claim: "Staking deposit", status, evidence: "Deposit evidence for this scan." }],
    chain: { mintAddress: address, networkName: network, tokenReport: {
      mintAddress: address, name: "SolShield", symbol: "SHIELD", rawSupply: "1000000", decimals: 6,
      holderSnapshot: snapshot, topHolders: [],
    } as unknown as NonNullable<NonNullable<BuildCheckReport["chain"]>["tokenReport"]>, dexPair: null, accountRecentTxCount: null },
  };
}

afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("BuildCheck scan history", () => {
  it("orders stored scans and links only verified same-token evidence to the selected report", async () => {
    const selected = report("bc_selected", 2, 20, 10);
    const recent = report("bc_recent", 1, 21, 15, "VERIFIED");
    const old = report("bc_older", 3, 18, 11);
    const privateReport = { ...report("bc_secret", 1, 21, 50), shareable: false };
    const expired = report("bc_expired", 8, 10, 40);
    const wrongNetwork = report("bc_devnet", 1, 21, 50, "VERIFIED", "Solana Devnet");
    const wrongId = report("bc_wrong", 1, 21, 50);
    const index = new Map([recent, old, privateReport, expired, wrongNetwork].map(item => [item.id, item]));
    const source = {
      references: vi.fn().mockResolvedValue([old.id, selected.id, recent.id, privateReport.id, expired.id, wrongNetwork.id,
        "BC_RECENT", "bc_unresolved", "bc_different", "invalid"]),
      report: vi.fn(async (id: string) => id === "bc_different" ? wrongId : index.get(id) ?? null),
      directory: vi.fn().mockResolvedValue([]),
    };
    const result = await loadTokenScanHistory(selected, source, now);
    expect(result?.entries.map(entry => entry.id)).toEqual([recent.id, selected.id, old.id]);
    expect(result?.active.id).toBe(selected.id);
    expect(result?.entries[0]).toMatchObject({ change: 5, claimChanges: [
      { id: "receipt:staking-demo", previousStatus: "UNVERIFIED", currentStatus: "VERIFIED" },
    ] });
    expect(result?.entries[2]).toMatchObject({ change: -1, claimChanges: [] });
    expect(source.report.mock.calls.filter(([id]) => id === recent.id)).toHaveLength(1);
  });

  it("uses existing directory checkpoints only when they resolve to a matching archive", async () => {
    const selected = report("bc_selected", 1, 20, 10);
    const older = report("bc_older", 2, 19, 10);
    const result = await loadTokenScanHistory(selected, {
      references: async () => [],
      report: async (id) => id === older.id ? older : null,
      directory: vi.fn().mockResolvedValue([{ mintAddress: address, buildCheckId: selected.id, scoreHistory: [
        { reportId: older.id }, { reportId: "bc_unavailable" },
      ] }]),
    }, now);
    expect(result?.entries.map(entry => entry.id)).toEqual([selected.id, older.id]);
  });

  it("keeps the active old scan while bounding the visible history", async () => {
    const selected = report("bc_selected", 5, 10, 15);
    const newer = Array.from({ length: 10 }, (_, i) => report("bc_scan" + i, 1 - i / 24, 20 + i, 10));
    const result = await loadTokenScanHistory(selected, {
      references: async () => newer.map(item => item.id),
      report: async (id) => newer.find(item => item.id === id) ?? null,
      directory: async () => [],
    }, now);
    expect(result?.entries).toHaveLength(10);
    expect(result?.entries.at(-1)?.id).toBe(selected.id);
  });

  it("keys EVM independently by chain and keeps Solana addresses case-sensitive", () => {
    const sample = report("bc_selected", 1, 10, 15);
    const evm = "0x" + "a".repeat(40);
    const token = (chainId: number) => ({ ...sample, chain: {
      ...sample.chain, mintAddress: evm.toUpperCase().replace("0X", "0x"),
      tokenReport: { mintAddress: evm }, evmSecurity: { chainId }, networkName: "Fixture chain",
    } } as BuildCheckReport);
    expect(identifyReportToken(token(4663))).toMatchObject({ address: evm, network: "eip155:4663" });
    expect(identifyReportToken(token(1))).toMatchObject({ address: evm, network: "eip155:1" });
    sample.chain!.tokenReport!.mintAddress = address.toLowerCase();
    expect(identifyReportToken(sample)).toBeNull();
  });

  it("indexes only successfully stored public reports and asks Redis for the ten newest IDs", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubEnv("SOLSHIELD_DISABLE_DISK_CACHE", "true");
    const sample = report("bc_index", 1, 10, 15);
    const rpc = vi.mocked(runUpstashCommand);
    rpc.mockResolvedValueOnce("OK").mockResolvedValueOnce(1).mockResolvedValueOnce([sample.id, 9]);
    expect(await saveBuildCheckReportPermalink(sample)).toMatchObject({ storedInRedis: true });
    const key = "solshield:buildcheck:history:v1:solana:mainnet:" + address;
    expect(rpc.mock.calls[1]?.[0]).toEqual(["EVAL", expect.stringContaining("ZREMRANGEBYRANK"), 1, key,
      Date.parse(sample.createdAt), sample.id, 10, 604800]);
    expect(await readTokenHistoryReferences(identifyReportToken(sample)!)).toEqual([sample.id]);
    expect(rpc).toHaveBeenLastCalledWith(["ZRANGE", key, 0, 9, "REV"]);
    await expect(saveBuildCheckReportPermalink({ ...sample, shareable: false })).rejects.toThrow(/Private/);
    rpc.mockResolvedValueOnce(null);
    await saveBuildCheckReportPermalink({ ...sample, id: "bc_failed" });
    expect(rpc).toHaveBeenCalledTimes(4);
  });
});
