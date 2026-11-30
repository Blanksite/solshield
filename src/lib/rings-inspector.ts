import { getTransactionDecoder } from "@solana/transactions";
import { getCompiledTransactionMessageDecoder } from "@solana/transaction-messages";
import type { RingOperation } from "./rings-visibility";
import { displayUnits } from "./airdrop-effects";

export const SHIELDED_POOL = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
const SYSTEM = "11111111111111111111111111111111";
const SOL_INTERFACE = "CiNmas621VuyofiDSrEPfTXHKrdZuB6jMKECyNiMpLXE";
const BUDGET = "ComputeBudget111111111111111111111111111111";
// Input/output pairs with a verifying key for this circuit at the pinned release.
const INPUT_COUNTS: Record<number, readonly number[]> = {
  2: [1, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 40, 48, 49],
  4: [1, 2, 3, 4, 5, 6, 8, 12, 16, 24],
  8: [1, 2, 3, 4, 5, 6, 8, 12, 16],
  16: [1, 2, 4, 5, 8],
};
export interface PrivacyPreview { operation: RingOperation; detail: string; publicWithdrawalSol?: string }
const unknown = (detail: string): PrivacyPreview => ({ operation: "unverified", detail });

// Helius shielded-pool-v1.0.0, program-libs/event/src/tag.rs and
// sdk-libs/ts/src/interface/codecs/index.ts. Only the directly invoked,
// uncached confidentialSigner rail is supported. This is a wire inspection,
// not signature verification, ZK verification or a transaction simulation.
class Reader {
  private at = 0;
  constructor(private readonly data: Uint8Array) {}
  take(length: number) {
    if (length > this.data.length - this.at) throw new Error("Incomplete Rings instruction.");
    const result = this.data.subarray(this.at, this.at + length);
    this.at += length;
    return result;
  }
  byte() { return this.take(1)[0]; }
  u16() { const bytes = this.take(2); return bytes[0] + bytes[1] * 256; }
  get complete() { return this.at === this.data.length; }
}

function decodePayment(data: Uint8Array, accounts: string[], signers: Set<string>): PrivacyPreview {
  const unsupported = unknown("This instruction layout is outside the supported Default Ring payment formats.");
  const reader = new Reader(data);
  if (reader.byte() !== 16) return unknown("This Rings instruction is not a supported Default Ring transfer or withdrawal.");
  if (accounts[2] !== SHIELDED_POOL || accounts[3] !== SYSTEM || !signers.has(accounts[0])) return unsupported;
  reader.take(8); // Expiry
  const viewingPublicKey = reader.take(33);
  reader.take(16); // Salt
  const legs = reader.byte();
  if (legs > 1) return unknown("This payment contains multiple public transfer legs.");
  let settlementAccounts = 0;
  let withdrawalLamports = 0n;
  if (legs === 1) {
    const kind = reader.byte();
    if (kind !== 1) return unknown("Only direct SOL withdrawals are supported for public settlement.");
    const amount = reader.take(8);
    withdrawalLamports = new DataView(amount.buffer, amount.byteOffset, amount.byteLength).getBigUint64(0, true);
    if (withdrawalLamports === 0n) return unsupported;
    if (accounts[accounts.length - 2] !== SOL_INTERFACE) return unsupported;
    settlementAccounts = 2;
  }
  // Custom payload hashes or unbound messages need their own interpretation.
  if (reader.byte() !== 0 || reader.byte() !== 0) return unsupported;
  const outputs = reader.byte();
  if (![2, 4, 8, 16].includes(outputs)) return unsupported;
  for (let i = 0; i < outputs; i++) {
    reader.take(32); // Output commitment
    const owner = reader.byte();
    if (owner === 0) reader.take(32);
    else if (owner !== 1 || reader.byte() >= accounts.length) return unsupported;
    const present = reader.byte();
    if (present !== 1) return unsupported;
    const slot = reader.take(reader.u16());
    if (!legs) {
      // OutputData::Encrypted, length-prefixed body, confidential scheme 3.
      // The first 33 payload bytes are the tagged recipient viewing public key.
      if (slot.length < 89 || slot[0] !== 1 || slot[5] !== 3 ||
          new DataView(slot.buffer, slot.byteOffset).getUint32(1, true) !== slot.length - 5 ||
          viewingPublicKey[0] !== 4 || !viewingPublicKey.slice(1).some(Boolean) ||
          slot[6] !== 4 || !slot.subarray(7, 39).some(Boolean)) {
        return unknown("The output encoding could not be confirmed as confidential.");
      }
    }
  }
  if (reader.byte() !== 0) return unknown("Additional message data may disclose information.");
  reader.take(32); // Private transaction commitment
  if (reader.u16() !== 0) return unsupported;
  const inputCount = reader.byte();
  const outputCount = reader.byte();
  const publicAssetSlots = reader.byte();
  if (!INPUT_COUNTS[outputs].includes(inputCount) || outputCount !== outputs || publicAssetSlots !== 3) return unsupported;
  const proof = reader.take(192);
  if (!proof.some(Boolean) || reader.byte() !== inputCount) return unsupported;
  for (let i = 0; i < inputCount; i++) {
    reader.take(32);
    if (reader.byte() !== 0) return unsupported;
  }
  if (reader.byte() !== 1) return unsupported;
  reader.take(4);
  const owners = accounts.slice(5 + inputCount, accounts.length - settlementAccounts);
  if (!reader.complete || !owners.length || !owners.every(owner => signers.has(owner))) return unsupported;
  return legs ? { operation: "withdrawal", detail: "One public withdrawal leg was found in the Default Ring instruction.", publicWithdrawalSol: displayUnits(withdrawalLamports, 9) }
    : { operation: "transfer", detail: "The instruction has confidential output envelopes and no public settlement leg." };
}

