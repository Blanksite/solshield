import { u64, u128be } from "@solana/buffer-layout-utils";
import { createTransferInstruction, decodeTransferInstruction } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { toBigIntBE, toBigIntLE, toBufferBE, toBufferLE } from "bigint-buffer";
import { describe, expect, it } from "vitest";

describe("our own bigint-buffer", () => {
  it("reads and writes numbers in both orders", () => {
    for (const num of [0n, 1n, 255n, 256n, 10_102_925_000n, 2n ** 64n - 1n]) {
      expect(toBigIntLE(toBufferLE(num, 8))).toBe(num);
      expect(toBigIntBE(toBufferBE(num, 8))).toBe(num);
    }
    expect([...toBufferLE(258n, 4)]).toEqual([2, 1, 0, 0]);
    expect([...toBufferBE(258n, 4)]).toEqual([0, 0, 1, 2]);
    expect(toBigIntLE(Buffer.alloc(0))).toBe(0n);
  });
  it("leaves the bytes it reads alone", () => {
    const bytes = Buffer.from([1, 2, 3]);
    toBigIntLE(bytes);
    expect([...bytes]).toEqual([1, 2, 3]);
  });
  it("refuses what crashed the original, and never cuts a number off", () => {
    for (const bad of [null, undefined, "ff", 5]) expect(() => toBigIntLE(bad as never)).toThrow(TypeError);
    expect(() => toBufferLE(2n ** 64n, 8)).toThrow(RangeError);
    expect(() => toBufferBE(-1n, 8)).toThrow(RangeError);
  });
  it("is the one that the Solana libraries use", () => {
    const amount = 579_908_123_456n, [from, to, owner] = [1, 2, 3].map(n => new PublicKey(new Uint8Array(32).fill(n)));
    expect(decodeTransferInstruction(createTransferInstruction(from, to, owner, amount)).data.amount).toBe(amount);
    const layout = Buffer.alloc(16);
    u128be().encode(2n ** 100n, layout, 0);
    expect(u128be().decode(layout, 0)).toBe(2n ** 100n);
    expect(() => u64().encode(2n ** 64n, layout, 0)).toThrow(RangeError);
  });
});
