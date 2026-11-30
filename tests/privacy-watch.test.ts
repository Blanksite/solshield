import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inspectWatchPage, initialCheckpoint, PAGE_SIZE, type WatchItem } from "../src/lib/privacy-watch";
import { PUBLIC_WATCH_LIFETIME, WatchStore } from "../src/lib/privacy-watch-store";

const addr="wallet", now=Date.now();
const publicClient = { clientIp: "192.0.2.3", operator: false };
function rows(start:number, count:number) { return Array.from({length:count},(_,i)=>({signature:"sig"+(start-i),slot:start-i,err:null})); }
function item(slot:number, operation: "transfer" | "withdrawal" | "unverified" = "withdrawal"): WatchItem {
  return {signature:"sig"+slot,slot,feeSol:"0.000005",preview:{operation,detail:"receipt",...(operation==="withdrawal"?{publicWithdrawalSol:"0.048"}:{})}};
}
const page = (items:WatchItem[]) => ({items,checkpoint:{...initialCheckpoint,initialized:true,head:items[0]?.signature??null},checked:items.length,unsupported:0,more:false});

describe("incremental finalized history",()=>{
  it("limits initial history, drains bursts across pages and keeps the prior cursor until the last page",async()=>{
    const read=vi.fn(async()=>null);
    const first=await inspectWatchPage(addr,{...initialCheckpoint,startSlot:42},async()=>rows(41,PAGE_SIZE),read);
    expect(first.more).toBe(false);expect(first.checkpoint.head).toBe("sig41");
    const next=await inspectWatchPage(addr,first.checkpoint,async()=>rows(56,PAGE_SIZE),read);
    expect(next.checkpoint).toMatchObject({head:"sig41",pendingHead:"sig56",before:"sig45"});
    const last=await inspectWatchPage(addr,next.checkpoint,async(_addr,p)=>{expect(p.before).toBe("sig45");return rows(44,3);},read);
    expect(last.checkpoint).toMatchObject({head:"sig56",before:null,pendingHead:null});
  });
  it("retries missing receipts without advancing and ignores failed transactions",async()=>{
    const read=vi.fn(async()=>{throw Error("unavailable");});
    await expect(inspectWatchPage(addr,initialCheckpoint,async()=>rows(13,1),read)).rejects.toThrow();
    read.mockClear();
    const result=await inspectWatchPage(addr,initialCheckpoint,async()=>[{signature:"x",slot:9,err:"failed"}],read);
    expect(read).not.toHaveBeenCalled();expect(result.items).toEqual([]);
  });
  it("catches up if more than one page finalized before the first scan",async()=>{
    const result=await inspectWatchPage(addr,{...initialCheckpoint,startSlot:34},async()=>rows(50,PAGE_SIZE),async()=>null);
    expect(result.more).toBe(true);
  });
});