export function ringWireBytes(payload: string): Uint8Array {
  const base64 = payload.trim();
  if (!base64 || base64.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error("Paste a serialized Solana transaction in Base64.");
  }
  try {
    const decoded = atob(base64);
    if (btoa(decoded) !== base64) throw new Error();
    return Uint8Array.from(decoded, char => char.charCodeAt(0));
  } catch { throw new Error("The Base64 input is incomplete or invalid."); }
}

export function inspectRingTransaction(payload: string): PrivacyPreview {
  const bytes = ringWireBytes(payload);
  try {
    const [tx, end] = getTransactionDecoder().read(bytes, 0);
    const [msg, messageEnd] = getCompiledTransactionMessageDecoder().read(tx.messageBytes, 0);
    if (end !== bytes.length || messageEnd !== tx.messageBytes.length) return unknown("Unexpected trailing transaction data.");
    if (msg.version === 0 && msg.addressTableLookups?.length) return unknown("This v0 message uses an unresolved address lookup table.");
    const instructions = msg.version === 1 ? msg.instructionHeaders.map((h, i) => ({
      programAddressIndex: h.programAccountIndex, accountIndices: msg.instructionPayloads[i].instructionAccountIndices,
      data: msg.instructionPayloads[i].instructionData,
    })) : msg.instructions;
    const signers = new Set<string>(msg.staticAccounts.slice(0, msg.header.numSignerAccounts));
    let payment: PrivacyPreview | null = null;
    for (const ix of instructions) {
      const program = msg.staticAccounts[ix.programAddressIndex];
      const accounts = (ix.accountIndices ?? []).map(index => msg.staticAccounts[index]);
      if (accounts.some(account => !account) || !ix.data) return unknown("An instruction account or payload could not be resolved.");
      if (program === BUDGET && !accounts.length && ((ix.data[0] === 2 && ix.data.length === 5) || (ix.data[0] === 3 && ix.data.length === 9))) continue;
      if (program !== SHIELDED_POOL || payment) return unknown("The transaction includes an unsupported program or additional instruction.");
      payment = decodePayment(new Uint8Array(ix.data), accounts, signers);
    }
    return payment ?? unknown("No Default Ring payment instruction was found.");
  } catch {
    return unknown("The transaction is incomplete, malformed, or uses an unsupported format.");
  }
}
