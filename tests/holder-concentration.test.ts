import { describe, expect, it } from "vitest";
import { rankHolderAccounts, holderMetric } from "../src/lib/holder-concentration";
import { indexedHolderAmount, indexedPoolAccounts } from "../src/lib/buildcheck/rugcheck-report";

const launchLab = "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh";
const burn = "1nc1nerator11111111111111111111111111111111";
const row = (address: string, owner: string, pctOfSupply: number) => ({
  address, owner, pctOfSupply, uiAmount: pctOfSupply * 10000,
});

describe("holder concentration as a share of total mint supply", () => {
  it.each(["rpc", "indexer"] as const)("uses the same ranking on %s and backfills the next eligible owner", source => {
    // The published $SHIELD sample. The last wallet is synthetic and supplies one rank beyond the archived top 10.
    const pcts = [32.97, 3.5, 3.16, 2.98, 2.67, 2.49, 2.06, 2.05, 1.86, 1.8, 1.68];
    const rows = pcts.map((pct, rank) => row("account"+rank, rank ? "wallet"+rank : launchLab, pct));
    const {snapshot, topHolders} = rankHolderAccounts(rows.reverse(), source, source === "rpc" ? 123 : null, new Set(["account0"]));
    expect(snapshot).toMatchObject({rawTop5Pct:45.28,rawTop10Pct:55.54,walletTop5Pct:14.8,walletTop10Pct:24.25,poolPct:32.97,burnPct:0});
    expect(topHolders[0].address).toBe("wallet1");
    expect(snapshot.excluded).toEqual([{address:"account0",owner:launchLab,kind:"pool",pctOfSupply:32.97}]);
  });

  it("aggregates multiple accounts per owner, keeps normal whales and separates burn from liquidity", () => {
    const {snapshot,topHolders} = rankHolderAccounts([
      row("token1","whale",45),row("token2","whale",21),row("burn",burn,6),row("lp",launchLab,20),
      row("another","alice",4),row("arb","any-pda",2),
    ],"rpc",10,new Set(["lp"]));
    expect(topHolders[0]).toMatchObject({address:"whale",pctOfSupply:66});
    expect(snapshot).toMatchObject({walletTop5Pct:72,poolPct:20,burnPct:6});
  });

  it("matches only the market vault of this mint, not every account sharing its authority", () => {
    const vaults = indexedPoolAccounts({markets:[{liquidityA:"vault-a", liquidityAAccount:{mint:"m",owner:"shared"},liquidityB:"vault-b",liquidityBAccount:{mint:"other"}}]},"m");
    const data=rankHolderAccounts([row("vault-a","shared",50),row("kept","shared",30),row("vault-b","other",2)],"rpc",123,vaults);
    expect(data.snapshot.poolPct).toBe(50);
    expect(data.topHolders.map(x=>x.address)).toEqual(["shared","other"]);
  });

  it("reads the indexed balance when its numeric display field is stale", () => {
    const holder = { amount: "35632618251418", decimals: 6, uiAmount: 0 };
    expect(indexedHolderAmount({ ...holder, uiAmountString: "35632618.251418" })).toBe(35632618.251418);
    expect(indexedHolderAmount(holder)).toBe(35632618.251418);
  });

  it("distinguishes unclassified, empty, short indexed and historical samples", () => {
    const raw=rankHolderAccounts([{address:"x",uiAmount:10,pctOfSupply:10}],"rpc",111).snapshot;
    expect(raw).toMatchObject({walletTop5Pct:null,rawTop5Pct:10,poolPct:null});
    expect(rankHolderAccounts([],"rpc",null).snapshot.walletTop5Pct).toBeNull();
    const few=rankHolderAccounts([row("x","w",20)],"indexer",null).snapshot;
    expect(few.walletTop10Pct).toBeNull();
    const old={mintAddress:"mint",top5Pct:45.28,top10Pct:55.54,topHolders:[{}]};
    expect(holderMetric(old)).toMatchObject({label:"Recorded Top-5",detail:"Pool filter unrecorded"});
    expect(holderMetric({...old,holderSnapshot:raw}).pct).toBeNull();
  });
});
