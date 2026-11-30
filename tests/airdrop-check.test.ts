import { describe, it, expect, vi, afterEach } from "vitest";
import { Keypair, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createApproveCheckedInstruction } from "@solana/spl-token";
import { checkAirdrop, parseClaimInput } from "../src/lib/airdrop-check";
import { claimTransaction, mappedAction, publicClaimUrl } from "../src/lib/airdrop-action";
import { readClaimEffects } from "../src/lib/airdrop-effects";
import { simulateSolanaTransactionRpc, type JsonParsedAccountSnapshot } from "../src/lib/tx-simulator";

const wallet = Keypair.generate().publicKey, other = Keypair.generate().publicKey;
const w = wallet.toBase58(), to = other.toBase58(), system = SystemProgram.programId.toBase58();
const page = new URL("https://example.org/claim");
const metadata = { type: "action", title: "Claim", label: "Claim" };
function serialize(ix: TransactionInstruction) {
  return new Transaction({ feePayer: wallet, recentBlockhash: other.toBase58() }).add(ix)
    .serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}
const transfer = serialize(SystemProgram.transfer({ fromPubkey: wallet, toPubkey: other, lamports: 100000000 }));
function simulateFixture(error: unknown = null, missing = false) {
  const methods: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, req) => {
    const { method, params } = JSON.parse(req.body);
    methods.push(method);
    const snap = (lamports: number) => ({ lamports, owner: system, data: null });
    if (method === "getMultipleAccounts") return Response.json({ result: { context: { slot: 55 }, value: [snap(900000000), snap(100)] } });
    expect(method).toBe("simulateTransaction");
    expect(params[1].sigVerify).toBe(false);
    return Response.json({ result: { context: { slot: 55 }, value: { err: error, logs: [], fee: 5000,
      accounts: missing ? null : [snap(799995000), snap(100000100)] } } });
  }));
  return methods;
}
afterEach(() => vi.unstubAllGlobals());

