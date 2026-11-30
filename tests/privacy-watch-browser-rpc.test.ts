import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialCheckpoint } from "../src/lib/privacy-watch-page";
import { MAINNET_GENESIS } from "../src/lib/rings-receipt-decode";
import { SHIELDED_POOL } from "../src/lib/rings-inspector";
import examples from "./fixtures/rings-mainnet-receipts.json";

const controller = () => new AbortController();
const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
const fixture = examples.withdrawal;
const listed = { signature: fixture.signature, slot: fixture.slot, err: null, confirmationStatus: "finalized" };
function stub(handle: (method: string, params: unknown[]) => Response) {
  const fn = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe("https://solana-rpc.publicnode.com");
    expect(init).toMatchObject({ method: "POST", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
    const {method, params} = JSON.parse(String(init?.body));
    if (method === "getGenesisHash") return reply(MAINNET_GENESIS);
    return handle(method, params);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());
describe("direct browser watch RPC", () => {
  it("reads the exact finalized public withdrawal with no Node Buffer", async () => {
    const {browserWatchPage, browserWatchSlot} = await import("../src/lib/privacy-watch-browser-rpc");
    const methods: string[] = [];
    stub((method, params) => {
      methods.push(method);
      if (method === "getSlot") { expect(params).toEqual([{commitment:"finalized"}]); return reply(fixture.slot); }
      if (method === "getSignaturesForAddress") {
        expect(params).toEqual([SHIELDED_POOL, {commitment:"finalized",limit:12}]); return reply([listed]);
      }
      expect(method).toBe("getTransaction");
      expect(params).toEqual([fixture.signature, {commitment:"finalized",encoding:"base64",maxSupportedTransactionVersion:1}]);
      return reply({slot:fixture.slot, meta:{err:null,fee:5000},transaction:[fixture.base64,"base64"]});
    });
    // Touch the fetch implementation first; Node's test Response shim may initialize Buffer.
    await browserWatchSlot(controller().signal);
    vi.stubGlobal("Buffer", undefined);
    const page = await browserWatchPage(SHIELDED_POOL, initialCheckpoint, controller().signal);
    expect(page).toMatchObject({checked:1, more:false, checkpoint:{head:fixture.signature}, items:[{
      signature:fixture.signature,slot:fixture.slot,feeSol:"0.000005",preview:{operation:"withdrawal",publicWithdrawalSol:"0.048"},
    }]});
    expect(methods).toEqual(["getSlot","getSignaturesForAddress","getTransaction"]);
  });
  it("validates mainnet before disclosing a wallet and makes no call for invalid input", async () => {
    const {browserWatchPage} = await import("../src/lib/privacy-watch-browser-rpc");
    const request = vi.fn<typeof fetch>(async()=>reply("different network"));
    vi.stubGlobal("fetch",request);
    await expect(browserWatchPage("bad",initialCheckpoint,controller().signal)).rejects.toThrow("address");
    expect(request).not.toHaveBeenCalled();
    await expect(browserWatchPage(SHIELDED_POOL,initialCheckpoint,controller().signal)).rejects.toThrow("mainnet");
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({method:"getGenesisHash",params:[]});
  });
  it("keeps the cursor on incomplete receipts, non-finalized history and oversized pages", async () => {
    const {browserWatchPage} = await import("../src/lib/privacy-watch-browser-rpc");
    for (const rows of [[listed], [{...listed,confirmationStatus:"confirmed"}], [listed,listed], Array(13).fill(listed)]) {
      stub(method=>reply(method==="getSignaturesForAddress" ? rows : null));
      await expect(browserWatchPage(SHIELDED_POOL,initialCheckpoint,controller().signal)).rejects.toThrow();
      expect(initialCheckpoint.head).toBe(null);
    }
  });
  it("honors retry instructions, caps exponential delay and cancels in-flight requests", async () => {
    const {browserWatchSlot,browserWatchRetryDelay} = await import("../src/lib/privacy-watch-browser-rpc");
    for (const [retry,delay] of [["180",180_000],["9000",600_000]] as const) {
      stub(()=>new Response("",{status:429,headers:{"Retry-After":retry}}));
      const err = await browserWatchSlot(controller().signal).catch(e=>e);
      expect(err.message).toContain("rate limit");
      expect(browserWatchRetryDelay(err,1)).toBe(delay);
    }
    expect(browserWatchRetryDelay(new Error(),2)).toBe(60_000);
    expect(browserWatchRetryDelay(new Error(),30)).toBe(600_000);
    const cancel=controller();
    vi.stubGlobal("fetch",vi.fn<typeof fetch>(async (_,init)=>new Promise((_,reject)=>{
      init!.signal!.addEventListener("abort",()=>reject(init!.signal!.reason),{once:true});
      cancel.abort();
    })));
    await expect(browserWatchSlot(cancel.signal)).rejects.toMatchObject({name:"AbortError"});
  });
  it("bounds actual response bytes even when the declared size is absent", async () => {
    const {browserWatchSlot} = await import("../src/lib/privacy-watch-browser-rpc");
    stub(()=>reply("x".repeat(5000)));
    await expect(browserWatchSlot(controller().signal)).rejects.toThrow("PublicNode");
  });
});
