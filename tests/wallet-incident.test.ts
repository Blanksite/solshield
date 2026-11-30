import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import type { ParsedInstruction, ParsedTransactionWithMeta, TokenBalance } from "@solana/web3.js";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { analyzeIncident, validBase58 } from "../src/lib/solana-incident";

const account = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte));
const [payer, owner, delegate, source, destination, recipient, mint] = [1, 2, 3, 4, 5, 6, 7].map(account);
const signature = bs58.encode(new Uint8Array(64).fill(8));
const parsed = (programId: PublicKey, type: string, info: Record<string, unknown>): ParsedInstruction =>
  ({ program: "test", programId, parsed: { type, info } });

function token(accountIndex: number, wallet: PublicKey, amount: string): TokenBalance {
  return { accountIndex, owner: wallet.toBase58(), mint: mint.toBase58(), uiTokenAmount: { amount, decimals: 6, uiAmount: null } };
}

function fixture(instructions: ParsedInstruction[] = []): ParsedTransactionWithMeta {
  return {
    slot: 42,
    blockTime: 1_700_000_000,
    transaction: {
      signatures: [signature],
      message: {
        recentBlockhash: account(9).toBase58(), instructions,
        accountKeys: [payer, owner, delegate, source, destination, recipient, mint].map((pubkey, index) => ({
          pubkey, signer: index === 0 || index === 2, writable: index < 6,
        })),
      },
    },
    meta: {
      err: null, fee: 5000, innerInstructions: [],
      preBalances: [10_000, 50, 50, 2_000_000, 2_000_000, 50, 1_000_000],
      postBalances: [5000, 50, 50, 2_000_000, 2_000_000, 50, 1_000_000],
      preTokenBalances: [token(3, owner, "9007199254740993000"), token(4, recipient, "0")],
      postTokenBalances: [token(3, owner, "9007199254739743000"), token(4, recipient, "1250000")],
    },
  };
}

function transfer(program = TOKEN_PROGRAM_ID, authority = delegate) {
  return parsed(program, "transferChecked", {
    source: source.toBase58(), destination: destination.toBase58(), mint: mint.toBase58(),
    authority: authority.toBase58(), tokenAmount: { amount: "1250000", decimals: 6 },
  });
}

describe("Solana wallet incident evidence", () => {
  it("requires signatures and optional addresses to decode to distinct byte lengths", () => {
    expect(validBase58(signature, 64)).toBe(true);
    expect(validBase58(owner.toBase58(), 64)).toBe(false);
    expect(validBase58(owner.toBase58(), 32)).toBe(true);
    expect(validBase58("0".repeat(88), 64)).toBe(false);
    expect(validBase58("1".repeat(88), 64)).toBe(false);
  });

  it("reports an inner transfer authorized by a classic SPL delegate without naming the fee payer as the token authority", () => {
    const tx = fixture([parsed(account(19), "swap", {})]);
    tx.meta!.innerInstructions = [{ index: 0, instructions: [transfer()] }];
    const report = analyzeIncident(signature, tx, owner.toBase58());
    expect(report.walletObserved).toBe(true);
    expect(report.feePayer).toBe(payer.toBase58());
    expect(report.fee).toBe("0.000005");
    expect(report.signers).toEqual([payer.toBase58(), delegate.toBase58()]);
    expect(report.transfers).toEqual([expect.objectContaining({
      instruction: "1.1", amount: "1.25", sourceOwner: owner.toBase58(), destinationOwner: recipient.toBase58(),
      authority: delegate.toBase58(), authorityType: "delegate",
    })]);
    expect(report.transfers[0].approvalInstruction).toBeUndefined();
    expect(report.balances).toContainEqual(expect.objectContaining({ account: source.toBase58(), delta: "-1.25" }));
  });

  it("links an earlier approval in the same transaction but cannot derive a Token-2022 authority type from a mismatch alone", () => {
    const approval = parsed(TOKEN_2022_PROGRAM_ID, "approveChecked", {
      source: source.toBase58(), owner: owner.toBase58(), delegate: delegate.toBase58(), mint: mint.toBase58(),
      tokenAmount: { amount: "1250000", decimals: 6 },
    });
    const report = analyzeIncident(signature, fixture([transfer(TOKEN_2022_PROGRAM_ID), approval, transfer(TOKEN_2022_PROGRAM_ID)]), null);
    expect(report.transfers[0].authorityType).toBe("other");
    expect(report.transfers[1]).toMatchObject({ authorityType: "other", approvalInstruction: "2" });
    approval.programId = TOKEN_PROGRAM_ID;
    const classic = analyzeIncident(signature, fixture([approval, transfer()]), null);
    expect(classic.transfers[0]).toMatchObject({ authorityType: "delegate", approvalInstruction: "1" });
    expect(report.approvals).toEqual([expect.objectContaining({ action: "approve", instruction: "2", amount: "1.25" })]);
  });

  it("uses the new owner at execution and acknowledges missing inner instruction metadata", () => {
    const ownerChange = parsed(TOKEN_PROGRAM_ID, "setAuthority", {
      account: source.toBase58(), authority: owner.toBase58(), authorityType: "accountOwner", newAuthority: delegate.toBase58(),
    });
    const tx = fixture([ownerChange, transfer()]);
    expect(analyzeIncident(signature, tx, null).transfers[0]).toMatchObject({ sourceOwner: delegate.toBase58(), authorityType: "owner" });
    tx.meta!.innerInstructions = null;
    const partial = analyzeIncident(signature, tx, null);
    expect(partial.transfers[0].authorityType).toBe("unknown");
    expect(partial.notes[0]).toMatch(/Inner instructions were unavailable/);
  });

  it("does not report attempted SOL transfers as committed for a failed transaction", () => {
    const tx = fixture([parsed(SystemProgram.programId, "transfer", {
      source: owner.toBase58(), destination: recipient.toBase58(), lamports: 16_000_000_000,
    })]);
    expect(analyzeIncident(signature, tx, null).transfers[0]).toMatchObject({ asset: "sol", amount: "16" });
    tx.meta!.err = { InstructionError: [0, { Custom: 1 }] };
    expect(analyzeIncident(signature, tx, null)).toMatchObject({ status: "failed", transfers: [], approvals: [], balances: [], fee: "0.000005" });
  });
});
