import type { InterceptRequestPayload } from "./types";

// Hash the fields actually reviewed. Origin and document identity come from Chrome.
const stringify = JSON.stringify;
const isArray = Array.isArray;
const keys = Object.keys;
const ByteView = Uint8Array;
const hexDigits = "0123456789abcdef";
const encoder = new TextEncoder();
const encode = encoder.encode.bind(encoder);
const subtle = globalThis.crypto?.subtle;
const digest = subtle?.digest?.bind(subtle);
const importKey = subtle?.importKey?.bind(subtle);
const sign = subtle?.sign?.bind(subtle);
const verify = subtle?.verify?.bind(subtle);
const getRandomValues = globalThis.crypto?.getRandomValues?.bind(globalThis.crypto);

const APPROVAL_MAC_PREFIX = "solshield-approval-v1:";
const HEX_64_RE = /^[a-f0-9]{64}$/;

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

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += hexDigits[bytes[i] >>> 4] + hexDigits[bytes[i] & 15];
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (typeof hex !== "string" || hex.length === 0 || (hex.length & 1) !== 0) return null;
  const out = new ByteView(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const hi = parseInt(hex[i * 2], 16);
    const lo = parseInt(hex[i * 2 + 1], 16);
    if (Number.isNaN(hi) || Number.isNaN(lo)) return null;
    out[i] = (hi << 4) | lo;
  }
  return out;
}

export function generateHexSecret(byteLength = 32): string {
  if (!getRandomValues) throw new Error("Secure random generator unavailable.");
  const buf = new ByteView(byteLength);
  getRandomValues(buf);
  return bytesToHex(buf);
}

export async function importApprovalMacKey(
  secretHex: string,
  usage: "sign" | "verify"
): Promise<CryptoKey> {
  if (!importKey) throw new Error("A secure connection is required for wallet review.");
  if (!HEX_64_RE.test(secretHex)) throw new Error("Invalid document approval key.");
  const raw = hexToBytes(secretHex);
  if (!raw || raw.length !== 32) throw new Error("Invalid document approval key.");
  return importKey(
    "raw",
    raw.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
}

export async function signApprovalReceipt(
  key: CryptoKey,
  documentId: string,
  requestId: string,
  fingerprint: string
): Promise<string> {
  if (!sign) throw new Error("WebCrypto HMAC signing unavailable.");
  const message = encode(`${APPROVAL_MAC_PREFIX}${documentId}:${requestId}:${fingerprint}`);
  const sig = await sign("HMAC", key, message.buffer as ArrayBuffer);
  return bytesToHex(new ByteView(sig));
}

export async function verifyApprovalReceipt(
  key: CryptoKey,
  macHex: string,
  documentId: string,
  requestId: string,
  fingerprint: string
): Promise<boolean> {
  if (!verify || !HEX_64_RE.test(macHex) || !documentId) return false;
  const macBytes = hexToBytes(macHex);
  if (!macBytes || macBytes.length !== 32) return false;
  const message = encode(`${APPROVAL_MAC_PREFIX}${documentId}:${requestId}:${fingerprint}`);
  try {
    return await verify("HMAC", key, macBytes.buffer as ArrayBuffer, message.buffer as ArrayBuffer);
  } catch {
    return false;
  }
}

export async function approvalFingerprint(input: InterceptRequestPayload): Promise<string> {
  if (!digest) throw new Error("A secure connection is required for wallet review.");
  const bytes = encode(encodeData([
    input.requestId, input.walletName, input.walletMethod, input.base64Transactions,
    input.evmRequest, input.signMessageBytesBase64, input.signMessageFormat, input.signMessagePreviewText,
    input.signInInput,
  ]));
  const hash = new ByteView(await digest("SHA-256", bytes.buffer as ArrayBuffer));
  return bytesToHex(hash);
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
