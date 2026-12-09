import { sha256 } from "@noble/hashes/sha256";
import { VersionedTransaction } from "@solana/web3.js";
import { displayUnits } from "./airdrop-effects";
import { base64ToUint8Array, type DecodedInstructionInfo } from "./solana-parser";

export interface ReviewedSolTransfer {
  source: string;
  recipient: string;
  lamports: string;
}

export type SolanaInstructionReview =
  | ({ kind: "transfer" } & ReviewedSolTransfer)
  | { kind: "approval"; account: string; delegate: string; limit: string; unit: string; mint?: string }
  | { kind: "unresolved" }
  | { kind: "unsupported" };

const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export function reviewSolanaInstruction(instruction: DecodedInstructionInfo): SolanaInstructionReview {
  const { programId, accounts, dataHex } = instruction;
  if (programId.startsWith("UnresolvedProgram_") || accounts.some(key => key.pubkey.startsWith("ALT_Account_"))) {
    return { kind: "unresolved" };
  }
  const keys = accounts.map(key => key.pubkey);
  if (programId === SYSTEM && dataHex.length === 24 && dataHex.startsWith("02000000") && keys.length === 2) {
    return { kind: "transfer", source: keys[0], recipient: keys[1], lamports: readAmount(dataHex, 4) };
  }
  if (programId === TOKEN || programId === TOKEN_2022) {
    if (dataHex.length === 18 && dataHex.startsWith("04") && keys.length >= 3) {
      return { kind: "approval", account: keys[0], delegate: keys[1], limit: readAmount(dataHex, 1), unit: "base units" };
    }
    if (dataHex.length === 20 && dataHex.startsWith("0d") && keys.length >= 4) {
      const amount = readAmount(dataHex, 1);
      const decimals = Number.parseInt(dataHex.slice(18), 16);
      return { kind: "approval", account: keys[0], delegate: keys[2], limit: displayUnits(BigInt(amount), decimals), unit: "tokens", mint: keys[1] };
    }
  }
  return { kind: "unsupported" };
}

function readAmount(hex: string, offset: number): string {
  const bytes = Uint8Array.from({ length: 8 }, (_, index) => Number.parseInt(hex.slice(2 * (offset + index), 2 * (offset + index + 1)), 16));
  return new DataView(bytes.buffer).getBigUint64(0, true).toString();
}

export function getSingleSolTransfer(instructions: DecodedInstructionInfo[]): ReviewedSolTransfer | null {
  if (instructions.length !== 1) return null;
  const action = reviewSolanaInstruction(instructions[0]);
  if (action.kind !== "transfer" || action.source === action.recipient || action.lamports === "0") return null;
  return { source: action.source, recipient: action.recipient, lamports: action.lamports };
}

export function solanaMessageHash(message: Uint8Array): string {
  return Array.from(sha256(message), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createSolTransferReviewCode(transaction: string, instructions: DecodedInstructionInfo[]): string | null {
  const transfer = getSingleSolTransfer(instructions);
  if (!transfer) return null;
  try {
    const message = VersionedTransaction.deserialize(base64ToUint8Array(transaction)).message;
    return ["SS1", solanaMessageHash(message.serialize()), transfer.source, transfer.recipient, transfer.lamports].join(".");
  } catch {
    return null;
  }
}
