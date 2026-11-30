import { AddressLookupTableAccount, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { isPrivateBuildCheck } from "../src/lib/buildcheck/orchestrator";
import { parseBuildCheckInput } from "../src/lib/buildcheck/input-parser";
import { inspectEvmRpcRequest } from "../src/lib/evm-tx-parser";
import { encodeErc20ApproveZero } from "../src/lib/evm-security";
import { analyzeBase64Transaction } from "../src/lib/solana-parser";
import { auditTransactionWithVenice } from "../src/lib/venice-ai";

const payer = new PublicKey(new Uint8Array(32).fill(1));
const recipient = new PublicKey(new Uint8Array(32).fill(2));
const mint = recipient.toBase58();

describe("transaction review", () => {
  const msg = new TransactionMessage({
    payerKey: payer, recentBlockhash: payer.toBase58(),
    instructions: [SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 123_456 })],
  });

  it("reports the same transfer, amount and policy verdict for both supported wire formats", async () => {
    for (const message of [msg.compileToLegacyMessage(), msg.compileToV0Message()]) {
      const tx = new VersionedTransaction(message);
      const report = analyzeBase64Transaction(Buffer.from(tx.serialize()).toString("base64"));
      expect(report.instructions[0]).toMatchObject({ instructionName: "System::Transfer" });
      expect(report.estimatedSpendLamports).toBe(128_456);
      expect(report.balanceDeltas[0].deltaUiAmount).toBe(-0.000123456);
      const audit = await auditTransactionWithVenice(report, { maxDailyLamports: 200_000 });
      expect(audit.policyGuardVerdict.passesPolicy).toBe(true);
    }
  });

  it("shows a known amount and incomplete policy verification for an unresolved lookup destination", async () => {
    const lookup = new AddressLookupTableAccount({
      key: new PublicKey(new Uint8Array(32).fill(3)),
      state: { deactivationSlot: (1n << 64n) - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses: [recipient] },
    });
    const tx = new VersionedTransaction(msg.compileToV0Message([lookup]));
    const report = analyzeBase64Transaction(Buffer.from(tx.serialize()).toString("base64"));
    expect(report.estimatedSpendLamports).toBe(128_456);
    expect(report.instructions[0].warnings.join(" ")).toContain("unresolved");
    const audit = await auditTransactionWithVenice(report, { maxDailyLamports: 200_000 });
    expect(audit.policyGuardVerdict.passesPolicy).toBe(false);
  });

  it("shows both token standards for an offline zero-value approval", () => {
    const spender = "0x0000000000000000000000000000000000000001";
    const result = inspectEvmRpcRequest({ method: "eth_sendTransaction", transactions: [{ data: encodeErc20ApproveZero(spender) }] });
    expect(result.flags[0]).toMatchObject({ severity: "MEDIUM", spender, code: "AMBIGUOUS_ZERO_APPROVAL" });
    expect(result.flags[0].description).toContain("NFT #0");
    const input = encodeErc20ApproveZero(spender);
    const byAlias = inspectEvmRpcRequest({ method: "eth_sendTransaction", transactions: [{ input }] });
    expect(byAlias.flags).toEqual(result.flags);
    const conflict = inspectEvmRpcRequest({ method: "eth_sendTransaction", transactions: [{ input, data: "0x" }] });
    expect(conflict.flags[0].code).toBe("CONFLICTING_CALLDATA");
  });
});

describe("BuildCheck input sharing", () => {
  it.each([mint, "https://github.com/example/demo", `https://raydium.io/launchpad/token/?mint=${mint}`])("allows a single public target %s", input => {
    expect(isPrivateBuildCheck(parseBuildCheckInput(input), {})).toBe(false);
  });
  it.each([`${mint} personal note`, "please check https://github.com/example/demo", "github.com/example/demo?view=draft",
    "https://x.com/example/status/1234567#bookmark", `https://raydium.io/launchpad/token/?mint=${mint}&view=private`])("keeps contextual input request-local", input => {
    expect(isPrivateBuildCheck(parseBuildCheckInput(input), {})).toBe(true);
  });
});
