import { createApproveCheckedInstruction } from "@solana/spl-token";
import { AddressLookupTableAccount, Connection, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildExtensionVerdict } from "../src/lib/extension-verdict";
import { loadFinalizedSolTransferReview } from "../src/lib/solana-incident";
import { compareSolTransferReview, readSolTransferReviewCode } from "../src/lib/solana-review-comparison";
import { createSolTransferReviewCode, reviewSolanaInstruction } from "../src/lib/solana-transfer-review";

const key = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte));
const [payer, recipient, mint, tokenAccount, tableAddress] = [1, 2, 3, 4, 5].map(key);
const transfer = SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 123456789n });
const signatureBytes = new Uint8Array(64).fill(7);
const signature = bs58.encode(signatureBytes);

function build(ix: TransactionInstruction, blockhash = key(6), lookup?: AddressLookupTableAccount) {
  const tx = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash.toBase58(), instructions: [ix] });
  return new VersionedTransaction(lookup ? tx.compileToV0Message([lookup]) : tx.compileToLegacyMessage());
}

function review(tx: VersionedTransaction) {
  const raw = Buffer.from(tx.serialize()).toString("base64");
  const verdict = buildExtensionVerdict({ walletMethod: "signTransaction", hostname: "example.com", base64Transactions: [raw] });
  const { instructions } = verdict.localReports[0];
  return { code: createSolTransferReviewCode(raw, instructions), action: reviewSolanaInstruction(instructions[0]), verdict };
}

describe("Browser Guard local Solana review", () => {
  it("shows the recipient and exact lamports for a simple SOL transfer", () => {
    expect(review(build(transfer))).toMatchObject({
      action: { kind: "transfer", source: payer.toBase58(), recipient: recipient.toBase58(), lamports: "123456789" },
      code: expect.stringMatching(/^SS1\./),
    });
  });

  it("reads a checked token approval's delegate, mint and decimal-adjusted limit", () => {
    const tx = build(createApproveCheckedInstruction(tokenAccount, mint, recipient, payer, 42_125_000n, 6));
    const result = review(tx);
    expect(result.action).toEqual({ kind: "approval", account: tokenAccount.toBase58(), delegate: recipient.toBase58(),
      limit: "42.125", unit: "tokens", mint: mint.toBase58() });
    expect(result.code).toBeNull();
    expect(result.verdict.localReports[0].instructions[0].warnings.join(" ")).toContain(recipient.toBase58());
  });

  it("marks a v0 recipient loaded by an address table unresolved and omits the comparison code", () => {
    const table = new AddressLookupTableAccount({ key: tableAddress, state: {
      addresses: [recipient], deactivationSlot: 0xffffffffffffffffn, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0,
    } });
    expect(review(build(transfer, key(6), table))).toMatchObject({ action: { kind: "unresolved" }, code: null });
  });
});

describe("Wallet Incident finalized Solana review comparison", () => {
  afterEach(() => vi.restoreAllMocks());

  it("matches a finalized message and exact transfer fields, with its fee separate", async () => {
    const tx = build(transfer);
    const expected = readSolTransferReviewCode(review(tx).code!)!;
    const rpc = vi.spyOn(Connection.prototype, "getTransaction").mockResolvedValue({
      slot: 42, transaction: { message: tx.message, signatures: [signature] },
      meta: { err: null, fee: 5000, preBalances: [], postBalances: [] },
    });
    const record = (await loadFinalizedSolTransferReview(signature))!;
    expect(rpc).toHaveBeenCalledWith(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    expect(record.fee).toBe("0.000005");
    expect(compareSolTransferReview(expected, record)).toBe("matched");
    expect(compareSolTransferReview({ ...expected, lamports: "1" }, record)).toBe("different-transfer");
    expect(compareSolTransferReview(expected, { ...record, transfer: null })).toBe("unavailable");
  });

  it("distinguishes a changed blockhash and a failed execution from a successful match", async () => {
    const tx = build(transfer);
    const other = build(transfer, key(8));
    const expected = readSolTransferReviewCode(review(tx).code!)!;
    vi.spyOn(Connection.prototype, "getTransaction").mockResolvedValueOnce({
      slot: 42, transaction: { message: other.message, signatures: [signature] },
      meta: { err: null, fee: 5000, preBalances: [], postBalances: [] },
    }).mockResolvedValueOnce({
      slot: 42, transaction: { message: tx.message, signatures: [signature] },
      meta: { err: { InstructionError: [0, "InsufficientFunds"] }, fee: 5000, preBalances: [], postBalances: [] },
    });
    expect(compareSolTransferReview(expected, (await loadFinalizedSolTransferReview(signature))!)).toBe("different-message");
    expect(compareSolTransferReview(expected, (await loadFinalizedSolTransferReview(signature))!)).toBe("failed");
  });
});
