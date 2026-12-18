/// <reference path="../extension/src/chrome.d.ts" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { readSolTransferReviewCode } from "../src/lib/solana-review-comparison";
import type { ReviewDetails } from "../extension/src/types";

const extensionId = "test-extension";
const extensionUrl = (file: string) => `chrome-extension://${extensionId}/${file}`;
const popup = { id: extensionId, url: extensionUrl("popup.html") };
type Sender = { id: string; url: string; tab?: { id: number }; documentId?: string };
type Reply = { ok: boolean; error?: string; allow?: boolean; approvalMac?: string; snapshot?: { activeTab: { claimOnly: boolean } }; payload?: ReviewDetails };
type Listener = (msg: unknown, sender: Sender, respond: (value: Reply) => void) => unknown;

function storageArea() {
  const values = new Map<string, unknown>();
  return {
    get: async (keys: string | string[]) => Object.fromEntries([keys].flat().map(k => [k, values.get(k)])),
    set: async (items: Record<string, unknown>) => { for (const [key, value] of Object.entries(items)) values.set(key, value); },
    remove: async (key: string) => { values.delete(key); },
  };
}

describe("Claim Only in the Browser Guard service worker", () => {
  let listener: Listener;
  let onTabClosed: (id: number) => void;
  let active: { id: number; url: string };
  let reviewUrl: string;
  const session = storageArea();
  const local = storageArea();
  const noNetwork = vi.fn(async () => { throw new Error("Unexpected network access"); });

  async function startWorker() {
    vi.resetModules();
    vi.stubGlobal("chrome", {
      storage: { local, session },
      tabs: {
        query: async () => [active],
        onRemoved: { addListener: (cb: typeof onTabClosed) => { onTabClosed = cb; } },
      },
      runtime: {
        id: extensionId, getURL: extensionUrl,
        onMessage: { addListener: (cb: Listener) => { listener = cb; } },
      },
      windows: {
        create: async ({ url }: { url: string }) => { reviewUrl = url; return { id: 42 }; },
        remove: async () => {},
        onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    });
    await import("../extension/src/background");
  }

  const send = (message: unknown, sender: Sender = popup) =>
    new Promise<Reply>(resolve => listener(message, sender, resolve));
  const snapshot = async () => (await send({ type: "SOLSHIELD_GET_POPUP_STATE" })).snapshot!.activeTab;
  const toggle = (enabled: boolean, sender: Sender = popup, origin = new URL(active.url).origin) =>
    send({ type: "SOLSHIELD_SET_CLAIM_ONLY", tabId: active.id, origin, enabled }, sender);
  const pauseGuard = (paused: boolean) => send({ type: "SOLSHIELD_UPDATE_SETTINGS", settings: { enabled: !paused } });
  const website = () => ({ id: extensionId, url: active.url, tab: { id: active.id }, documentId: "doc-1" });
  const requestAccounts = (accountAccessOnly: boolean) => send({
    type: "SOLSHIELD_RUN_AUDIT", docSecretHex: "ab".repeat(32),
    payload: { requestId: crypto.randomUUID(), walletName: "Test wallet", walletMethod: "eth_requestAccounts",
      evmRequest: { method: "eth_requestAccounts", accountAccessOnly } },
  }, website());
  const finishReview = (allow: boolean) => send({
    type: "SOLSHIELD_REVIEW_FINISH", id: new URL(reviewUrl).searchParams.get("id"), allow,
  }, { id: extensionId, url: reviewUrl });
  async function getReview() {
    await vi.waitFor(() => expect(reviewUrl).toContain("review.html?"));
    const id = new URL(reviewUrl).searchParams.get("id");
    return send({ type: "SOLSHIELD_REVIEW_GET", id }, { id: extensionId, url: reviewUrl });
  }

  beforeEach(async () => {
    active = { id: 10, url: "http://localhost/claim" };
    reviewUrl = "";
    noNetwork.mockClear();
    vi.stubGlobal("fetch", noNetwork);
    await startWorker();
    await pauseGuard(false);
    onTabClosed(10);
    onTabClosed(11);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("requires the extension popup on the intended active web origin", async () => {
    expect((await snapshot()).claimOnly).toBe(false);
    expect((await toggle(true, website())).ok).toBe(false);
    expect((await toggle(true, popup, "https://other.example")).ok).toBe(false);
    active.url = extensionUrl("options.html");
    expect((await toggle(true)).ok).toBe(false);
    expect((await snapshot()).claimOnly).toBe(false);
  });

  it("keeps the choice across navigation and worker restart, isolates tabs and clears it on close", async () => {
    expect((await toggle(true)).ok).toBe(true);
    active.url = "https://next.example/claim";
    await startWorker();
    expect((await snapshot()).claimOnly).toBe(true);
    active.id = 11;
    expect((await snapshot()).claimOnly).toBe(false);
    onTabClosed(10);
    active.id = 10;
    expect((await snapshot()).claimOnly).toBe(false);
  });

  it("requires a new decision after a policy hold, including for a nonstandard account request", async () => {
    await toggle(true);
    const audit = requestAccounts(false);
    const review = await getReview();
    expect(review.payload?.claimOnly?.status).toBe("unknown");
    expect((await toggle(false)).ok).toBe(false);
    await finishReview(true);
    const reply = await audit;
    expect(reply.allow).toBe(false);
    expect(reply.approvalMac).toBeUndefined();
    expect(noNetwork).not.toHaveBeenCalled();
    expect((await toggle(false)).ok).toBe(true);
  });

  it("stops a 10,000 USDC approval locally even if the review sends an allow response", async () => {
    await toggle(true);
    const amount = 10_000_000_000n.toString(16).padStart(64, "0");
    const spender = "33".repeat(20).padStart(64, "0");
    const audit = send({
      type: "SOLSHIELD_RUN_AUDIT", docSecretHex: "ab".repeat(32),
      payload: { requestId: crypto.randomUUID(), walletName: "Test wallet", walletMethod: "eth_sendTransaction",
        evmRequest: { method: "eth_sendTransaction", chainId: "0x1", transactions: [{
          to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", data: "0x095ea7b3" + spender + amount,
        }] } },
    }, website());
    const review = await getReview();
    expect(review.payload?.claimOnly).toMatchObject({ status: "mismatch", summary: expect.stringContaining("10,000 USDC") });
    await finishReview(true);
    const reply = await audit;
    expect(reply.allow).toBe(false);
    expect(reply.approvalMac).toBeUndefined();
    expect(noNetwork).not.toHaveBeenCalled();
  });

  it("preserves the Wallet Incident code for a SOL transfer in a tab with Claim Only on", async () => {
    await toggle(true);
    const key = (value: number) => new PublicKey(new Uint8Array(32).fill(value));
    const source = key(1);
    const recipient = key(2);
    const transfer = new Transaction({ feePayer: source, recentBlockhash: key(3).toBase58() })
      .add(SystemProgram.transfer({ fromPubkey: source, toPubkey: recipient, lamports: 250_000_000 }));
    const raw = transfer.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    const audit = send({
      type: "SOLSHIELD_RUN_AUDIT", docSecretHex: "ab".repeat(32),
      payload: { requestId: crypto.randomUUID(), walletName: "Test wallet", walletMethod: "signTransaction",
        base64Transactions: [raw] },
    }, website());
    const review = await getReview();
    expect(review.payload?.claimOnly).toBeUndefined();
    expect(readSolTransferReviewCode(review.payload?.solTransferReviewCode ?? "")).toMatchObject({
      source: source.toBase58(), recipient: recipient.toBase58(), lamports: "250000000",
    });
    await finishReview(false);
    expect((await audit).allow).toBe(false);
  });

  it("preserves an active choice across a global pause and only permits new opt-ins while active", async () => {
    await toggle(true);
    await pauseGuard(true);
    expect((await requestAccounts(false)).allow).toBe(true);
    expect((await snapshot()).claimOnly).toBe(true);
    expect((await toggle(false)).ok).toBe(true);
    expect((await toggle(true)).ok).toBe(false);
    await pauseGuard(false);
    expect((await toggle(true)).ok).toBe(true);
  });
});
