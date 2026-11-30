import { describe, expect, it } from "vitest";
import { activeWatch, claimLocalPage, completeLocalPage, createLocalWatch, setLocalAlerts, validWatchAddress, WATCH_TTL_MS } from "../src/lib/privacy-watch-local";
import type { WatchItem } from "../src/lib/privacy-watch-page";

const address = "11111111111111111111111111111111";
const now = 1_000_000;
const seed = () => createLocalWatch("first",address,100,now);
function withdrawal(slot: number, operation: "withdrawal" | "transfer" = "withdrawal"): WatchItem {
  return {signature:"sig" + slot, slot, feeSol:"0.000005", preview: {
    detail:"Finalized receipt", operation, ...(operation==="withdrawal" ? {publicWithdrawalSol:"1"} : {}),
  }};
}
function result(items: WatchItem[]) {
  return {items, checked:items.length, unsupported:0, more:false,
    checkpoint:{head:"last",before:null,pendingHead:null,initialized:true}};
}

describe("browser-local Privacy Watch", () => {
  it("validates full wallet addresses and expires the saved watch after 24 hours",()=>{
    expect(validWatchAddress(address)).toBe(true);
    expect(validWatchAddress("123")).toBe(false);
    expect(validWatchAddress("1".repeat(44))).toBe(false);
    const current=seed();
    expect(current.checkpoint.startSlot).toBe(100);
    expect(activeWatch(current, now + WATCH_TTL_MS-1)).toBe(current);
    expect(activeWatch(current, now + WATCH_TTL_MS)).toBeNull();
  });
  it("allows one tab to claim a page and discards old work after a takeover, stop, or new watch",()=>{
    const a=claimLocalPage(seed(),"tab-A",now)!;
    expect(claimLocalPage(a,"tab-B",now+100)).toBe(a);
    const b=claimLocalPage(a,"tab-B",a.nextCheck)!;
    expect(completeLocalPage(b,"tab-A",result([withdrawal(101)]),a.nextCheck)).toBe(b);
    expect(completeLocalPage(null,"tab-B",result([]),a.nextCheck)).toBeNull();
    const replacement=createLocalWatch("new",address,104,now+1);
    expect(completeLocalPage(replacement,"tab-A",result([]),now+2)).toBe(replacement);
  });
  it("alerts only for finalized public withdrawals after enabling and merges changes made during a poll",()=>{
    const leased=claimLocalPage(seed(),"reader",now)!;
    const enabled=setLocalAlerts(leased,101);
    const completed=completeLocalPage(enabled,"reader",result([withdrawal(100),withdrawal(101),withdrawal(102),withdrawal(103,"transfer")]),now+100)!;
    expect(completed.alerts.map(x=>x.slot)).toEqual([102]);
    expect(completed.history.map(x=>x.slot)).toEqual([103,102,101,100]);
    expect(completed.checked).toBe(4);
    expect(completed.lastCheck).toBe(now+100);
    const off=setLocalAlerts(completed,null);
    expect(off.alertsFrom).toBeNull();
    expect(off.alerts.map(x=>x.slot)).toEqual([102]);
    expect(setLocalAlerts({...off, alerts:[]},101).alerts.map(x=>x.slot)).toEqual([102]);
  });
  it("deduplicates restored receipts and caps independent activity and alerts lists at 100",()=>{
    const items=Array.from({length:110},(_,i)=>withdrawal(i+101));
    const leased=claimLocalPage(setLocalAlerts(seed(),100),"reader",now)!;
    const current=completeLocalPage(leased,"reader",result([...items,...items]),now+100)!;
    expect(current.alerts).toHaveLength(100);
    expect(current.history).toHaveLength(100);
    expect(current.history[0].slot).toBe(210);
    expect(current.alerts[99].slot).toBe(111);
    expect(current.nextCheck).toBe(now+30_100);
  });
});