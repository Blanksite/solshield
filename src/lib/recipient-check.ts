import bs58 from "bs58";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

export type RecipientNetwork = "solana" | "evm";

export type RecipientAddressValidation =
  | { ok: true; address: string }
  | { ok: false; reason: "empty" | "format" | "checksum" };

export type RecipientColumn = { expected: string; actual: string; changed: boolean };

export type RecipientComparison =
  | { status: "invalid"; expected: RecipientAddressValidation; actual: RecipientAddressValidation }
  | { status: "match" | "different"; expected: string; actual: string; edits: number; columns: RecipientColumn[] };

/** Returns the canonical form used by both the contact store and the comparison. */
export function validateRecipientAddress(network: RecipientNetwork, raw: string): RecipientAddressValidation {
  if (typeof raw !== "string" || raw.length > 128) return { ok: false, reason: "format" };
  const text = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (!text) return { ok: false, reason: "empty" };
  if (network === "solana") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return { ok: false, reason: "format" };
    const bytes = bs58.decodeUnsafe(text);
    return bytes?.length === 32 && bs58.encode(bytes) === text
      ? { ok: true, address: text } : { ok: false, reason: "format" };
  }
  if (network !== "evm" || text.length !== 42 || !/^0x[0-9a-fA-F]{40}$/.test(text)) {
    return { ok: false, reason: "format" };
  }

  const hex = text.slice(2);
  const lower = hex.toLowerCase();
  if (hex !== lower && hex !== hex.toUpperCase()) {
    // EIP-55 hashes the ASCII lowercase hex digits, excluding the 0x prefix.
    const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
    for (let i = 0; i < hex.length; i++) {
      const required = parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
      if (hex[i] !== required) return { ok: false, reason: "checksum" };
    }
  }
  return { ok: true, address: "0x" + lower };
}

/** Align edits only after validation bounds both inputs to at most 44 ASCII characters. */
export function compareRecipientAddresses(network: RecipientNetwork, expectedRaw: string, actualRaw: string): RecipientComparison {
  const expectedResult = validateRecipientAddress(network, expectedRaw);
  const actualResult = validateRecipientAddress(network, actualRaw);
  if (!expectedResult.ok || !actualResult.ok) return { status: "invalid", expected: expectedResult, actual: actualResult };
  const expected = expectedResult.address;
  const actual = actualResult.address;
  const rows = expected.length + 1;
  const cols = actual.length + 1;
  const distance = Array.from({ length: rows }, () => new Uint8Array(cols));
  for (let i = 0; i < rows; i++) distance[i][actual.length] = expected.length - i;
  for (let j = 0; j < cols; j++) distance[expected.length][j] = actual.length - j;
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = actual.length - 1; j >= 0; j--) {
      distance[i][j] = expected[i] === actual[j] ? distance[i + 1][j + 1] : 1 + Math.min(
        distance[i + 1][j + 1], distance[i + 1][j], distance[i][j + 1],
      );
    }
  }

  const columns: RecipientColumn[] = [];
  let i = 0;
  let j = 0;
  while (i < expected.length || j < actual.length) {
    // Ties favor staying in the same column, then a missing character.
    const same = expected[i] === actual[j];
    if (i < expected.length && j < actual.length && distance[i][j] === distance[i + 1][j + 1] + (same ? 0 : 1)) {
      columns.push({ expected: expected[i++], actual: actual[j++], changed: !same });
    } else if (i < expected.length && distance[i][j] === distance[i + 1][j] + 1) {
      columns.push({ expected: expected[i++], actual: "", changed: true });
    } else {
      columns.push({ expected: "", actual: actual[j++], changed: true });
    }
  }
  const edits = distance[0][0];
  return { status: edits === 0 ? "match" : "different", expected, actual, edits, columns };
}
