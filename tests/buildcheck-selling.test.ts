import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { verifySolanaPoolSells } from "../src/lib/buildcheck/solana-selling";
import { saleAmount, sellingCardRow } from "../src/lib/buildcheck/selling-presentation";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";

const address = (seed: number) => bs58.encode(Buffer.alloc(32, seed));
const [pool, user, mint, quoteMint, source, userQuote, vault, quoteVault] = [1,2,3,4,5,6,7,8].map(address);
const signature = bs58.encode(Buffer.alloc(64, 25));
const pump = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const swap = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const slot = 300;
const now = 1795845000;
const blockTime = now - 30;
const raw = "9007199254740993";
const data = Buffer.alloc(24);
Buffer.from("33e685a4017f83ad", "hex").copy(data);
data.writeBigUInt64LE(BigInt(raw), 8);
const scope = { mint, pool, program: swap, signature, slot, now };

function receipt(program = swap) {
  const balance = (accountIndex: number, owner: string, amount: string, asset: string) =>
    ({ accountIndex, owner, mint: asset, uiTokenAmount: { amount, decimals: 6 } });
  const transfer = (sourceAccount: string, destination: string, authority: string, amount: string, asset: string) => ({
    programId: token, stackHeight: 2, parsed: { type: "transferChecked",
      info: { mint: asset, source: sourceAccount, destination, authority, tokenAmount: { amount } } },
  });
  return {
    slot, blockTime,
    transaction: { signatures: [signature], message: {
      accountKeys: [user, source, userQuote, vault, quoteVault].map((pubkey, i) => ({ pubkey, signer: i === 0 })),
      instructions: [{
        programId: program, accounts: program === pump
          ? [address(10), address(11), mint, pool, vault, source, user]
          : [pool, user, address(10), mint, quoteMint, source, userQuote, vault, quoteVault],
        data: bs58.encode(data), stackHeight: 1,
      }],
    } },
    meta: { err: null as unknown, fee: 5000, preBalances: [10000], postBalances: [6000],
      preTokenBalances: [balance(1,user,raw,mint),balance(2,user,"0",quoteMint),balance(3,pool,"0",mint),balance(4,pool,"300",quoteMint)],
      postTokenBalances: [balance(1,user,"0",mint),balance(2,user,"120",quoteMint),balance(3,pool,raw,mint),balance(4,pool,"175",quoteMint)],
      innerInstructions: [{ index: 0, instructions: [
        transfer(source,vault,user,raw,mint), transfer(quoteVault,userQuote,pool,"120",quoteMint),
      ] }],
    },
  };
}

describe("verified Solana sale receipts", () => {
  it("matches the signed PumpSwap sale, two token movements and exact raw amount", () => {
    expect(verifySolanaPoolSells(receipt(), scope)).toEqual([{ signature, slot, blockTime, wallet: user, amountRaw: raw, decimals: 6 }]);
    expect(saleAmount(verifySolanaPoolSells(receipt(), scope)[0])).toBe("9,007,199,254.740993");
  });

  it("matches a Pump.fun sale with native proceeds after adding back the fee payer fee", () => {
    const tx = receipt(pump);
    tx.meta.innerInstructions[0].instructions.pop();
    expect(verifySolanaPoolSells(tx, { ...scope, program: pump })[0]?.wallet).toBe(user);
    tx.meta.postBalances[0] = 5000;
    expect(verifySolanaPoolSells(tx, { ...scope, program: pump })).toEqual([]);
  });

  it.each<[string, (tx: ReturnType<typeof receipt>) => void]>([
    ["a transfer to a pool without a swap instruction", tx => { tx.transaction.message.instructions[0].data = bs58.encode(Buffer.alloc(24)); }],
    ["a liquidity or buy instruction", tx => { tx.transaction.message.instructions[0].data = bs58.encode(Buffer.from("66063d1201daebea" + "00".repeat(16), "hex")); }],
    ["a failed transaction", tx => { tx.meta.err = { error: true }; }],
    ["another pool", tx => { tx.transaction.message.instructions[0].accounts[0] = address(15); }],
    ["a wallet that did not sign", tx => { tx.transaction.message.accountKeys[0].signer = false; }],
    ["an unrelated quote payout", tx => { tx.meta.innerInstructions[0].instructions[1].stackHeight = 3; }],
    ["a different quote recipient", tx => { tx.meta.postTokenBalances[1].owner = address(15); }],
    ["another transfer affecting the vault credit", tx => { tx.meta.postTokenBalances[2].uiTokenAmount.amount = "1"; }],
    ["a receipt outside the sample window", tx => { tx.blockTime = now - 86401; }],
  ])("does not report %s", (_, mutate) => {
    const tx = receipt();
    mutate(tx);
    expect(verifySolanaPoolSells(tx, scope)).toEqual([]);
  });

  it("only uses the transfers inside the nested sale's own invocation", () => {
    const tx = receipt();
    const sale = tx.transaction.message.instructions[0];
    const transfers = tx.meta.innerInstructions[0].instructions;
    sale.stackHeight = 2;
    transfers.forEach(transfer => { transfer.stackHeight = 3; });
    tx.transaction.message.instructions[0] = { ...sale, programId: address(19), stackHeight: 1 };
    const group = tx.meta.innerInstructions[0] as { instructions: unknown[] };
    group.instructions = [sale, ...transfers];
    expect(verifySolanaPoolSells(tx, scope)).toHaveLength(1);
    group.instructions = [sale, transfers[0], { programId: address(20), stackHeight: 2 }, transfers[1]];
    expect(verifySolanaPoolSells(tx, scope)).toEqual([]);
  });

  it("distinguishes an empty sample from missing data and leaves non-Solana cards alone", () => {
    const selling = { venue: "PumpSwap", status: "sampled", receipts: [], inspected: 10, pool, checkedAt: "2026-11-28T05:00:00Z" };
    const report = { chain: { chainFamily: "solana", deep: { selling } } } as unknown as BuildCheckReport;
    expect(sellingCardRow(report)).toMatchObject({ value: "No sells verified" });
    selling.status = "partial";
    expect(sellingCardRow(report)).toMatchObject({ value: "Data incomplete" });
    const evm = { ...report, chain: { ...report.chain!, chainFamily: "evm" as const } };
    expect(sellingCardRow(evm)).toBeUndefined();
  });
});
