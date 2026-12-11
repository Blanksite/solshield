import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import bs58 from "bs58";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../src/app/api/wallet-detox/monitor/route";
import { GET as scanWallet } from "../src/app/api/wallet-detox/route";
import * as scanner from "../src/lib/wallet-detox";
import { resetApiGuardState } from "../src/lib/api-guard";
import { SHIELD_LAUNCH_MINT } from "../src/lib/token-config";
import { SESSION_COOKIE } from "../src/lib/detox-monitor/auth";
import { recheckPermissions } from "../src/lib/detox-monitor/permissions";
import { DEFAULT_REMINDER, REMINDER_DAY_MS } from "../src/lib/detox-monitor/preferences";
import * as storage from "../src/lib/detox-monitor/store";
import { runDetoxReview, sendDigest } from "../src/lib/detox-monitor/worker";
import * as mainnet from "../src/lib/rings-receipt";

vi.mock("../src/lib/rings-receipt", async (loadOriginal) => ({
  ...await loadOriginal<typeof import("../src/lib/rings-receipt")>(),
  finalizedMainnetRpc: vi.fn(),
}));

const origin = "http://localhost:3568";
const endpoint = origin + "/api/wallet-detox/monitor";
const standard = TOKEN_PROGRAM_ID.toBase58(), newer = TOKEN_2022_PROGRAM_ID.toBase58();
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
function wallet() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const address = bs58.encode(publicKey.export({format: "der", type: "spki"}).subarray(-32));
  return { address, privateKey };
}
const signer = wallet(), second = wallet(), third = wallet(), delegate = wallet().address;
const atas = new Map([signer, second, third].map(owner => [owner.address, wallet().address]));
let store: storage.DetoxStore;
let mailbox: string;
let balances: { mint: string; raw: string }[];
let balanceReadFails: boolean;
let revoked: Set<string>;
let delegation: Map<string, string>;
function account(owner: string, mint: string, details: object) {
  return { owner: standard, data: { parsed: { type: "account", info: { owner, mint, ...details } } } };
}
function post(action: string, data: Record<string,unknown> = {}, cookie = "", from = origin) {
  return POST(new NextRequest(endpoint, { method: "POST", headers: {origin: from, cookie, "content-type": "application/json"},
    body: JSON.stringify({ action, ...data }) }));
}
async function signIn(w = signer) {
  const challenge = await post("challenge", {holder: w.address});
  expect(challenge.status).toBe(200);
  const { message, nonce } = await challenge.json();
  const signature = bs58.encode(sign(null, Buffer.from(message), w.privateKey));
  return post("login", {holder:w.address, nonce, signature});
}
function dashboard(cookie = "") {
  return GET(new NextRequest(endpoint, {headers:{ cookie }})).then(r => r.json());
}
function getMail() {
  return readdirSync(mailbox).map(f => JSON.parse(readFileSync(join(mailbox, f), "utf8")) as {to:string; subject:string; text:string});
}
beforeEach(async () => {
  resetApiGuardState();
  store = new storage.DetoxStore(":memory:");
  await store.ready;
  vi.spyOn(storage, "detoxStore").mockResolvedValue(store);
  balances = [{mint: SHIELD_LAUNCH_MINT, raw:"400000000000"}, {mint: SHIELD_LAUNCH_MINT, raw:"600000000000"}];
  balanceReadFails = false;
  revoked = new Set<string>();
  delegation = new Map();
  mailbox = mkdtempSync(join(tmpdir(), "detox-flow-"));
  vi.stubEnv("SOLSHIELD_DETOX_MAIL_MODE", "preview");
  vi.stubEnv("SOLSHIELD_DETOX_MAIL_DIR", mailbox);
  vi.stubEnv("SOLSHIELD_DETOX_PUBLIC_ORIGIN", origin);
  vi.stubEnv("SOLSHIELD_REQUIRE_API_KEY", "false");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected external request."); }));
  vi.mocked(mainnet.finalizedMainnetRpc).mockClear().mockImplementation(async (method, params) => {
    const owner = params[0] as string;
    if (method === "getTokenAccountsByOwner") {
      const filter = params[1] as {programId?:string; mint?:string};
      if (filter.mint) {
        if (balanceReadFails) throw new Error("RPC offline");
        return {result:{value: balances.filter(b => b.mint === filter.mint).map(b => ({
          account:{ ...account(owner,b.mint,{tokenAmount:{amount:b.raw,decimals:6}}), owner:newer }
        }))}};
      }
      if (filter.programId === newer) return {result:{value:[]}};
      if (filter.programId === standard && atas.has(owner)) return {result:{value:[{pubkey:atas.get(owner),
        account:account(owner,usdc,{delegate,delegatedAmount:{amount:delegation.get(owner) ?? "1000000"}})}]}};
    }
    if (method === "getMultipleAccounts") {
      return {result:{value:(params[0] as string[]).map(a => {
        const owner = [...atas].find(([,ata]) => ata === a)?.[0];
        if (!owner) throw new Error("Unknown test account");
        return revoked.has(owner) ? account(owner,usdc,{}) : account(owner,usdc,{delegate,delegatedAmount:{amount:delegation.get(owner) ?? "1000000"}});
      })}};
    }
    throw new Error("Unexpected RPC method.");
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await store.db.close();
  rmSync(mailbox, {recursive:true,force:true});
});

describe("private dashboard via its local HTTP handlers", () => {
  it("runs a free single-wallet scan without a holder session or balance check", async () => {
    const audit = scanner.auditWalletApprovals;
    vi.spyOn(scanner,"auditWalletApprovals").mockImplementation((address,options) => audit(address,{
      ...options,loadWalletSnapshot:async () => ({slot:100,solLamports:0,accounts:[]})
    }));
    balances = [];
    const response = await scanWallet(new NextRequest(origin + "/api/wallet-detox?address=" + second.address, {headers:{origin,referer:origin+"/wallet-detox"}}));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ok:true,report:{walletConnectionRequired:false}});
    expect(mainnet.finalizedMainnetRpc).not.toHaveBeenCalled();
  });

  it("opens a free two-wallet monitor for zero, legacy and sub-threshold balances, including RPC outages", async () => {
    balances = [];
    const cookie = (await signIn()).headers.get("set-cookie")!.split(";")[0];
    expect(await dashboard(cookie)).toMatchObject({limit:2,holder:signer.address});
    balances = [{mint:"CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",raw:"999999999999999"},
      {mint:SHIELD_LAUNCH_MINT,raw:"999999999999"}];
    const add = (address:string) => post("add-wallet",{network:"solana",address},cookie);
    expect((await add(signer.address)).status).toBe(200);
    expect((await add(second.address)).status).toBe(200);
    expect(await (await add(third.address)).json()).toMatchObject({code:"wallet_limit"});
    balanceReadFails = true;
    expect(await dashboard(cookie)).toMatchObject({limit:2});
    balanceReadFails = false;
    balances = [{mint:SHIELD_LAUNCH_MINT,raw:"1000000000000"}];
    expect(await dashboard(cookie)).toMatchObject({limit:20});
    expect((await add(third.address)).status).toBe(200);
  });

  it("keeps two wallets active after a downgrade, sends their reminder, then resumes the third on upgrade", async () => {
    const cookie = (await signIn()).headers.get("set-cookie")!.split(";")[0];
    const due = Date.now() + storage.REVIEW_AFTER_MS + 1000;
    for (const w of [signer,second,third]) await store.addWallet(signer.address,
      {network:"solana",address:w.address,label:"Savings"}, [{key:"p",label:"Approval"}]);
    const pending = await store.requestEmail(signer.address,"holder@example.test");
    await store.verifyEmail(pending!.token);
    balances = [];
    const free = await dashboard(cookie);
    expect(free.wallets).toHaveLength(3);
    const paused = free.wallets.filter((w:{paused:boolean})=>w.paused);
    expect(paused).toHaveLength(1);
    const io = { now:()=>due,check:vi.fn().mockResolvedValue([{key:"p",label:"Approval"}]),send:vi.fn() };
    expect(await runDetoxReview(store,io)).toBe(true);
    expect(io.check).toHaveBeenCalledTimes(2);
    expect(io.send.mock.calls[0][0].batch.lines).toHaveLength(2);
    expect(io.send.mock.calls[0][0].batch.lines.map((l:{walletId:string})=>l.walletId)).not.toContain(paused[0].id);
    balances = [{mint:SHIELD_LAUNCH_MINT,raw:"1000000000000"}];
    expect(await runDetoxReview(store,io)).toBe(true);
    expect(io.send.mock.calls[1][0].batch.lines[0].walletId).toBe(paused[0].id);
  });

  it("signs in, confirms consent explicitly, and emails one 30-day digest of only surviving permissions", async () => {
    const response = await signIn();
    expect(response.status).toBe(200);
    expect(mainnet.finalizedMainnetRpc).not.toHaveBeenCalled();
    const cookieHeader = response.headers.get("set-cookie")!;
    expect(cookieHeader).toContain("HttpOnly");
    expect(cookieHeader).toMatch(/samesite=strict/i);
    const cookie = cookieHeader.split(";")[0];
    expect(cookie).toContain(SESSION_COOKIE);
    for (const [index,w] of [signer,second,third].entries()) {
      expect((await post("add-wallet",{network:"solana",address:w.address,label:"Wallet " + index},cookie)).status).toBe(200);
    }
    const before = await dashboard(cookie);
    expect(before.wallets).toHaveLength(3);
    expect((await dashboard()).wallets).toEqual([]);
    const enrollment = await post("set-email",{email:"holder@example.test"},cookie);
    expect(enrollment.status).toBe(200);
    expect(await enrollment.json()).toMatchObject({verificationSent:true});
    const [verification] = getMail();
    const token = new URL(verification.text.match(/https?:\/\/\S+\?verify=[\w-]+/)![0]).searchParams.get("verify");
    // An email scanner following the GET must never confirm consent.
    await GET(new NextRequest(endpoint + "?verify=" + token));
    expect((await dashboard(cookie)).emailVerified).toBe(false);
    expect((await post("verify-email",{token})).status).toBe(200);
    expect((await dashboard(cookie)).emailVerified).toBe(true);
    const existing = await post("set-email",{email:"holder@example.test"},cookie);
    expect(await existing.json()).toMatchObject({ok:true,verificationSent:false});
    expect(getMail()).toHaveLength(1);

    const due = Math.max(...before.wallets.map((row:{dueAt:number}) => row.dueAt));
    let now = due - 1;
    const io = { now:() => now, check:recheckPermissions, send:sendDigest };
    expect(await runDetoxReview(store,io)).toBe(false);
    now = due + 86_400_000;
    revoked.add(third.address);
    expect(await runDetoxReview(store,io)).toBe(true);
    expect(await runDetoxReview(store,io)).toBe(false);
    const messages = getMail();
    expect(messages).toHaveLength(2); // opt-in + a single digest across wallets
    const digest = messages.find(m => m.subject !== verification.subject)!;
    expect(digest.to).toBe("holder@example.test");
    for (const w of [signer,second]) expect(digest.text).toContain(w.address.slice(0,7));
    expect(digest.text).not.toContain(third.address.slice(0,7));
    const after = await dashboard(cookie);
    expect(after.email).toBeNull();
    expect(after.wallets.every((w:{reviewedAt:number|null}) => w.reviewedAt === now)).toBe(true);
    expect(after.wallets.find((w:{address:string}) => w.address === third.address).activeCount).toBe(0);
    expect(after.wallets.find((w:{address:string}) => w.address === signer.address).permissions[0].label).toContain("USDC");
    expect((await post("logout", {},cookie)).status).toBe(200);
    expect((await dashboard(cookie)).holder).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("isolates signed holder accounts and checks the request origin", async () => {
    expect((await post("add-wallet",{address:signer.address,network:"solana",holder:signer.address})).status).toBe(401);
    expect((await post("challenge",{holder:signer.address},"","https://example.org")).status).toBe(403);
    const cookie = (await signIn()).headers.get("set-cookie")!.split(";")[0];
    const add = await post("add-wallet",{address:signer.address,network:"solana"},cookie);
    expect(add.status).toBe(200);
    const {wallet:item} = await add.json();
    expect(item.reminder).toEqual(DEFAULT_REMINDER);
    expect((await post("add-wallet",{address:signer.address,network:"solana"},cookie)).status).toBe(409);
    const other = (await signIn(second)).headers.get("set-cookie")!.split(";")[0];
    expect((await dashboard(other)).wallets).toHaveLength(0);
    expect((await post("update-reminder",{id:item.id,reminder:{interval:1,unit:"months",scope:"all"}},other)).status).toBe(404);
    expect((await post("remove-wallet",{id:item.id},other)).status).toBe(404);
    expect((await post("remove-wallet",{id:item.id},cookie)).status).toBe(200);
    expect(getMail()).toHaveLength(0);
  });

  it("edits the schedule and scope, then delivers a digest only for approvals that still match", async () => {
    const cookie = (await signIn()).headers.get("set-cookie")!.split(";")[0];
    const input = { address:signer.address, network:"solana" };
    const reminder = { interval:2, unit:"weeks", scope:"unlimited" };
    const invalid = await post("add-wallet",{...input,reminder:{...reminder,interval:1.5}},cookie);
    expect(await invalid.json()).toMatchObject({code:"invalid_reminder"});
    const { wallet: original } = await (await post("add-wallet", input, cookie)).json();
    const choices = [signer, second];
    for (const w of choices) delegation.set(w.address, "18446744073709551615");
    expect((await post("update-reminder",{id:original.id,reminder},cookie)).status).toBe(200);
    expect((await post("add-wallet",{...input,address:second.address,reminder},cookie)).status).toBe(200);
    const { wallets } = await dashboard(cookie);
    for (const row of wallets) expect(row).toMatchObject({ reminder, permissionCount:1 });
    const due = Math.max(...wallets.map((row:{dueAt:number}) => row.dueAt));
    expect(due).toBeGreaterThanOrEqual(original.dueAt - 16 * REMINDER_DAY_MS);
    expect(due).toBeLessThan(original.dueAt);

    await post("set-email",{email:"holder@example.test"},cookie);
    const [verification] = getMail();
    const token = verification.text.match(/\?verify=([\w-]+)/)![1];
    expect((await post("verify-email",{token})).status).toBe(200);
    const io = { now:() => due - 1, check:recheckPermissions, send:sendDigest };
    expect(await runDetoxReview(store,io)).toBe(false);
    delegation.set(second.address,"1000000");
    expect(await runDetoxReview(store,{...io,now:() => due + REMINDER_DAY_MS})).toBe(true);
    const digest = getMail().find(m => m.subject === "Your SolShield wallet permission review")!;
    expect(digest.text).toContain("2 weeks · Unlimited approvals");
    expect(digest.text).toContain(signer.address.slice(0,7));
    expect(digest.text).not.toContain(second.address.slice(0,7));
  });

  it("serves private before-and-after evidence to the terminal without exposing email or starting a new scan", async () => {
    const cookie = (await signIn()).headers.get("set-cookie")!.split(";")[0];
    const other = (await signIn(second)).headers.get("set-cookie")!.split(";")[0];
    const created = (await store.addWallet(signer.address, {address: signer.address, network:"solana", label:"My wallet"},
      [{key:"first",label:"USDC delegate"},{key:"second",label:"Another delegate"}]));
    (await store.requestEmail(signer.address, "holder@example.test"));
    const read = (session: string) => GET(new NextRequest(endpoint + "?view=terminal&holder=" + signer.address, {headers:{cookie:session}}));
    const response = await read(cookie);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const before = await response.json();
    expect(before).not.toHaveProperty("email");
    expect(before.wallets[0].activeCount).toBeNull();
    const check = vi.fn(async () => [{key:"first",label:"USDC delegate"}]);
    await runDetoxReview(store,{now:()=>created.dueAt + 1, check, send:vi.fn()});
    const after = await (await read(cookie)).json();
    expect(after.wallets[0].baselinePermissions.map((p:{key:string})=>p.key)).toEqual(["first","second"]);
    expect(after.wallets[0].permissions.map((p:{key:string})=>p.key)).toEqual(["first"]);
    expect((await (await read(other)).json()).wallets).toEqual([]);
    expect((await (await read("")).json()).wallets).toEqual([]);
    expect(check).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
});
