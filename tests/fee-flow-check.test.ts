import bs58 from "bs58";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { checkFeeFlowClaim } from "../src/lib/buildcheck/fee-flow-check";
import type { FeeReceipt } from "../src/lib/buildcheck/fee-flow-receipts";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import { PUMP_PROGRAM_ID, pumpCurveForMint } from "../src/lib/holder-vaults";
import { MAINNET_GENESIS } from "../src/lib/rings-receipt-decode";

const pub = (n: number) => Keypair.fromSeed(Buffer.alloc(32, n)).publicKey.toBase58();
const sig = (n: number) => bs58.encode(Buffer.alloc(64, n));
const token = TOKEN_PROGRAM_ID.toBase58(), system = SystemProgram.programId.toBase58(), pump = PUMP_PROGRAM_ID.toBase58();
const wallet = pub(1), mint = new PublicKey(pub(2)), payer = pub(3);
const curve = pumpCurveForMint(mint).toBase58(), coin = mint.toBase58();
const derive = (seeds: Buffer[], pid = PUMP_PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, pid)[0].toBase58();
const config = derive([Buffer.from("sharing-config"), mint.toBuffer()], new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ"));
const vault = derive([Buffer.from("creator-vault"), new PublicKey(config).toBuffer()]);
const eventAuthority = derive([Buffer.from("__event_authority")]);
const ata = getAssociatedTokenAddressSync(mint, new PublicKey(wallet)).toBase58();
const curveAta = getAssociatedTokenAddressSync(mint, new PublicKey(curve), true).toBase58();
const report = { target: { chainFamily: "solana", mintAddress: coin }, chain: { mintAddress: coin },
  investigationSubjects: [{ kind: "fee-flow", source: "project-site", feeSharePercent: 50 }] } as BuildCheckReport;
const row = (n: number) => ({ slot: 100 + n, signature: sig(n), err: null, confirmationStatus: "finalized" });

function receipt(n: number, keys: string[], pre: number[], post: number[]): FeeReceipt {
  return { slot: 100 + n, blockTime: 1795000000 + n, transaction: { signatures: [sig(n)], message: {
    accountKeys: keys.map((pubkey, i) => ({ pubkey, signer: i === 0 })), instructions: [],
  } }, meta: { err: null, fee: 5000, preBalances: pre, postBalances: post, innerInstructions: [] } };
}
const bal = (index: number, owner: string, amount: number) => ({ accountIndex: index, owner, mint: coin,
  programId: token, uiTokenAmount: { amount: String(amount), decimals: 6 } });

function setup() {
  const fee = receipt(1, [payer, vault, wallet], [10000, 2000000000, 0], [5000, 1000000000, 1000000000]);
  const body = Buffer.alloc(182);
  [coin, curve, config].forEach((key, i) => new PublicKey(key).toBuffer().copy(body, 8 + 32 * i));
  body.writeUInt32LE(1, 136);
  new PublicKey(wallet).toBuffer().copy(body, 140);
  body.writeUInt16LE(10000, 172);
  body.writeBigUInt64LE(1000000000n, 174);
  fee.transaction!.message!.instructions = [{ programId: pump, data: bs58.encode(Buffer.from("a572670079cef751", "hex")),
    accounts: [coin, curve, config, vault, system, eventAuthority, pump, wallet] }];
  fee.meta!.innerInstructions = [{ index: 0, instructions: [{ programId: pump, accounts: [eventAuthority], stackHeight: 2,
    data: bs58.encode(Buffer.concat([Buffer.from("e445a52e51cb9a1da537817004b3ca28", "hex"), body])) }] }];

  const buy = receipt(2, [wallet, curve, curveAta, ata], [1000000000, 100, 100, 100], [499995000, 500000100, 100, 100]);
  const data = Buffer.alloc(25);
  Buffer.from("66063d1201daebea", "hex").copy(data);
  data.writeBigUInt64LE(10000000n, 8);
  data.writeBigUInt64LE(600000000n, 16);
  buy.transaction!.message!.instructions = [{ programId: pump, data: bs58.encode(data),
    accounts: [pub(9), payer, coin, curve, curveAta, ata, wallet, system, token] }];
  buy.meta!.innerInstructions = [{ index: 0, instructions: [
    { programId: system, stackHeight: 2, parsed: { type: "transfer", info: { source: wallet, destination: curve, lamports: 500000000 } } },
    { programId: token, stackHeight: 2, parsed: { type: "transferChecked", info: {
      source: curveAta, destination: ata, mint: coin, authority: curve, tokenAmount: { amount: "10000000", decimals: 6 } } } },
  ] }];
  buy.meta!.preTokenBalances = [bal(2, curve, 50000000), bal(3, wallet, 0)];
  buy.meta!.postTokenBalances = [bal(2, curve, 40000000), bal(3, wallet, 10000000)];

  const burn = receipt(3, [wallet, ata], [499995000, 100], [499990000, 100]);
  burn.transaction!.message!.instructions = [{ programId: token, parsed: { type: "burnChecked", info: {
    mint: coin, account: ata, authority: wallet, tokenAmount: { amount: "8000000", decimals: 6 } } } }];
  burn.meta!.preTokenBalances = [bal(1, wallet, 10000000)];
  burn.meta!.postTokenBalances = [bal(1, wallet, 2000000)];

  const indexes: Record<string, ReturnType<typeof row>[]> = { [config]: [row(1)], [wallet]: [row(3), row(2), row(1)], [ata]: [row(3), row(2)] };
  const txs: Record<string, FeeReceipt | null> = { [sig(1)]: fee, [sig(2)]: buy, [sig(3)]: burn };
  const rpc = vi.fn(async (method: string, params: unknown[]) => {
    expect(params[1]).toMatchObject({ commitment: "finalized" });
    if (method === "getSignaturesForAddress") return indexes[String(params[0])] ?? [];
    expect(method).toBe("getTransaction");
    return txs[String(params[0])];
  });
  return { fee, buy, burn, indexes, txs, rpc, run: () => checkFeeFlowClaim(report, { rpc }) };
}

describe("BuildCheck creator fees through a buyback and burn", () => {
  it("decodes a mint-specific distribution, an actual buy and a linked partial burn without extrapolating the pledged 50%", async () => {
    const result = await setup().run();
    expect(result.status).toBe("partial");
    expect(result.summary).toContain("One fee-funded purchase and burn is verified");
    expect(result.steps[0].detail).toContain("50%");
    expect(result.steps.filter(s => s.url).map(s => s.url)).toEqual([1, 2, 3].map(i => "https://solscan.io/tx/" + sig(i)));
    expect(result.steps.find(s => s.label === "Creator fee payout")?.detail).toContain("1 SOL reached " + wallet);
    expect(result.steps.find(s => s.label === "Source of purchase funds")?.detail).toContain("50% of this one distribution");
    expect(result.steps.find(s => s.label === "Payout through burn")).toMatchObject({ status: "verified", detail: expect.stringContaining("10 tokens bought and 8 of them burned") });
  });
  it("records a real purchase and burn separately when other SOL was present before the payout", async () => {
    const f = setup();
    f.fee.meta!.preBalances![2] += 5000; f.fee.meta!.postBalances![2] += 5000;
    f.buy.meta!.preBalances![0] += 5000; f.buy.meta!.postBalances![0] += 5000;
    const { steps } = await f.run();
    expect(steps.find(s => s.label === "Source of purchase funds")?.status).toBe("unverified");
    expect(steps.find(s => s.label === "Token burn")?.status).toBe("verified");
    expect(steps.at(-1)?.status).toBe("unverified");
  });
  it("reports a verified USDC payout with its receiving token account and leaves the quote-token buyback open", async () => {
    const f = setup(), usdc = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    const source = getAssociatedTokenAddressSync(usdc, new PublicKey(vault), true).toBase58();
    const destination = getAssociatedTokenAddressSync(usdc, new PublicKey(wallet)).toBase58();
    const ix = f.fee.transaction!.message!.instructions![0];
    ix.data = bs58.encode(Buffer.from("ffcb134ff444089f", "hex"));
    ix.accounts = [payer, coin, curve, config, vault, system, eventAuthority, pump, source, usdc.toBase58(), token, system, wallet, destination];
    const children = f.fee.meta!.innerInstructions![0].instructions;
    children[0].data = bs58.encode(Buffer.concat([bs58.decode(children[0].data!), usdc.toBuffer()]));
    children.unshift({ programId: token, stackHeight: 2, parsed: { type: "transferChecked",
      info: { authority: vault, source, destination, mint: usdc.toBase58(), tokenAmount: { amount: "1000000000", decimals: 6 } } } });
    const result = await f.run();
    expect(result.status).toBe("partial");
    expect(result.steps[1].detail).toContain("1000 USDC reached " + destination + " (owner " + wallet + ")");
    expect(result.steps[2].status).toBe("unsupported");
  });
  it.each(["generic transfer", "other mint", "wrong token recipient", "wrong payer", "wrong curve", "different signature", "failed buy", "expired"])("rejects a supposed purchase with %s", async mode => {
    const f = setup(), ix = f.buy.transaction!.message!.instructions![0];
    if (mode === "generic transfer") ix.programId = token;
    if (mode === "other mint") ix.accounts![2] = pub(12);
    if (mode === "wrong token recipient") f.buy.meta!.postTokenBalances![1].owner = payer;
    if (mode === "wrong payer") f.buy.meta!.innerInstructions![0].instructions[0].parsed!.info!.source = payer;
    if (mode === "wrong curve") ix.accounts![3] = payer;
    if (mode === "different signature") f.buy.transaction!.signatures = [sig(77)];
    if (mode === "failed buy") f.buy.meta!.err = { InstructionError: [0, "Failed"] };
    if (mode === "expired") f.buy.blockTime! += 8 * 86400;
    expect((await f.run()).steps.some(s => s.label === "Token purchase")).toBe(false);
  });
  it.each(["transfer to sink", "wrong mint", "wrong authority", "other account", "unreconciled", "fake program"])("rejects a supposed burn with %s", async mode => {
    const f = setup(), ix = f.burn.transaction!.message!.instructions![0], info = ix.parsed!.info!;
    if (mode === "transfer to sink") ix.parsed!.type = "transfer";
    if (mode === "wrong mint") info.mint = pub(8);
    if (mode === "wrong authority") info.authority = payer;
    if (mode === "other account") info.account = curveAta;
    if (mode === "unreconciled") f.burn.meta!.postTokenBalances![0].uiTokenAmount!.amount = "0";
    if (mode === "fake program") ix.programId = system;
    expect((await f.run()).steps.some(s => s.label === "Token burn")).toBe(false);
  });
  it("withholds attribution when the purchased account already held tokens or signature adjacency is missing", async () => {
    const f = setup();
    f.buy.meta!.preTokenBalances![1].uiTokenAmount!.amount = "1000";
    f.buy.meta!.postTokenBalances![1].uiTokenAmount!.amount = "10001000";
    f.burn.meta!.preTokenBalances![0].uiTokenAmount!.amount = "10001000";
    f.burn.meta!.postTokenBalances![0].uiTokenAmount!.amount = "2001000";
    expect((await f.run()).steps.at(-1)?.status).toBe("unverified");
    const g = setup();
    g.indexes[ata].pop();
    expect((await g.run()).steps.at(-1)?.status).toBe("unverified");
  });
  it("requires an authenticated Pump event even for cached payout pointers", async () => {
    const f = setup();
    f.fee.meta!.innerInstructions![0].instructions[0].accounts = [payer];
    const cached = { ...report, chain: { ...report.chain, mintAddress: coin, deep: { creatorFeeRoute: {
      history: { scope: "token", searchedAddress: config, payouts: [{ asset: "SOL", signature: sig(1), slot: 101 }] },
    } } } } as BuildCheckReport;
    expect(await checkFeeFlowClaim(cached, { rpc: f.rpc })).toMatchObject({ status: "unverified" });
    expect(f.rpc.mock.calls.filter(([method]) => method === "getSignaturesForAddress")).toHaveLength(0);
  });
  it("withholds attribution for same-slot ambiguity or extra program activity inside the buy", async () => {
    const f = setup();
    f.indexes[wallet].splice(1, 0, { ...row(12), slot: row(2).slot });
    expect((await f.run()).steps.find(s => s.label === "Source of purchase funds")?.status).toBe("unverified");
    const g = setup();
    g.buy.meta!.innerInstructions![0].instructions.push({ programId: pub(10), stackHeight: 3, accounts: [wallet] });
    expect((await g.run()).steps.find(s => s.label === "Source of purchase funds")?.status).toBe("unverified");
  });
  it("propagates the deadline to the finalized RPC and stops reading after cancellation", async () => {
    const controller = new AbortController();
    const rpc = vi.fn(async (_method: string, _params: unknown[], signal?: AbortSignal) => {
      expect(signal).toBe(controller.signal);
      controller.abort();
      return [row(1)];
    });
    expect((await checkFeeFlowClaim(report, { rpc, signal: controller.signal })).status).toBe("unavailable");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each(["getGenesisHash", "getSignaturesForAddress"])("cancels the underlying fetch during %s", async target => {
    const controller = new AbortController();
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    // Distinct mocked endpoints keep the genesis cache independent for each test.
    vi.stubEnv("SOLANA_RPC_URL", "https://" + target.toLowerCase() + ".example.invalid");
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const method = JSON.parse(String(init.body)).method;
      if (method !== target) {
        expect(method).toBe("getGenesisHash");
        return Response.json({ jsonrpc: "2.0", id: 1, result: MAINNET_GENESIS });
      }
      return new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
        started();
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = checkFeeFlowClaim(report, { signal: controller.signal });
      await ready;
      controller.abort();
      expect((await result).status).toBe("unavailable");
      expect(fetchMock.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("rejects an unfinalized or unavailable index and ignores unrelated chains", async () => {
    const f = setup();
    f.indexes[config][0].confirmationStatus = "confirmed";
    expect((await f.run()).status).toBe("unavailable");
    f.txs[sig(1)] = null;
    f.indexes[config][0].confirmationStatus = "finalized";
    expect((await f.run()).status).toBe("unavailable");
    expect((await checkFeeFlowClaim({ ...report, target: { ...report.target, chainFamily: "evm" } }, { rpc: f.rpc })).status).toBe("unsupported");
  });
});
