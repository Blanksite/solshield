import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DetoxStore, RETRY_MS, REVIEW_AFTER_MS, type Delivery } from "../src/lib/detox-monitor/store";
import { deliverMonitorMail, digestMail, MailError, sendVerificationEmail } from "../src/lib/detox-monitor/mail";
import { runDetoxReview, type ReviewServices } from "../src/lib/detox-monitor/worker";
import { DEFAULT_REMINDER, reminderDueAt, type ReminderPreferences } from "../src/lib/detox-monitor/preferences";

vi.mock("../src/lib/detox-monitor/eligibility", () => ({ monitorWalletLimit: async () => 20 }));

const day = 86_400_000, start = Date.UTC(2026,11,7,10), due = start + REVIEW_AFTER_MS;
const permission = (s: string) => ({key:s,label:s+" permission"});
const add = (s:DetoxStore,address:string, now=start, owner="holder") =>
  s.addWallet(owner,{network:"solana",address,label:"Personal"},[permission("A"),permission("B")],now);
async function confirm(s:DetoxStore, owner="holder",now=start) {
  const { token } = (await s.requestEmail(owner,owner+"@example.com",now))!;
  expect((await s.verifyEmail(token,now))).toBe(true);
  return token;
}
const stores:DetoxStore[] = [], dirs:string[] = [];
const make = (path=":memory:") => { const s=new DetoxStore(path); stores.push(s); return s; };
const temp = () => { const dir=mkdtempSync(join(tmpdir(),"solshield-detox-test-")); dirs.push(dir); return dir; };
afterEach(async () => {
  for (const s of stores.splice(0)) await s.db.close();
  for (const dir of dirs.splice(0)) rmSync(dir,{recursive:true,force:true});
  vi.unstubAllEnvs(); vi.restoreAllMocks();
});
function service(time=due) {
  let now=time;
  const send = vi.fn<(d:Delivery)=>Promise<void>>().mockResolvedValue(undefined);
  const check = vi.fn<ReviewServices["check"]>().mockResolvedValue([permission("A")]);
  return { set:(ms:number)=>{now=ms;}, send,check, now:()=>now };
}