describe("Airdrop Check", () => {
  it("checks a web link or wrapped Blink without treating a domain result as a claim verdict", async () => {
    const resolve = vi.fn().mockResolvedValue({ note: "No actual transaction." });
    const rpc = vi.fn();
    const result = await checkAirdrop(parseClaimInput({ kind: "link", input: "https://dial.to/?action=" + encodeURIComponent("solana-action:https://jup.ag/claim") }), { claimTransaction: resolve, simulate: rpc });
    expect(result).toMatchObject({ status: "link-only", domain: { hostname: "jup.ag" } });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("stops lookalikes before requesting a transaction or passing on a wallet address", async () => {
    const resolve = vi.fn();
    const result = await checkAirdrop(parseClaimInput({ kind: "link", input: "https://jup-ag-claim.xyz", wallet: w }), { claimTransaction: resolve, simulate: vi.fn() });
    expect(result.domain?.status).toBe("TYPOSQUAT_CRITICAL");
    expect(resolve).not.toHaveBeenCalled();
  });
  it.each(["http://example.org", "file:///a", "https://localhost/a", "https://127.0.0.1", "https://a:b@example.org", "https://example.org:3000"])("rejects unsupported link %s", u => {
    expect(() => publicClaimUrl(u)).toThrow();
  });
  it("validates the explicit public address and serialized payload", async () => {
    expect(() => parseClaimInput({ kind: "link", input: page.href, wallet: "bad!" })).toThrow();
    await expect(checkAirdrop(parseClaimInput({ kind: "transaction", input: "bm90LWEtdHg=" }))).rejects.toThrow(/Base64/);
  });
  it("discovers a same-origin Action for a normal URL, keeps query values, and sends only a public address", async () => {
    const read = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ rules: [{ pathPattern: "/c/*", apiPath: "/api/actions/*" }] })
      .mockResolvedValueOnce(metadata).mockResolvedValueOnce({ transaction: transfer });
    expect(await claimTransaction(new URL("https://example.org/c/test?event=7"), w, read)).toEqual({ tx: transfer });
    expect(read.mock.calls.at(-1)?.[0].href).toBe("https://example.org/api/actions/test?event=7");
    expect(read.mock.calls.at(-1)?.[1]).toBe(w);
    expect(mappedAction(page, [{ pathPattern: "/**", apiPath: "https://another.org/**" }])).toBeNull();
  });
  it.each([
    { disabled: true }, { links: { actions: [{ href: "https://another.org/build" }] } },
    { links: { actions: [{ href: "/a" }, { href: "/b" }] } }, { links: { actions: [{ href: "/sign", type: "message" }] } },
  ])("never builds a disabled, cross-site, ambiguous or message Action", async (extra) => {
    const read = vi.fn().mockResolvedValue({ ...metadata, ...extra });
    expect((await claimTransaction(page, w, read)).tx).toBeUndefined(); expect(read).toHaveBeenCalledTimes(1);
  });
  it("simulates a link with the selected wallet and shows exact SOL outflow and separate network fee", async () => {
    const methods = simulateFixture();
    const resolve = vi.fn().mockResolvedValue({ tx: transfer });
    const result = await checkAirdrop(parseClaimInput({ kind: "link", input: page.href, wallet: w }), { claimTransaction: resolve, simulate: simulateSolanaTransactionRpc });
    expect(resolve.mock.calls[0][1]).toBe(w);
    expect(result).toMatchObject({ status: "simulated", perspective: "provided", effects: { feeLamports: 5000, effects: [{ asset: "SOL", amount: "-0.100005" }] } });
    expect(result.warnings.join(" ")).toContain("0.1 SOL");
    expect(methods.sort()).toEqual(["getMultipleAccounts", "simulateTransaction"]);
  });
  it("discards provider signatures before simulation and labels the sample-wallet perspective", async () => {
    const original = Buffer.from(transfer, "base64");
    original.fill(1, 1, 65);
    const resolve = vi.fn().mockResolvedValue({ tx: original.toString("base64") });
    const simulate = vi.fn<typeof simulateSolanaTransactionRpc>(async (unsigned) => {
      expect(Buffer.from(unsigned, "base64").subarray(1, 65)).toEqual(Buffer.alloc(64));
      return { status: "RPC_UNAVAILABLE", network: "mainnet", rpcError: "offline", unitsConsumed: null,
        balanceDiffs: [], authorityChanges: [], hiddenCpiPrograms: [], discoveredMints: [], tokenAudits: [], logsPreview: [] };
    });
    const result = await checkAirdrop(parseClaimInput({ kind: "link", input: page.href }), { claimTransaction: resolve, simulate });
    expect(simulate).toHaveBeenCalledOnce();
    expect(result.perspective).toBe("example"); expect(result.wallet).toBe(resolve.mock.calls[0][1]);
    expect(result.status).toBe("unverified");
  });
  it("marks missing RPC account snapshots partial, includes no committed effects for failed simulations", async () => {
    const input = parseClaimInput({ kind: "transaction", input: transfer });
    simulateFixture(null, true);
    expect((await checkAirdrop(input)).status).toBe("partial");
    simulateFixture({ InstructionError: [0, "InvalidArgument"] });
    const result = await checkAirdrop(input);
    expect(result.status).toBe("unverified"); expect(result.effects).toBeUndefined();
    expect(result.warnings.join(" ")).toContain("instruction");
  });
  it("shows a requested allowance even when RPC is offline", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const tx = serialize(createApproveCheckedInstruction(other, Keypair.generate().publicKey, other, wallet, 100000000n, 6));
    const result = await checkAirdrop(parseClaimInput({ kind: "transaction", input: tx }));
    expect(result.status).toBe("unverified"); expect(result.warnings.join(" ")).toContain("100 token");
  });
  it("handles newly created accounts, closed accounts, increased allowances, and sponsored fees from the selected wallet's perspective", () => {
    const token = (amount: string, owner: string, allowance: string): JsonParsedAccountSnapshot => ({
      lamports: 2039280, owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: {
        parsed: { info: { mint: other.toBase58(), owner, delegate: to, delegatedAmount: { amount: allowance }, tokenAmount: { decimals: 9, amount } } },
      },
    });
    const old = token("9007199254740995000", w, "1"), after = token("9007199254740995001", w, "1000000000");
    const out = readClaimEffects(w, to, ["a", "b", "c", "d"], [old, null, token("44", w, "0"), token("10", to, "0")],
      [after, token("111", w, "0"), null, token("4", to, "0")], 5000, false);
    expect(out.feePaidByWallet).toBe(false);
    expect(out.effects).toEqual(expect.arrayContaining([expect.objectContaining({ account: "a", amount: "0.000000001" }),
      expect.objectContaining({ kind: "delegate", amount: "1" }), expect.objectContaining({ kind: "account-funding", account: "b" }),
      expect.objectContaining({ kind: "balance", account: "c", amount: "-0.000000044" })]));
    expect(out.effects.some(e => e.account === "d")).toBe(false);
  });
});

