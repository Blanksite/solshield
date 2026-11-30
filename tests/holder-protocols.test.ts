import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { poolStateVault, pumpCurveTokenAccounts } from "../src/lib/holder-vaults";
import { rankHolderAccounts } from "../src/lib/holder-concentration";
import { robinhoodHolderSnapshot } from "../src/lib/buildcheck/robinhood-holders";

const mint = new PublicKey("DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump");
const vault = new PublicKey("9UP4krhq7DFD9j7WnXJ897rCTnvai7FHaDowNvwkPeJ9");
describe("mint-specific vault classification", () => {
  it("derives the live Token-2022 curve and backfills the fifth owner", () => {
    expect(pumpCurveTokenAccounts(mint)).toContain(vault.toBase58());
    const rows = [44.499,3.641,3.045,3.020,2.989,2.721,1.738].map((pct,i) => ({
      owner:"owner"+i, address: i === 0 ? vault.toBase58() : "ata"+i, pctOfSupply:pct,uiAmount:pct }));
    const result=rankHolderAccounts(rows,"rpc",473243013,new Set(pumpCurveTokenAccounts(mint)),new Set(["ata6"]));
    expect(result.snapshot).toMatchObject({ walletTop5Pct:15.42,rawTop5Pct:57.19,poolPct:44.5,stakingPct:1.74 });
    expect(result.snapshot.excluded.map(r => r.kind)).toEqual(["pool","staking"]);
  });
  it("keeps an unresolved Raydium authority out of a definitive wallet concentration figure", () => {
    const s=rankHolderAccounts([{address:"alternative",owner:"WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh",uiAmount:50,pctOfSupply:50}],"rpc",99);
    expect(s.snapshot.walletTop5Pct).toBeNull();
    expect(s.snapshot.excluded).toEqual([]);
  });
  it.each([
    ["675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",400,336,""],
    ["CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",73,137,"f7ede3f5d7c3de46"],
    ["CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",168,72,"f7ede3f5d7c3de46"],
    ["LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj",205,269,"f7ede3f5d7c3de46"],
    ["pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",43,139,"f19a6d0411b16dbc"],
  ] as const)("requires a matching pool owner, mint, and corresponding vault for %s", (program,m,v,disc) => {
    const data=Buffer.alloc(752); Buffer.from(disc,"hex").copy(data); mint.toBuffer().copy(data,m+32); vault.toBuffer().copy(data,v+32);
    expect(poolStateVault(program,data,mint)).toBe(vault.toBase58());
    expect(poolStateVault("unknown",data,mint)).toBeUndefined();
    expect(poolStateVault(program,data,vault)).toBeUndefined();
    expect(poolStateVault(program,data.subarray(0,32),mint)).toBeUndefined();
  });
});
describe("Robinhood V3 holder sample", () => {
 const token="0xffab0cb8664a943060ca541187755b2f791254d4";
 const weth="0x0bd7d308f8e1639fab988df18a8011f41eacad73";
 const factory="0x1f7d7550b1b028f7571e69a784071f0205fd2efa";
 const pool="0x"+"a".repeat(40);
 const pad=(value:string)=>"0x"+value.slice(2).padStart(64,"0");
 function fixture(indexed=true, other=false, managerTokens=0) {
   const fetchImpl: typeof fetch=async (_url,opts)=>{
     if(!opts?.body) return indexed ? Response.json({items:[pool,...[1,2,3,4,5,6].map(i=>"0x"+String(i).repeat(40))].map(hash=>({address:{hash}})),next_page_params:null}) : new Response(null,{status:403});
     const {method,params}=JSON.parse(String(opts.body));
     let result=method==="eth_chainId"?"0x1237":"0xabc";
     if(method==="eth_call"){
       expect(params[1]).toBe("0xabc"); const {data}=params[0];
       if(data.startsWith("0x1698ee82")) result=pad(pool);
       else if(data==="0xc45a0155") result=pad(other ? pool : factory);
       else if(data==="0x0dfe1681") result=pad(token);
       else if(data==="0xd21220a7") result=pad(weth);
       else if(data==="0x18160ddd") result="0x3e8";
       else if(data==="0x313ce567") result="0x12";
       else if(data.endsWith("8366a39cc670b4001a1121b8f6a443a643e40951")) result="0x"+managerTokens.toString(16);
       else result=data.endsWith(pool.slice(2))?"0x1f4":"0xa";
     }
     return Response.json({result});
   }; return fetchImpl;
 }
 it("excludes only a verified WETH pool from sampled holder balances read at the same block",async()=>{
   expect(await robinhoodHolderSnapshot(token,fixture())).toMatchObject({block:2748,poolPct:50,rawTop5Pct:54,walletTop5Pct:5,walletTop10Pct:6});
 });
 it("retains pool proof when the holder index cannot be read",async()=>{
   expect(await robinhoodHolderSnapshot(token,fixture(false))).toMatchObject({poolPct:50,walletTop5Pct:null,walletTop10Pct:null});
 });
 it("accounts for the V4 singleton separately from the V3 pool",async()=>{
   const result = await robinhoodHolderSnapshot(token,fixture(false,false,100));
   expect(result).toMatchObject({poolPct:60,walletTop5Pct:null});
   expect(result?.excluded.map(row=>row.pctOfSupply)).toEqual([50,10]);
 });
 it("rejects a pool responding with a different factory",async()=>{
   expect(await robinhoodHolderSnapshot(token,fixture(true,true))).toBeUndefined();
 });
});