describe("persistent watch inbox",()=>{
  it("migrates existing subscriptions without shortening leases and shares allocation state across connections", () => {
    const dir = mkdtempSync(join(process.cwd(), ".watch-store-test-"));
    const file = join(dir, "watch.sqlite");
    const expiry = now + 20 * PUBLIC_WATCH_LIFETIME;
    const legacy = new DatabaseSync(file);
    legacy.exec(`CREATE TABLE wallets(address TEXT PRIMARY KEY, point TEXT NOT NULL, due INTEGER NOT NULL,
      lease TEXT, leased_until INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0,
      unsupported INTEGER NOT NULL DEFAULT 0, last_check INTEGER, issue TEXT);
      CREATE TABLE devices(id TEXT PRIMARY KEY, address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
      alerts_from INTEGER, expires INTEGER NOT NULL)`);
    legacy.prepare("INSERT INTO wallets(address,point,due) VALUES(?,?,?)").run("prior", JSON.stringify(initialCheckpoint), now);
    legacy.prepare("INSERT INTO devices VALUES(?,?,?,?)").run("legacy", "prior", 5, expiry);
    legacy.close();
    const s = new WatchStore(file);
    const otherConnection = new WatchStore(file);
    try {
      expect(s.subscription("legacy", expiry - 1)).toMatchObject({ address: "prior", alerts_from: 5 });
      expect(s.view("legacy", expiry - 1)).toMatchObject({ address: "prior", alertsOn: true });
      expect(s.register("one", "one", 10, publicClient, now)).toBe(true);
      expect(otherConnection.register("two", "two", 10, publicClient, now)).toBe(true);
      expect(s.register("three", "three", 10, publicClient, now)).toBe(false);
      expect(s.register("missing-network", "x", 10, { clientIp: "unknown", operator: false }, now)).toBe(false);
    } finally {
      otherConnection.db.close();
      s.db.close();
      unlinkSync(file);
      rmdirSync(dir);
    }
  });
  it("allocates two browser watches per network, including equivalent IPv6 and IPv4 representations", () => {
    const s = new WatchStore(":memory:");
    try {
      for (const [index, ip] of ["2001:db8:0:1::3", "2001:0db8:0000:0001::42"].entries()) {
        expect(s.register("v6-" + index, "w" + index, 10, { clientIp: ip, operator: false }, now)).toBe(true);
      }
      expect(s.register("v6-extra", "another", 10, { clientIp: "2001:db8:0:1::4", operator: false }, now)).toBe(false);
      expect(s.register("v4-1", "a", 10, publicClient, now)).toBe(true);
      expect(s.register("v4-2", "b", 10, { clientIp: "::ffff:192.0.2.3", operator: false }, now)).toBe(true);
      expect(s.register("v4-1", "replacement", 10, publicClient, now)).toBe(true);
      expect(s.register("v4-3", "c", 10, publicClient, now)).toBe(false);
      expect(s.register("v4-3", "c", 10, publicClient, now + PUBLIC_WATCH_LIFETIME)).toBe(true);
      expect(s.addresses()).toEqual(["c"]);
    } finally { s.db.close(); }
  });
  it("reserves capacity for operator-authorized registrations while permitting shared watches and replacements", () => {
    const s = new WatchStore(":memory:");
    try {
      const subscriber = (i: number) => ({ clientIp: "192.0.2." + i, operator: false });
      for (let i = 1; i <= 28; i++) {
        expect(s.register("d" + i, "w" + i, 10, subscriber(i), now)).toBe(true);
      }
      expect(s.register("d29", "new", 10, subscriber(29), now)).toBe(false);
      expect(s.register("d29", "w1", 10, subscriber(29), now)).toBe(true);
      expect(s.register("d2", "replacement", 10, subscriber(2), now)).toBe(true);
      expect(s.register("operator", "reserved", 10, { clientIp: "unknown", operator: true }, now)).toBe(true);
      expect(s.view("operator", now + PUBLIC_WATCH_LIFETIME)?.address).toBe("reserved");
    } finally { s.db.close(); }
  });
  it("isolates subscribers, deduplicates retries and only alerts on public withdrawals after opt-in",()=>{
    const s=new WatchStore(":memory:");
    try {
      s.register("owner",addr,10,publicClient);s.register("viewer",addr,10,publicClient);
      s.setAlerts("owner",addr,15);
      const job=s.claim()!;
      const result=page([item(14),item(15),item(16),item(17,"transfer"),item(18,"unverified")]);
      expect(s.complete(addr,job.lease,result)).toBe(true);
      expect(s.complete(addr,job.lease,result)).toBe(false);
      expect(s.view("owner")?.alerts.map(e=>e.slot)).toEqual([16]);
      expect(s.view("viewer")?.alerts).toEqual([]);
      expect(s.view("owner")?.history).toHaveLength(5);
      s.stop("owner");expect(s.view("owner")).toBeNull();expect(s.addresses()).toEqual([addr]);
      s.stop("viewer");expect(s.addresses()).toEqual([]);
    } finally{s.db.close();}
  });
  it("rejects a stale lease and preserves the cursor after a provider failure",()=>{
    const s=new WatchStore(":memory:");
    try{
      s.register("owner",addr,10,publicClient,now);
      const job=s.claim(now)!;
      s.fail(addr,job.lease,now+1);
      expect(s.view("owner")?.issue).toMatch(/Retrying/);
      const retry=s.claim(now+60_002)!;
      expect(retry.point.head).toBeNull();
      expect(s.complete(addr,job.lease,page([item(20)]))).toBe(false);
      s.complete(addr,retry.lease,page([item(20)]));
      expect(s.view("owner")?.checked).toBe(1);
    }finally{s.db.close();}
  });
});