describe("enrollment and control",() => {
  it("keeps legacy due dates and clamps calendar months to the end of shorter months", async () => {
    const path = join(temp(), "db.sqlite");
    const legacy = make(path);
    await legacy.ready;
    const original = await add(legacy,"previously watched");
    await legacy.db.run("ALTER TABLE detox_wallets DROP COLUMN reminder");
    const upgraded = make(path);
    await upgraded.ready;
    expect((await upgraded.dashboard("holder")).wallets[0]).toMatchObject({ dueAt:original.dueAt, reminder:DEFAULT_REMINDER });

    const editAt = Date.UTC(2028,0,31,10,30);
    const reminder = { interval:1, unit:"months", scope:"all" } as const;
    expect(await upgraded.updateWalletReminder("holder",original,reminder,undefined,editAt)).toBe(true);
    expect(await upgraded.updateWalletReminder("holder",original,reminder,undefined,editAt)).toBe(false);
    expect((await upgraded.dashboard("holder")).wallets[0]).toMatchObject({
      dueAt:Date.UTC(2028,1,29,10,30), reminder, permissions:original.permissions,
    });
    expect(reminderDueAt({ interval:2, unit:"days", scope:"all" },editAt)).toBe(Date.UTC(2028,1,2,10,30));
  });

  it("invalidates a stale review when edited, and preserves a digest once sending starts", async () => {
    const s = make(), io = service(), wallet = await add(s,"wallet");
    await confirm(s);
    const reminder: ReminderPreferences = { interval:1, unit:"weeks", scope:"all" };
    io.check.mockImplementationOnce(async () => {
      expect(await s.updateWalletReminder("holder",wallet,reminder,undefined,due)).toBe(true);
      return [permission("A")];
    });
    await runDetoxReview(s,io);
    expect(io.send).not.toHaveBeenCalled();
    const edited = (await s.dashboard("holder")).wallets[0];
    expect(edited.dueAt).toBe(due + 7 * day);
    io.set(edited.dueAt);
    io.send.mockImplementationOnce(async delivery => {
      expect(await s.updateWalletReminder("holder",edited,reminder,undefined,edited.dueAt)).toBe(false);
      expect(digestMail(delivery).text).toContain("1 week · All approvals");
    });
    await runDetoxReview(s,io);
    expect(io.send).toHaveBeenCalledTimes(1);
    expect((await s.dashboard("holder")).wallets[0].reviewedAt).toBe(edited.dueAt);
  });
  it("atomically caps distinct networks/addresses at 20 per holder across SQLite connections", async () => {
    const path=join(temp(),"db.sqlite"), a=make(path), b=make(path);
    for(let n=0;n<20;n++) await add(n%2?a:b,"wallet"+n);
    await expect(add(a,"wallet0")).rejects.toThrow(/already monitored/);
    await expect(add(b,"another")).rejects.toThrow(/up to 20/); await add(b,"another",start,"other");
    expect((await a.dashboard("holder")).wallets).toHaveLength(20);
    const first=(await a.dashboard("holder")).wallets[0].id;
    expect((await b.removeWallet("other",first))).toBe(false);
    expect((await b.removeWallet("holder",first))).toBe(true);
    await expect(add(a,"another")).resolves.toBeDefined();
  });
  it("allows only one concurrent addition to the last free slot", async () => {
    const path=join(temp(),"free.sqlite"), a=make(path), b=make(path);
    const addFree=(store: DetoxStore,address: string) => store.addWallet("owner",{network:"solana",address,label:""},[],start,DEFAULT_REMINDER,2);
    await addFree(a,"first");
    const attempts=await Promise.allSettled([addFree(a,"second"),addFree(b,"third")]);
    expect(attempts.filter(attempt=>attempt.status==="fulfilled")).toHaveLength(1);
    expect((await a.dashboard("owner")).wallets).toHaveLength(2);
  });
  it("stores a single-use hash, expires pending emails, and permits retry after a rejected send", async () => {
    const s=make(); await add(s,"wallet"); const req=(await s.requestEmail("holder","x@example.com", start))!;
    expect(JSON.stringify(await s.db.get("SELECT email,verify_hash FROM detox_profiles"))).not.toContain(req.token); await s.cancelEmailRequest("holder",req.token);
    expect((await s.verifyEmail(req.token,start))).toBe(false);
    const next=(await s.requestEmail("holder","x@example.com",start+61_000))!;
    expect((await s.verifyEmail(next.token,start+2*day))).toBe(false);
    expect((await s.dashboard("holder",start+2*day)).email).toBeNull();
    const fresh= await confirm(s,"holder",start+2*day);
    expect((await s.verifyEmail(fresh,start+2*day))).toBe(false);
  });
  it("rate limits both holder and recipient despite removal, case changes, or email replacement", async () =>{
    const s=make(); await add(s,"wallet"); await add(s,"wallet",start,"another"); await s.requestEmail("holder","Original@example.com",start); await s.removeEmail("holder");
    await expect(s.requestEmail("holder","different@example.com",start+1000)).rejects.toThrow(/wait/);
    await expect(s.requestEmail("another","original@example.com",start+1000)).rejects.toThrow(/wait/);
    for(let i=1;i<5;i++) await s.requestEmail("holder","target"+i+"@example.com",start+60_000*i);
    await expect(s.requestEmail("holder","sixth@example.com",start+5*60_000)).rejects.toThrow(/wait/);
    await expect(s.requestEmail("holder","sixth@example.com",start+day+5*60_000)).resolves.toBeDefined();
  });
});
describe("30-day review",() => {
  it("groups staggered wallets, ignores new approvals, summarizes only active original approvals, and retires email",async()=>{
    const s=make(), io=service(); await add(s,"wallet-one"); await add(s,"wallet-two",start+10*60_000); await confirm(s);
    expect(await runDetoxReview(s,io)).toBe(false);
    io.set(due+10*60_000); io.check.mockResolvedValueOnce([permission("B"),permission("NEW")]).mockResolvedValueOnce([]);
    expect(await runDetoxReview(s,io)).toBe(true);
    expect(io.send).toHaveBeenCalledTimes(1);
    const d=io.send.mock.calls[0][0], summary=digestMail(d).text;
    expect(summary).toContain("2 monitored wallets"); expect(summary).toContain("1 permission still active");
    expect(d.batch.lines.map(x=>x.activeCount)).toEqual([1,0]);
    expect((await s.dashboard("holder",due)).wallets.map(w=>w.activeCount)).toEqual([1,0]);
    expect((await s.dashboard("holder",due)).wallets[0].permissions).toEqual([permission("B")]);
    expect((await s.dashboard("holder",due)).email).toBeNull();
    expect(await runDetoxReview(s,io)).toBe(false);
  });
  it("sends nothing when approval is revoked and marks the review complete",async()=>{
    const s=make(),io=service(); await add(s,"wallet"); await confirm(s);io.check.mockResolvedValue([permission("NEW")]);
    io.set(due-1);expect(await runDetoxReview(s,io)).toBe(false);
    io.set(due);await runDetoxReview(s,io);
    expect(io.send).not.toHaveBeenCalled();expect((await s.dashboard("holder",due)).wallets[0].reviewedAt).toBe(due);
    expect((await s.dashboard("holder",due)).emailVerified).toBe(false);
  });
  it("waits out an unknown read and publishes one complete cohort on retry",async()=>{
    const s=make(),io=service(); await add(s,"wallet1"); await add(s,"wallet2"); await confirm(s);
    io.check.mockResolvedValueOnce([permission("A")]).mockRejectedValueOnce(new Error("RPC failure"));
    await runDetoxReview(s,io);
    expect(io.send).not.toHaveBeenCalled();expect((await s.dashboard("holder",due)).wallets.every(w=>w.reviewedAt===null)).toBe(true);
    io.set(due+RETRY_MS);await runDetoxReview(s,io);
    expect(io.send).toHaveBeenCalledTimes(1);expect(io.send.mock.calls[0][0].batch.lines).toHaveLength(2);
  });
  it("drops a cancelled enrollment before scanning or sending",async()=>{
    const s=make(),io=service();const w= await add(s,"wallet"); await confirm(s);
    (await s.removeWallet("holder",w.id));expect((await s.dashboard("holder")).email).toBeNull();
    io.set(due+day);expect(await runDetoxReview(s,io)).toBe(false);
    expect(io.check).not.toHaveBeenCalled();expect(io.send).not.toHaveBeenCalled();
  });
  it.each(["none","unverified","cancelled"])("updates the dashboard once when email is %s",async(mode)=>{
    const s=make(),io=service(); await add(s,"wallet");
    if(mode==="unverified") await s.requestEmail("holder","x@example.com",due-60_000);
    if(mode==="cancelled") { await confirm(s); await s.removeEmail("holder"); }
    expect(await runDetoxReview(s,io)).toBe(true);
    expect(io.check).toHaveBeenCalledTimes(1); expect(io.send).not.toHaveBeenCalled();
    expect((await s.dashboard("holder",due))).toMatchObject({email:null,wallets:[{activeCount:1,permissions:[permission("A")],reviewedAt:due}]});
    expect(await runDetoxReview(s,io)).toBe(false);
    await expect(s.requestEmail("holder","x@example.com",due+1)).rejects.toThrow(/wallet awaiting review/);
  });
  it("invalidates an in-flight snapshot on wallet removal or email replacement",async()=>{
    for (const action of ["remove","email"]){
      const s=make(),io=service(),w= await add(s,"wallet"); await confirm(s);
      io.check.mockImplementationOnce(async()=>{
        if(action==="remove") (await s.removeWallet("holder",w.id)); else await s.requestEmail("holder","changed@example.com",due);
        return [permission("A")];
      });
      await runDetoxReview(s,io);expect(io.send).not.toHaveBeenCalled();
    }
  });
  it("preserves the verified email for another wallet that is still pending",async()=>{
    const s=make(),io=service(); await add(s,"wallet"); await confirm(s);
    await add(s,"new",due+1);
    await runDetoxReview(s,io);expect(io.send).toHaveBeenCalledTimes(1);
    expect((await s.dashboard("holder",due+day)).emailVerified).toBe(true);
    expect((await s.unsubscribe(io.send.mock.calls[0][0].unsubscribeToken))).toBe(true);
    expect((await s.dashboard("holder",due+day)).email).toBeNull();
    expect((await s.unsubscribe(io.send.mock.calls[0][0].unsubscribeToken))).toBe(false);
  });
  it("survives restart and ambiguous delivery with stable provider key and frozen content",async()=>{
    const path=join(temp(),"db.sqlite"),s=make(path),other=make(path),io=service(); await add(s,"wallet"); await confirm(s);io.send.mockRejectedValueOnce(new Error("lost response"));
    await runDetoxReview(s,io);const first=io.send.mock.calls[0][0];
    expect(await runDetoxReview(other,io)).toBe(false);
    io.set(due+RETRY_MS);await runDetoxReview(other,io);
    expect(io.send).toHaveBeenCalledTimes(2);
    expect(digestMail(io.send.mock.calls[1][0])).toEqual(digestMail(first));
    expect(io.check).toHaveBeenCalledTimes(1);
    expect((await other.dashboard("holder",due+RETRY_MS)).emailVerified).toBe(false);
  });
  it("re-reads permissions after the provider definitively rejects a digest",async()=>{
    const s=make(), io=service(); await add(s,"wallet"); await confirm(s);
    io.send.mockRejectedValueOnce(new MailError(true));
    await runDetoxReview(s,io); expect(io.send).toHaveBeenCalledTimes(1);
    io.set(due+day); io.check.mockResolvedValue([]);
    await runDetoxReview(s,io);
    expect(io.check).toHaveBeenCalledTimes(2);
    expect(io.send).toHaveBeenCalledTimes(1);
    expect((await s.dashboard("holder",due+day)).wallets[0].activeCount).toBe(0);
  });
  it("does not double-dispatch on expired leases or ambiguous delivery outside provider retention",async()=>{
    const path=join(temp(),"db.sqlite"),s=make(path),other=make(path),io=service(); await add(s,"wallet"); await confirm(s);
    const old=(await s.claim(due))!;expect((await other.claim(due))).toBeNull();io.set(due+6*60_000);
    io.send.mockRejectedValue(new Error("unknown"));await runDetoxReview(other,io);
    expect((await s.startDelivery(old,due+6*60_000))).toBeNull();
    io.set(due+2*day);await runDetoxReview(s,io);
    expect(io.send).toHaveBeenCalledTimes(1);
    expect((await s.dashboard("holder",due+2*day)).deliveryUnconfirmed).toBe(true);
    expect((await s.claim(due+3*day))).toBeNull();
  });
  it("retries definite refusal safely beyond 24 hours",async()=>{
    const s=make(),io=service(); await add(s,"wallet"); await confirm(s);io.send.mockRejectedValueOnce(new MailError(true));
    await runDetoxReview(s,io);io.set(due+2*day);await runDetoxReview(s,io);
    expect(io.send).toHaveBeenCalledTimes(2);expect((await s.dashboard("holder",due+2*day)).deliveryUnconfirmed).toBe(false);
  });
});
describe("email transport",()=>{
  it("captures emails in a private local preview without making network calls",async()=>{
    const dir=temp(), mock=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("must not fetch"));
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_MODE","preview");vi.stubEnv("SOLSHIELD_DETOX_MAIL_DIR",dir);
    vi.stubEnv("SOLSHIELD_DETOX_PUBLIC_ORIGIN","http://127.0.0.1:3219");
    await sendVerificationEmail("to@example.com","secret");await sendVerificationEmail("to@example.com","secret");
    expect(mock).not.toHaveBeenCalled();expect(readdirSync(dir)).toHaveLength(1);
    const copy=JSON.parse(readFileSync(join(dir,readdirSync(dir)[0]),"utf8"));
    expect(copy.text).toContain("http://127.0.0.1:3219/wallet-detox/monitor?verify=secret");
    expect(copy.html).toContain('src="cid:solshield-wallet-detox-logo"');
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_DIR",join(dir,"public"));
    await expect(sendVerificationEmail("to@example.com","second")).rejects.toThrow();
  });
  it("requires explicit sending configuration and uses Resend idempotency without external requests",async()=>{
    const http=vi.fn().mockResolvedValue(Response.json({id:"provider-id"}));
    const mail={key:"detox-digest/123",to:"to@example.com",subject:"Review",text:"Body",
      html:'<img src="cid:solshield-wallet-detox-logo" alt="">'};
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_MODE","");vi.stubEnv("RESEND_API_KEY","test-key");vi.stubEnv("SOLSHIELD_DETOX_MAIL_FROM","reminders@example.com");
    await expect(deliverMonitorMail(mail,http)).rejects.toThrow();expect(http).not.toHaveBeenCalled();
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_MODE","resend");await deliverMonitorMail(mail,http);
    expect(http.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(http.mock.calls[0][1].headers["Idempotency-Key"]).toBe(mail.key);
    const request = JSON.parse(http.mock.calls[0][1].body);
    expect(request.to).toEqual([mail.to]);
    expect(request.attachments).toEqual([{
      filename: "solshield-logo.png",
      content_type: "image/png",
      content_id: "solshield-wallet-detox-logo",
      content: readFileSync("public/logo.png", "base64"),
    }]);
  });
});
