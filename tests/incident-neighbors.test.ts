import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import { loadNeighbors, parseWindow } from "../src/lib/incident-neighbors";
import { walletReceiptFacts, walletWindows, type WalletWindow } from "../src/lib/incident-timeline";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const wallet = "0x" + "a".repeat(40), other = "0x" + "b".repeat(40);
const hash = (n: number) => "0x" + n.toString(16).padStart(64,"0");
const w: WalletWindow = {address:wallet,family:"evm",label:"Sender",first:{time:1000,slot:22,signature:hash(2)},last:{time:1100,slot:10,signature:hash(3)}};
const indexed = (at: number) => ({chain:"eth",id:hash(at),time_at:at,tx:{from_addr:wallet,to_addr:other,status:1},sends:[],receives:[]});

describe("wallet activity around an incident",()=>{
  it("ranks strict before/after separately, deduplicates, and drops flagged and look-alike entries",async()=>{
    const pages = [indexed(1300),indexed(1200),indexed(1200),{...indexed(1130),is_scam:true},{...indexed(1120),tx:{from_addr:wallet.slice(0,-2)+"bb",to_addr:other}},indexed(1100),indexed(1000),indexed(990)];
    const ctx=await loadNeighbors(w,1300,async()=>({entries:pages}));
    expect(ctx.before.rows.map(r=>r.time)).toEqual([990]);
    expect(ctx.after.rows.map(r=>r.time)).toEqual([1200,1300]);
    expect(ctx.after.skipped).toBe(2);
  });
  it("continues past the latest page and returns the earliest five after the window",async()=>{
    const ctx=await loadNeighbors(w,1500,async(_,side,cursor)=>({
      entries: side==="before"?[]:cursor===1501?Array.from({length:20},(_,i)=>indexed(1500-i)):[indexed(1481),indexed(1175),indexed(1100)],
    }));
    expect(ctx.after.rows.map(r=>r.time)).toEqual([1175,1481,1482,1483,1484]);
    expect(ctx.after.status).toBe("available");
  });
  it("reports unavailable history and a non-advancing full page without asserting zero activity",async()=>{
    const ctx=await loadNeighbors(w,1250,async(_,side)=>{
      if(side==="before")throw Error();
      return {entries:Array.from({length:20},(_,i)=>({...indexed(1250),id:hash(i+20)}))};
    });
    expect(ctx.before.status).toBe("unavailable");
    expect(ctx.after.status).toBe("partial");
  });
  it("orders Solana by slot boundaries and keeps failed finalized activity visible",async()=>{
    const sig=(n:number)=>bs58.encode(new Uint8Array(64).fill(n));
    const sol: WalletWindow={...w,family:"solana",address:bs58.encode(new Uint8Array(32).fill(3)),first:{time:1000,slot:5,signature:sig(1)},last:{time:1000,slot:6,signature:sig(2)}};
    const ctx=await loadNeighbors(sol,1100,async()=>({entries:[{slot:6,blockTime:1000,signature:sig(2),err:null},{slot:7,blockTime:1000,signature:sig(3),err:{failed:true}}]}));
    expect(ctx.after.rows).toHaveLength(1);expect(ctx.after.rows[0].status).toBe("Failed");
    expect(ctx.before.rows).toEqual([]);
    expect(parseWindow({...sol,last:{...sol.last,slot:4}},1100)).toBeNull();
    expect(parseWindow({...w,last:{...w.last,time:5000}},1100)).toBeNull();
  });
  it("uses wallet-specific times across EVM networks and ignores unsuccessful receipts",()=>{
    const transfer={source:wallet,destination:other} as IncidentTransfer;
    const rep={status:"success",time:1050,slot:60,signature:hash(5),network:"base"} as IncidentReport;
    const windows=walletWindows([{report:rep,transfers:[transfer]},{report:{...rep,time:1000,slot:99000,network:"ethereum"},transfers:[transfer]},{report:{...rep,time:1200,status:"failed"},transfers:[transfer]}]);
    expect(windows.map(a=>a.label)).toEqual(["Sender","Recipient"]);
    expect([windows[0].first.time,windows[0].last.time]).toEqual([1000,1050]);
  });
  it("reports an allowance only when the receipt identifies the selected wallet as owner",()=>{
    const report={status:"success",network:"robinhood",transfers:[],approvals:[{action:"allowance",owner:wallet,target:other,account:other,unlimited:true}]} as unknown as IncidentReport;
    expect(walletReceiptFacts(report,wallet).join(" ")).toContain("Unlimited token allowance to "+other);
    expect(walletReceiptFacts(report,other).join(" ")).not.toContain("Unlimited");
  });
});
