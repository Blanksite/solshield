// A machine translation must not silently change an address, URL or quoted quantity.
// Reject altered tokens and let the reader see the original evidence.
export function preservesEvidence(source: string, translated: string) {
  const values = (s: string) => (s.match(/https?:\/\/[^\s<>]+|0x[\da-fA-F]{8,}|\b[1-9A-HJ-NP-Za-km-z]{32,100}\b|\d+(?:[.,:/-]\d+)*|\$[A-Za-z][A-Za-z0-9_]*/g) ?? []).sort();
  const original = values(source), result = values(translated);
  return original.length === result.length && original.every((value, i) => value === result[i]);
}

