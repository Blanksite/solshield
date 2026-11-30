import { describe, expect, it } from "vitest";
import { compareRecipientAddresses, validateRecipientAddress } from "../src/lib/recipient-check";

describe("Recipient Check", () => {
  it.each([
    "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
    "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
    "0x52908400098527886E0F7030069857D2E4169EE7",
  ])("matches EIP-55 and plain hex representations of %s", address => {
    const result = compareRecipientAddresses("evm", address, address.toLowerCase());
    expect(result.status).toBe("match");
    if (result.status !== "match") throw new Error("Expected an exact match");
    expect(result.edits).toBe(0);
    expect(result.columns.some(column => column.changed)).toBe(false);
    expect(result.expected).toBe(address.toLowerCase());
  });

  it("rejects an incorrect mixed-case checksum even when the address bytes would match", () => {
    const address = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
    const badChecksum = address.replace("Aeb", "aeb");
    expect(compareRecipientAddresses("evm", address, badChecksum)).toMatchObject({
      status: "invalid", expected: { ok: true }, actual: { ok: false, reason: "checksum" },
    });
  });

  it("accepts 32-byte Solana accounts including off-curve program addresses", () => {
    // PDA for the seed recipient-check-regression under the System Program.
    const pda = "6TPCooptWW9KwneekLPVQT2qMmZcqE9RaRPXyd8cA1R1";
    expect(validateRecipientAddress("solana", pda)).toEqual({ ok: true, address: pda });
    const system = "1".repeat(32);
    expect(validateRecipientAddress("solana", system)).toEqual({ ok: true, address: system });
    for (const invalid of ["1".repeat(31), "1".repeat(33), "0".repeat(32), system + "\u200B"]) {
      expect(validateRecipientAddress("solana", invalid)).toEqual({ ok: false, reason: "format" });
    }
  });

  it("highlights only the differing middle character on otherwise similar EVM recipients", () => {
    const expected = "0xa71c22222222222222222222222222222222b19f";
    const actual = "0xa71c22222222222222222322222222222222b19f";
    const result = compareRecipientAddresses("evm", expected, actual);
    expect(result.status).toBe("different");
    if (result.status !== "different") throw new Error("Expected two different addresses");
    expect(result.edits).toBe(1);
    expect(result.columns[23]).toEqual({ expected: "2", actual: "3", changed: true });
    expect(result.columns.filter(column => column.changed)).toHaveLength(1);
  });

  it("preserves letter case for Solana", () => {
    const first = "A" + "b".repeat(42);
    const second = first.slice(0, 19) + "B" + first.slice(20);
    const result = compareRecipientAddresses("solana", first, second);
    expect(result.status).toBe("different");
    if (result.status !== "different") throw new Error("Expected two different addresses");
    expect(result.columns.filter(column => column.changed)).toEqual([{ expected: "b", actual: "B", changed: true }]);
  });

  it("aligns a single insertion or deletion without highlighting the matching suffix", () => {
    const short = "A" + "b".repeat(20) + "e".repeat(22);
    const long = short.slice(0, 18) + "Z" + short.slice(18);
    for (const [expected, actual, missing, added] of [[short, long, "", "Z"], [long, short, "Z", ""]]) {
      const result = compareRecipientAddresses("solana", expected, actual);
      expect(result.status).toBe("different");
      if (result.status !== "different") throw new Error("Expected two different addresses");
      expect(result.edits).toBe(1);
      expect(result.columns[18]).toEqual({ expected: missing, actual: added, changed: true });
      expect(result.columns.filter(column => column.changed)).toHaveLength(1);
      expect(result.columns.map(column => column.expected).join("")).toBe(expected);
      expect(result.columns.map(column => column.actual).join("")).toBe(actual);
    }
  });

  it("validates both inputs against the selected network", () => {
    const solana = "11111111111111111111111111111111";
    const evm = "0x0000000000000000000000000000000000000001";
    expect(compareRecipientAddresses("solana", solana, evm)).toMatchObject({
      status: "invalid", expected: { ok: true }, actual: { ok: false, reason: "format" },
    });
    expect(compareRecipientAddresses("evm", solana, evm)).toMatchObject({
      status: "invalid", expected: { ok: false, reason: "format" }, actual: { ok: true },
    });
  });
});
