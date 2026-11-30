import bs58 from "bs58";
import { getTransactionDecoder } from "@solana/transactions";
import { inspectRingTransaction, ringWireBytes, type PrivacyPreview } from "./rings-inspector";
import { displayUnits } from "./airdrop-effects";

export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

export interface RingReceipt {
  signature: string;
  slot: number;
  feeSol: string;
  preview: PrivacyPreview;
}

export type Lookup = { receipt: RingReceipt } | { error: string; status: 404 | 422 };

export function decodeFinalizedReceipt(signature: string, tx: any): Lookup {
  if (tx === null) return { status: 404, error: "No finalized transaction was found for this signature in the available mainnet history." };
  if (!Number.isSafeInteger(tx?.slot) || tx.slot < 0 || !tx.meta || !("err" in tx.meta) ||
      !Number.isSafeInteger(tx.meta.fee) || tx.meta.fee < 0 || !Array.isArray(tx.transaction) ||
      tx.transaction[1] !== "base64" || typeof tx.transaction[0] !== "string" || tx.transaction[0].length > 8192) {
    throw new Error("Incomplete RPC receipt.");
  }
  const payload = tx.transaction[0];
  const wire = getTransactionDecoder().decode(ringWireBytes(payload));
  const firstSignature = Object.values(wire.signatures)[0];
  if (!firstSignature || bs58.encode(firstSignature) !== signature) throw new Error("Receipt identity mismatch.");
  if (tx.meta.err !== null) return { status: 422, error: "This transaction was finalized with an error. Its payment instructions did not settle." };
  return { receipt: {
    signature, slot: tx.slot, feeSol: displayUnits(BigInt(tx.meta.fee), 9), preview: inspectRingTransaction(payload),
  } };
}
