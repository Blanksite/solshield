import { describe, it, expect, vi } from "vitest";
import bs58 from "bs58";
import { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { getTransactionDecoder } from "@solana/transactions";
import { getCompiledTransactionMessageDecoder } from "@solana/transaction-messages";
import examples from "../src/app/privacy-check/examples.json";
import { inspectRingTransaction } from "../src/lib/rings-inspector";
import { ringVisibility } from "../src/lib/rings-visibility";
import { explainRingVisibility, parsePrivacyQuestion } from "../src/lib/rings-explanation";

function fixtureInstruction() {
  const tx = getTransactionDecoder().decode(Buffer.from(examples[0].base64, "base64"));
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  if (msg.version !== 1) throw new Error("Expected v1 receipt");
  const payload = msg.instructionPayloads[0];
  const payer = new PublicKey(msg.staticAccounts[0]);
  const instruction = new TransactionInstruction({
    programId: new PublicKey(msg.staticAccounts[msg.instructionHeaders[0].programAccountIndex]),
    keys: payload.instructionAccountIndices.map(index => ({
      pubkey: new PublicKey(msg.staticAccounts[index]), isSigner: index === 0,
      isWritable: index < msg.staticAccounts.length - msg.header.numReadonlyNonSignerAccounts,
    })),
    data: Buffer.from(payload.instructionData),
  });
  return { payer, instruction, blockhash: msg.lifetimeToken };
}

function unsigned(options: { version?: 0; mutate?: (instruction: TransactionInstruction) => void; extra?: boolean } = {}) {
  const { payer, instruction, blockhash } = fixtureInstruction();
  options.mutate?.(instruction);
  const instructions = [instruction];
  if (options.extra) instructions.push(new TransactionInstruction({ programId: PublicKey.default, keys: [], data: Buffer.from([0]) }));
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions });
  const compiled = options.version === 0 ? msg.compileToV0Message() : msg.compileToLegacyMessage();
  return Buffer.from(new VersionedTransaction(compiled).serialize()).toString("base64");
}

describe("Default Ring local preview", () => {
  it.each(examples)("recognizes the finalized $kind example and matches its explorer signature", fixture => {
    expect(inspectRingTransaction(fixture.base64).operation).toBe(fixture.kind);
    const decoded = getTransactionDecoder().decode(Buffer.from(fixture.base64, "base64"));
    const firstSignature = Object.values(decoded.signatures)[0];
    expect(firstSignature && bs58.encode(firstSignature)).toBe(fixture.signature);
  });
  it("reports the four payment fields for each supported rail", () => {
    expect(ringVisibility("transfer")).toEqual({ sender: "Public", recipient: "Public", asset: "Encrypted", amount: "Encrypted" });
    expect(Object.values(ringVisibility("withdrawal"))).toEqual(Array(4).fill("Public"));
    expect(Object.values(ringVisibility("unverified"))).toEqual(Array(4).fill("Unverified"));
  });
  it("reads unsigned legacy and v0 payments", () => {
    expect(inspectRingTransaction(unsigned()).operation).toBe("transfer");
    expect(inspectRingTransaction(unsigned({ version: 0 })).operation).toBe("transfer");
  });
  it("leaves mixed payments, plaintext output slots, and unsupported Rings instructions unverified", () => {
    const alteredSlot = unsigned({ mutate: ix => {
      const index = ix.data.indexOf(Buffer.from([1, 84, 0, 0, 0, 3, 4]));
      expect(index).toBeGreaterThan(0);
      ix.data[index] = 0;
    } });
    for (const value of [unsigned({ extra: true }), alteredSlot, unsigned({ mutate: ix => { ix.data[0] = 15; } })]) {
      expect(inspectRingTransaction(value).operation).toBe("unverified");
    }
  });
  it("rejects malformed input and leaves truncated transactions unverified", () => {
    for (const text of [" ", "http://example.org", "a===", "a".repeat(8193)]) expect(() => inspectRingTransaction(text)).toThrow();
    for (const buf of [Buffer.from([255]), Buffer.from(examples[0].base64,"base64").subarray(0, 100)]) {
      expect(inspectRingTransaction(buf.toString("base64")).operation).toBe("unverified");
    }
  });
});

describe("Venice privacy boundary", () => {
  it("allows only the two enumerated fields", () => {
    expect(parsePrivacyQuestion({ operation: "transfer", question: "amount" })).toEqual({ operation: "transfer", question: "amount" });
    for (const bad of [null, [], { operation: "transfer", question: "custom" }, { operation: "withdrawal", question: "overview", address: "anything" }]) {
      expect(parsePrivacyQuestion(bad)).toBeNull();
    }
  });
  it("sends only fixed classifications, the preset question and fixed facts", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({ facts: ["payment", "implication"] }) } }] }));
    const result = await explainRingVisibility("transfer", "amount", "test-api-key", mock);
    expect(result.source).toBe("venice");
    const body = JSON.parse(String(mock.mock.calls[0][1]?.body));
    expect(body).not.toHaveProperty("response_format");
    const prompt = JSON.parse(body.messages[1].content);
    expect(Object.keys(prompt).sort()).toEqual(["facts", "operation", "question", "visibility"]);
    expect(prompt.visibility).toEqual(ringVisibility("transfer"));
    expect(JSON.stringify(body)).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{32,}/);
    expect(result.text).toContain("encrypted");
  });
  it("preserves checked facts when Venice is unavailable or proposes its own verdict", async () => {
    const invalid = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [{ message: { content: '{"facts":["everything is private"]}' } }] }));
    expect((await explainRingVisibility("withdrawal", "amount", "key", invalid)).source).toBe("local");
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    expect((await explainRingVisibility("withdrawal", "amount", "key", offline)).text).toContain("exposes");
    expect((await explainRingVisibility("unverified","overview","key",offline)).source).toBe("local");
    expect(offline).toHaveBeenCalledTimes(1);
  });
});
