import {
  getCompiledTransactionMessageDecoder,
  type CompiledTransactionMessage,
  type CompiledTransactionMessageWithLifetime,
} from "@solana/transaction-messages";
import { getTransactionDecoder, getTransactionEncoder } from "@solana/transactions";

export type SolanaTxVersion = "legacy" | 0 | 1;

export interface DecodedAddressTableLookup {
  lookupTableAddress: string;
  writableIndexes: readonly number[];
  readonlyIndexes: readonly number[];
}

export interface NormalizedCompiledInstruction {
  programIdIndex: number;
  accountIndices: number[];
  data: Uint8Array;
}

export interface NormalizedSolanaTx {
  version: SolanaTxVersion;
  feePayer: string | null;
  recentBlockhash: string;
  numRequiredSignatures: number;
  staticAccounts: string[];
  addressTableLookups: readonly DecodedAddressTableLookup[];
  hasAddressTableLookups: boolean;
  instructions: NormalizedCompiledInstruction[];
  signatures: readonly (Uint8Array | null)[];
  messageBytes: Uint8Array;
  isCanonicalEncoding: boolean;
  isAccountSigner: (index: number) => boolean;
  isAccountWritable: (index: number) => boolean;
  withZeroSignatures: () => Uint8Array;
  withZeroSignaturesBase64: () => string;
}

const txDecoder = getTransactionDecoder();
const txEncoder = getTransactionEncoder();
const msgDecoder = getCompiledTransactionMessageDecoder();

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.trim();
  if (typeof globalThis.atob === "function") {
    const binary = globalThis.atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(cleaned, "base64"));
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === "function") {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return globalThis.btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

function normalizeInstructions(
  msg: CompiledTransactionMessage & CompiledTransactionMessageWithLifetime
): NormalizedCompiledInstruction[] {
  if (msg.version === 1) {
    return msg.instructionHeaders.map((header, idx) => {
      const payload = msg.instructionPayloads[idx];
      const rawData = payload?.instructionData ?? new Uint8Array(0);
      return {
        programIdIndex: header.programAccountIndex,
        accountIndices: payload?.instructionAccountIndices
          ? [...payload.instructionAccountIndices]
          : [],
        data: rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData),
      };
    });
  }
  return msg.instructions.map((ix) => {
    const rawData = ix.data ?? new Uint8Array(0);
    return {
      programIdIndex: ix.programAddressIndex,
      accountIndices: ix.accountIndices ? [...ix.accountIndices] : [],
      data: rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData),
    };
  });
}

/**
 * Unified Solana wire transaction decoder supporting Legacy, v0, and Agave v4.5.0 txv1 (`version: 1`)
 * transactions via `@solana/transactions` & `@solana/transaction-messages`.
 */
export function decodeSolanaTransaction(rawBytes: Uint8Array): NormalizedSolanaTx {
  const [tx, txEnd] = txDecoder.read(rawBytes, 0);
  const [msg, msgEnd] = msgDecoder.read(tx.messageBytes, 0);

  if (txEnd !== rawBytes.length || msgEnd !== tx.messageBytes.length) {
    throw new Error("Unexpected trailing bytes in serialized Solana transaction.");
  }

  const staticAccounts = msg.staticAccounts.map((addr) => String(addr));
  const {
    numSignerAccounts,
    numReadonlySignerAccounts,
    numReadonlyNonSignerAccounts,
  } = msg.header;

  const addressTableLookups: DecodedAddressTableLookup[] =
    msg.version === 0 && msg.addressTableLookups
      ? msg.addressTableLookups.map((lut) => ({
          lookupTableAddress: String(lut.lookupTableAddress),
          writableIndexes: [...lut.writableIndexes],
          readonlyIndexes: [...lut.readonlyIndexes],
        }))
      : [];

  const totalWritableLookups = addressTableLookups.reduce(
    (sum, lut) => sum + lut.writableIndexes.length,
    0
  );

  const numWritableSigners = Math.max(0, numSignerAccounts - numReadonlySignerAccounts);
  const numWritableStaticNonSigners = Math.max(
    0,
    staticAccounts.length - numSignerAccounts - numReadonlyNonSignerAccounts
  );

  const isAccountSigner = (index: number): boolean =>
    index >= 0 && index < numSignerAccounts && index < staticAccounts.length;

  const isAccountWritable = (index: number): boolean => {
    if (index < 0) return false;
    if (index < numSignerAccounts) {
      return index < numWritableSigners;
    }
    if (index < staticAccounts.length) {
      return index - numSignerAccounts < numWritableStaticNonSigners;
    }
    return index - staticAccounts.length < totalWritableLookups;
  };

  let canonical = false;
  try {
    const reEncoded = txEncoder.encode(tx);
    canonical = bytesEqual(new Uint8Array(reEncoded), rawBytes);
  } catch {
    canonical = false;
  }

  const withZeroSignatures = (): Uint8Array => {
    const zeroedSigs: Record<string, null> = {};
    for (const signer of Object.keys(tx.signatures)) {
      zeroedSigs[signer] = null;
    }
    return new Uint8Array(
      txEncoder.encode({
        messageBytes: tx.messageBytes,
        signatures: zeroedSigs as typeof tx.signatures,
      })
    );
  };

  return {
    version: msg.version,
    feePayer: staticAccounts[0] ?? null,
    recentBlockhash: String(msg.lifetimeToken),
    numRequiredSignatures: numSignerAccounts,
    staticAccounts,
    addressTableLookups,
    hasAddressTableLookups: addressTableLookups.length > 0,
    instructions: normalizeInstructions(msg),
    signatures: Object.values(tx.signatures).map((sig) =>
      sig ? new Uint8Array(sig) : null
    ),
    messageBytes: new Uint8Array(tx.messageBytes),
    isCanonicalEncoding: canonical,
    isAccountSigner,
    isAccountWritable,
    withZeroSignatures,
    withZeroSignaturesBase64: () => bytesToBase64(withZeroSignatures()),
  };
}
