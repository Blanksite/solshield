import type { InterceptRequestPayload } from "./types";

// Hash the fields actually reviewed. Origin and document identity come from Chrome.
const stringify = JSON.stringify;
const isArray = Array.isArray;
const keys = Object.keys;
const ByteView = Uint8Array;
const hexDigits = "0123456789abcdef";
const encoder = new TextEncoder();
const encode = encoder.encode.bind(encoder);
const digest = globalThis.crypto?.subtle?.digest.bind(globalThis.crypto.subtle);

// Encode only JSON data. Calling JSON.stringify on a page-owned object would
// also invoke its inherited toJSON hook. Arrays mirror Chrome's JSON wire form.
function encodeData(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") {
    if (typeof value === "string" || typeof value === "boolean" || typeof value === "number") return stringify(value);
    throw new Error("Unsupported wallet review data.");
  }
  if (isArray(value)) {
    let out = "[";
    for (let i = 0; i < value.length; i++) out += (i ? "," : "") + encodeData(value[i]);
    return out + "]";
  }
  const object = value as Record<string, unknown>;
  const names = keys(object);
  let out = "{";
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    const item = object[key];
    if (item === undefined) continue;
    out += (out.length > 1 ? "," : "") + stringify(key) + ":" + encodeData(item);
  }
  return out + "}";
}

export async function approvalFingerprint(input: InterceptRequestPayload): Promise<string> {
  if (!digest) throw new Error("A secure connection is required for wallet review.");
  const bytes = encode(encodeData([
    input.requestId, input.walletName, input.walletMethod, input.base64Transactions,
    input.evmRequest, input.signMessageBytesBase64, input.signMessageFormat, input.signMessagePreviewText,
    input.signInInput,
  ]));
  const hash = new ByteView(await digest("SHA-256", bytes));
  let hex = "";
  for (let offset = 0; offset < 32; offset++) {
    hex += hexDigits[hash[offset] >>> 4] + hexDigits[hash[offset] & 15];
  }
  return hex;
}

export class ApprovalReceipts {
  private readonly receipts = new Map<string, { fingerprint: string; expires: number }>();

  issue(documentId: string, requestId: string, fingerprint: string) {
    const now = Date.now();
    for (const [key, receipt] of this.receipts) {
      if (receipt.expires <= now) this.receipts.delete(key);
    }
    if (this.receipts.size >= 512) throw new Error("Too many wallet reviews. Try again shortly.");
    this.receipts.set(documentId + "/" + requestId, { fingerprint, expires: now + 15_000 });
  }

  consume(documentId: string, requestId: string, fingerprint: string): boolean {
    const key = documentId + "/" + requestId;
    const receipt = this.receipts.get(key);
    if (!receipt || receipt.expires <= Date.now() || receipt.fingerprint !== fingerprint) return false;
    this.receipts.delete(key);
    return true;
  }
}
