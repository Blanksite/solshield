import bs58 from "bs58";
import { getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { collectPumpFeePayouts } from "../src/lib/buildcheck/pump-fee-payouts";
import type { PumpCreatorFeeRoute } from "../src/lib/buildcheck/types";
import { PUMP_PROGRAM_ID, pumpCurveForMint } from "../src/lib/holder-vaults";

const base58 = (bytes: Buffer) => bs58.encode(bytes);
const key = (n: number) => Keypair.fromSeed(Buffer.alloc(32, n)).publicKey.toBase58();
const owner = key(1), other = key(2), mint = new PublicKey(key(3)), payer = key(4);
const pump = PUMP_PROGRAM_ID.toBase58();
const amm = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const fees = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";
const native = NATIVE_MINT.toBase58();
const derive = (seed: string, pubkey: string, program = pump) =>
  PublicKey.findProgramAddressSync([Buffer.from(seed), new PublicKey(pubkey).toBuffer()], new PublicKey(program))[0].toBase58();
const authority = (program: string) =>
  PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], new PublicKey(program))[0].toBase58();
const signature = base58(Buffer.alloc(64, 3));
const slot = 100_000;
const enc = (str: string) => base58(Buffer.from(str, "hex"));
const event = (eventType: string, body: Buffer, program = pump, depth = 2) => ({
  programId: program, accounts: [authority(program)], stackHeight: depth,
  data: base58(Buffer.concat([Buffer.from("e445a52e51cb9a1d" + eventType, "hex"), body])),
});
const curve = pumpCurveForMint(mint).toBase58();
const single: PumpCreatorFeeRoute = { slot: slot + 10, curve, graduated: false, status: "single",
  recipients: [{ address: owner, shareBps: 10000 }] };
const config = derive("sharing-config", mint.toBase58(), fees);
const shared: PumpCreatorFeeRoute = { ...single, status: "shared", sharingConfig: config };

function fixture(instruction: object, children: object[], balances: { key: string; pre: number; post: number }[] = []) {
  return {
    slot, blockTime: 1_795_000_000,
    transaction: { signatures: [signature], message: { instructions: [instruction], accountKeys: balances.map(row => ({ pubkey: row.key })) } },
    meta: { err: null, fee: 5000, innerInstructions: [{ index: 0, instructions: children }],
      preBalances: balances.map(row => row.pre), postBalances: balances.map(row => row.post) },
  };
}

function nativeCollect(amount: bigint) {
  const vault = derive("creator-vault", owner);
  const data = Buffer.alloc(80); // Native SOL is represented by a zero quote pubkey in the V2 event.
  new PublicKey(owner).toBuffer().copy(data, 8);
  data.writeBigUInt64LE(amount, 40);
  return fixture({ programId: pump, data: enc("cf118af204221338"), accounts: [owner, other, vault, payer, native] },
    [event("7a027f010ebf0caf", data)]);
}

const status = { slot, signature, err: null, confirmationStatus: "finalized" };
function run(tx: unknown, route = single, signatures: unknown = [status]) {
  const rpc = vi.fn(async (method: string) => method === "getSignaturesForAddress" ? signatures : tx);
  return { rpc, output: collectPumpFeePayouts(mint, route, rpc as Parameters<typeof collectPumpFeePayouts>[2]) };
}

