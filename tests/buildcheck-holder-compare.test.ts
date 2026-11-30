import { describe, expect, it } from "vitest";
import { compareHolderScans, exclusionChanges, observationFromReport, parseCompareReportId, type HolderObservation } from "../src/lib/buildcheck/holder-comparison";
import { rankHolderAccounts } from "../src/lib/holder-concentration";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";

const snapshot = rankHolderAccounts([{address: "acct", owner: "owner", uiAmount: 12, pctOfSupply: 12}], "rpc", 10).snapshot;
const first: HolderObservation = { id: "bc_first", link: "", mint: "mint", network: "solana:mainnet", networkLabel: "Solana Mainnet",
  observedAt: "2026-11-23T12:00:00Z", snapshot, owners: [] };
const next = { ...first, id: "bc_second", observedAt: "2026-11-24T12:00:00Z", snapshot: { ...snapshot, slot: 11, walletTop5Pct: 10 } };

describe("BuildCheck holder snapshot comparisons", () => {
  it("orders scans by time and reports a percentage-point difference", () => {
    expect(compareHolderScans(next, first)).toMatchObject({ before: first, after: next, change: -2, reason: null });
    expect(compareHolderScans(first,{...next,snapshot:{...next.snapshot,walletTop5Pct:0}})).toMatchObject({change:-12});
  });
  it("rejects duplicate scans, another contract, and missing or different network identity", () => {
    for (const other of [first,{...next,mint:"other"},{...next,network:""},{...next,network:"eip155:4663"}])
      expect(compareHolderScans(first,other)).toHaveProperty("error");
  });
  it("keeps values separate for missing, incomparable or stale observations", () => {
    for (const other of [undefined,{...next.snapshot,source:"indexer" as const},{...next.snapshot,sampledAccounts:3},
      {...next.snapshot,slot:null},{...next.snapshot,slot:9},{...next.snapshot,slot:10},{...next.snapshot,walletTop5Pct:null}])
      expect(compareHolderScans(first,{...next,snapshot:other})).toMatchObject({change:null,reason:expect.any(String)});
    expect(compareHolderScans(first, { ...next, snapshot: { ...next.snapshot, stakingPct: undefined } }))
      .toMatchObject({ change: null, reason: "Only one report recorded separate staking exclusions." });
    expect(compareHolderScans({ ...first, supply: { raw: "123", decimals: 6 } },
      { ...next, supply: { raw: "123", decimals: 9 } })).toMatchObject({ change: null, reason: "The reported token decimals differ." });
  });
  it("separates a confirmed reclassification from an exclusion first recorded in old-format data", () => {
    const vault = {address:"acct",owner:"owner",kind:"pool" as const,pctOfSupply:12};
    const now = {...next,snapshot:{...next.snapshot,excluded:[vault]}};
    expect(exclusionChanges(first,now)[0].label).toBe("Previously sampled as a wallet account");
    expect(exclusionChanges({...first,snapshot:{...snapshot,sampledAccountAddresses:undefined}},now)[0].label).toBe("Listed only in the later exclusions");
    expect(exclusionChanges(now,first)[0].label).toBe("Now sampled as a wallet account");
  });
  it("checks report and token identities and honors privacy", () => {
    const from = (chain:object,shareable=true) => observationFromReport({chain,shareable,id:"bc_test",createdAt:first.observedAt} as BuildCheckReport);
    expect(from({mintAddress:"A",tokenReport:{mintAddress:"a"}})).toBeNull();
    expect(from({mintAddress:"A",tokenReport:{mintAddress:"A"}},false)).toBeNull();
    expect(from({mintAddress:"A",tokenReport:{mintAddress:"A"}})?.network).toBe("");
    const evm="0x"+"a".repeat(40);
    expect(from({mintAddress:evm,evmSecurity:{chainId:4663},tokenReport:{mintAddress:"0x"+"A".repeat(40)}})?.network).toBe("eip155:4663");
    expect(from({ mintAddress: "A", tokenReport: { mintAddress: "A", rawSupply: "100", decimals: 6,
      holderSnapshot: { ...snapshot, supplyAtObservation: { raw: "95", decimals: 6 } },
    } })?.supply).toEqual({ raw: "95", decimals: 6, atSnapshot: true });
  });
  it("accepts only report IDs or first-party BuildCheck report links", () => {
    for(const value of ["BC_TEST","https://sol-shield.xyz/buildcheck?report=bc_test","/buildcheck?report=bc_test"]) expect(parseCompareReportId(value)).toBe("bc_test");
    for(const value of ["https://other.com/buildcheck?report=bc_test","/buildcheck?report=bc_test&report=bc_other","https://sol-shield.xyz/path?report=bc_test","foo"]) expect(parseCompareReportId(value)).toBeNull();
  });
});
