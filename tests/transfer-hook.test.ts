import { createInitializeTransferHookInstruction, createTransferCheckedInstruction, createTransferCheckedWithFeeInstruction, createTransferInstruction, createUpdateTransferHookInstruction, getExtraAccountMetaAddress, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { analyzeBase64Transaction } from "@/lib/solana-parser";

const key = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte));
const [source, mint, destination, owner, hook, extra, payer] = [1, 2, 3, 4, 5, 6, 7].map(key);
const list = getExtraAccountMetaAddress(mint, hook);
const meta = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: false });

function read(instruction: TransactionInstruction, after: AccountMeta[] = []) {
  instruction.keys.push(...after);
  const transaction = new Transaction({ feePayer: payer, recentBlockhash: key(9).toBase58() }).add(instruction);
  const report = analyzeBase64Transaction(transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"));
  return { hook: report.hasUnverifiedTransferHook, flags: report.threatFlags, name: report.instructions[0].instructionName, warning: report.instructions[0].warnings.join(" ") };
}
const checked = (signers: PublicKey[] = []) => createTransferCheckedInstruction(source, mint, destination, owner, 5n, 6, signers, TOKEN_2022_PROGRAM_ID);

/* Issue #33: the first account after the transfer's own four is often not the hook. */
describe("a Token-2022 transfer that runs a hook", () => {
  it("is found and named when the hook asks for extra accounts first", () => {
    const seen = read(checked(), [meta(SystemProgram.programId), meta(extra), meta(hook), meta(list)]);
    expect(seen.hook).toBe(true);
    expect(seen.flags).toMatchObject([{ code: "TOKEN_2022_UNVERIFIED_TRANSFER_HOOK", severity: "CRITICAL" }]);
    expect(seen.warning).toContain(hook.toBase58());
  });
  it("is found with only the hook, or the hook and its list", () => {
    for (const after of [[meta(hook)], [meta(hook), meta(list)]]) expect(read(checked(), after).warning).toContain(hook.toBase58());
  });
  it("is found when the accounts are shuffled, and then nobody is blamed by name", () => {
    const seen = read(checked(), [meta(hook), meta(list), meta(extra), meta(SystemProgram.programId)]);
    expect(seen.hook).toBe(true);
    expect(seen.warning).toContain("could not name");
    for (const address of [hook, extra, SystemProgram.programId]) expect(seen.warning).not.toContain(address.toBase58());
  });
  it("is found when only well-known programs are listed", () => {
    expect(read(checked(), [meta(SystemProgram.programId), meta(TOKEN_2022_PROGRAM_ID)]).hook).toBe(true);
  });
  it("can’t hide behind a signature of the hook program", () => {
    expect(read(checked(), [meta(hook, true)]).hook).toBe(true);
  });
  it("is found next to the co-signers of a multisig", () => {
    const seen = read(checked([key(20), key(21)]), [meta(extra), meta(hook), meta(list)]);
    expect(seen.warning).toContain(hook.toBase58());
  });
  it("is found in a transfer with a fee", () => {
    const fee = () => createTransferCheckedWithFeeInstruction(source, mint, destination, owner, 5n, 6, 1n, [], TOKEN_2022_PROGRAM_ID);
    expect(read(fee(), [meta(extra), meta(hook), meta(list)])).toMatchObject({ hook: true, name: "Token2022::TransferCheckedWithFee" });
    expect(read(fee())).toMatchObject({ hook: false, flags: [] });
  });
});

describe("a transfer without a hook", () => {
  it("stays quiet, also with co-signers", () => {
    expect(read(checked())).toMatchObject({ hook: false, flags: [] });
    expect(read(checked([key(20), key(21)]))).toMatchObject({ hook: false, flags: [] });
    expect(read(createTransferInstruction(source, destination, owner, 5n, [key(20), key(21), key(22)], TOKEN_2022_PROGRAM_ID))).toMatchObject({ hook: false, flags: [] });
  });
});

describe("putting a hook on a token", () => {
  it("is called out, whether it is new or a change", () => {
    for (const instruction of [createInitializeTransferHookInstruction(mint, owner, hook, TOKEN_2022_PROGRAM_ID), createUpdateTransferHookInstruction(mint, owner, hook, [], TOKEN_2022_PROGRAM_ID)]) {
      const seen = read(instruction);
      expect(seen.hook).toBe(true);
      expect(seen.flags).toMatchObject([{ severity: "HIGH" }]);
      expect(seen.warning).toContain(hook.toBase58());
    }
  });
  it("says nothing when the hook stays empty or is removed", () => {
    expect(read(createInitializeTransferHookInstruction(mint, owner, PublicKey.default, TOKEN_2022_PROGRAM_ID))).toMatchObject({ hook: false, name: "Token2022::InitializeTransferHook" });
    expect(read(createUpdateTransferHookInstruction(mint, owner, PublicKey.default, [], TOKEN_2022_PROGRAM_ID))).toMatchObject({ hook: false, name: "Token2022::UpdateTransferHook" });
  });
  it("doesn’t trust an instruction that was cut short", () => {
    expect(read(new TransactionInstruction({ programId: TOKEN_2022_PROGRAM_ID, keys: [meta(mint)], data: Buffer.from([36, 1, 7]) })).hook).toBe(true);
  });
});