describe("finalized Pump creator payouts", () => {
  it("decodes the exact native SOL amount once and keeps creator scope", async () => {
    const { output, rpc } = run(nativeCollect(30_883_296n), single, [status, status]);
    expect(await output).toMatchObject({ scope: "creator", sampled: 1, requested: 1, read: 1, payouts: [{
      asset: "SOL", program: "Pump.fun", signature, slot,
      recipients: [{ address: owner, destination: owner, amountRaw: "30883296" }],
    }] });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("getTransaction", [signature,
      { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }], 2200);
  });

  it("discards zero, failed, unfinalized, and mismatched signatures", async () => {
    const tx = nativeCollect(1n);
    for (const candidate of [nativeCollect(0n), { ...tx, meta: { ...tx.meta, err: { error: "failed" } } },
      { ...tx, slot: slot - 1 }, { ...tx, transaction: { ...tx.transaction, signatures: [key(5)] } }]) {
      expect((await run(candidate).output)?.payouts).toEqual([]);
    }
    expect((await run(tx, single, [{ ...status, confirmationStatus: "confirmed" }]).output)?.requested).toBe(0);
    expect((await run(tx, single, [{ ...status, err: { error: "failed" } }]).output)?.requested).toBe(0);
  });

  it("rejects a lookalike event outside its canonical instruction and event authority", async () => {
    const tx = nativeCollect(1n);
    Object.assign(tx.meta.innerInstructions[0].instructions[0], { accounts: [other] });
    expect((await run(tx).output)?.payouts).toEqual([]);
    const nested = nativeCollect(1n);
    Object.assign(nested.meta.innerInstructions[0].instructions[0], { stackHeight: 3 });
    expect((await run(nested).output)?.payouts).toEqual([]);
  });

  it("matches a PumpSwap event to the actual WSOL transfer and ATA ownership", async () => {
    const vault = derive("creator_vault", owner, amm);
    const source = getAssociatedTokenAddressSync(NATIVE_MINT, new PublicKey(vault), true).toBase58();
    const destination = getAssociatedTokenAddressSync(NATIVE_MINT, new PublicKey(owner)).toBase58();
    const body = Buffer.alloc(112);
    [owner, source, destination].forEach((address, i) => new PublicKey(address).toBuffer().copy(body, [8, 48, 80][i]));
    body.writeBigUInt64LE(1361469n, 40);
    const transferInfo = { authority: vault, source, destination, mint: native, tokenAmount: { amount: "1361469" } };
    const tx = fixture({ programId: amm, data: enc("a039592ab58b2b42"), accounts: [
      native, TOKEN_PROGRAM_ID.toBase58(), owner, vault, source, destination,
    ] }, [{ programId: TOKEN_PROGRAM_ID.toBase58(), stackHeight: 2, parsed: { type: "transferChecked", info: transferInfo } },
      event("e8f5c2eeeada3a59", body, amm)]);
    expect((await run(tx).output)?.payouts[0]).toMatchObject({ program: "PumpSwap", asset: "WSOL",
      recipients: [{ address: owner, destination, amountRaw: "1361469" }] });
    transferInfo.tokenAmount.amount = "1361468";
    expect((await run(tx).output)?.payouts).toEqual([]);
  });

  it("requires a matching SPL transfer for a Pump.fun USDC payout", async () => {
    const quote = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    const vault = new PublicKey(derive("creator-vault", owner));
    const source = getAssociatedTokenAddressSync(quote, vault, true).toBase58();
    const destination = getAssociatedTokenAddressSync(quote, new PublicKey(owner)).toBase58();
    const token = TOKEN_PROGRAM_ID.toBase58();
    const body = Buffer.alloc(80);
    new PublicKey(owner).toBuffer().copy(body, 8);
    body.writeBigUInt64LE(1_234_567n, 40);
    quote.toBuffer().copy(body, 48);
    const tx = fixture({ programId: pump, data: enc("cf118af204221338"),
      accounts: [owner, destination, vault.toBase58(), source, quote.toBase58(), token] },
    [{ programId: token, stackHeight: 2, parsed: { type: "transfer", info: {
      authority: vault.toBase58(), source, destination, amount: "1234567",
    } } }, event("7a027f010ebf0caf", body)]);
    expect((await run(tx).output)?.payouts[0]).toMatchObject({ program: "Pump.fun", asset: "USDC",
      recipients: [{ address: owner, destination, amountRaw: "1234567" }] });
    tx.meta.innerInstructions[0].instructions.shift();
    expect((await run(tx).output)?.payouts).toEqual([]);
  });

  it("reconciles who received a mint-specific distribution and refuses a same-transaction redistribution", async () => {
    const vault = derive("creator-vault", config);
    const body = Buffer.alloc(216);
    [mint.toBase58(), curve, config].forEach((address, i) => new PublicKey(address).toBuffer().copy(body, 8 + i * 32));
    body.writeUInt32LE(2, 136);
    new PublicKey(owner).toBuffer().copy(body, 140);
    new PublicKey(other).toBuffer().copy(body, 174);
    body.writeUInt16LE(7500, 172);
    body.writeUInt16LE(2500, 206);
    body.writeBigUInt64LE(100_000n, 208);
    const tx = fixture({ programId: pump, data: enc("a572670079cef751"),
      accounts: [mint.toBase58(), curve, config, vault, "", authority(pump), pump, owner, other] },
    [event("a537817004b3ca28", body)],
    [{ key: payer, pre: 10000, post: 5000 }, { key: vault, pre: 200000, post: 100000 },
      { key: owner, pre: 5000, post: 80000 }, { key: other, pre: 5000, post: 30000 }]);
    expect(await run(tx, shared).output).toMatchObject({ scope: "token", payouts: [{ asset: "SOL",
      recipients: [{ address: owner, amountRaw: "75000" }, { address: other, amountRaw: "25000" }] }] });
    tx.transaction.message.instructions.push({ parsed: { info: { source: owner, destination: other } } });
    expect((await run(tx, shared).output)?.payouts).toEqual([]);
  });

  it("reports an unavailable index separately from missing transaction detail", async () => {
    expect(await run(null, single, null).output).toMatchObject({ unavailable: true, requested: 0, payouts: [] });
    expect(await run(null).output).toMatchObject({ unavailable: false, requested: 1, read: 0, payouts: [] });
  });
});
