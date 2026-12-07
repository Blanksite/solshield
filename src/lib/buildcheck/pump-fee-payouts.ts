import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PUMP_PROGRAM_ID, pumpCurveForMint } from "../holder-vaults";
import type { PumpCreatorFeeHistory, PumpCreatorFeeRoute, PumpFeeAsset, PumpFeePayout } from "./types";

const pumpSwap = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const usdcMint = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const nativeMint = NATIVE_MINT.toBase58();
const eventTag = "e445a52e51cb9a1d"; // Anchor's little-endian event CPI tag.
const programKeys = [PUMP_PROGRAM_ID, pumpSwap];
const eventAuthorities = new Map(programKeys.map(program =>
  [program.toBase58(), PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], program)[0].toBase58()]));

// Pump and PumpSwap public IDLs. Incoming instructions and events must match both addresses and bytes.
const collect = "1416567bc61cdb84", collectV2 = "cf118af204221338";
const distribute = "a572670079cef751", distributeV2 = "ffcb134ff444089f", collectAmm = "a039592ab58b2b42";
const collectedEvent = "7a027f010ebf0caf", distributedEvent = "a537817004b3ca28", ammEvent = "e8f5c2eeeada3a59";

interface Instruction {
  programId: string;
  accounts?: string[];
  stackHeight?: number | null;
  data?: string;
  parsed?: { type?: string; info?: { source?: string; destination?: string; authority?: string;
    mint?: string; tokenAmount?: { amount?: string }; amount?: string } };
}

interface Receipt {
  slot: number;
  blockTime?: number | null;
  transaction?: { signatures?: string[]; message?: { accountKeys?: { pubkey: string }[]; instructions?: Instruction[] } };
  meta?: { err?: unknown; fee: number; preBalances?: number[]; postBalances?: number[];
    innerInstructions?: { index: number; instructions: Instruction[] }[] };
}

interface SignatureEntry { signature: string; slot: number; err: unknown; confirmationStatus?: string }
type ReadRpc = <T>(method: string, params: unknown[], timeout?: number) => Promise<T | null>;
type PayoutDetails = Pick<PumpFeePayout, "program" | "asset" | "recipients">;

function instructionBytes(ix: Instruction): Buffer {
  try { return ix.data && ix.data.length <= 2048 ? Buffer.from(bs58.decode(ix.data)) : Buffer.alloc(0); }
  catch { return Buffer.alloc(0); }
}

function payoutVault(program: PublicKey, creator: string) {
  const seed = program.equals(pumpSwap) ? "creator_vault" : "creator-vault";
  return PublicKey.findProgramAddressSync([Buffer.from(seed), new PublicKey(creator).toBuffer()], program)[0];
}

function keyAt(bytes: Buffer, offset: number) {
  return new PublicKey(bytes.subarray(offset, offset + 32)).toBase58();
}

function nativeDelta(tx: Receipt, address: string) {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const index = keys.findIndex(key => key.pubkey === address);
  const pre = tx.meta?.preBalances?.[index], post = tx.meta?.postBalances?.[index];
  const fee = index === 0 ? tx.meta?.fee : 0;
  if (pre === undefined || post === undefined || fee === undefined ||
      ![pre, post, fee].every(amount => Number.isSafeInteger(amount) && amount >= 0)) return;
  return BigInt(post) - BigInt(pre) + BigInt(fee);
}

function tokenPayouts(quote: PublicKey, vault: PublicKey, owners: string[], destinations: string[], children: Instruction[], total: bigint) {
  const source = getAssociatedTokenAddressSync(quote, vault, true).toBase58();
  const transfers = children.filter(ix => ix.programId === TOKEN_PROGRAM_ID.toBase58() &&
    ["transfer", "transferChecked"].includes(ix.parsed?.type ?? "") && ix.parsed?.info?.source === source);
  const recipients: PayoutDetails["recipients"] = [];
  let sum = 0n;
  for (const [i, owner] of owners.entries()) {
    const destination = getAssociatedTokenAddressSync(quote, new PublicKey(owner), true).toBase58();
    if (destination !== destinations[i] || destination === source) return;
    const matches = transfers.filter(ix => ix.parsed?.info?.destination === destination);
    if (!matches.length) continue;
    const info = matches[0].parsed?.info;
    const raw = info?.tokenAmount?.amount ?? info?.amount;
    if (matches.length !== 1 || info?.authority !== vault.toBase58() ||
        (info.mint && info.mint !== quote.toBase58()) || !raw || !/^\d{1,20}$/.test(raw)) return;
    const amount = BigInt(raw);
    if (amount <= 0n) return;
    sum += amount;
    recipients.push({ address: owner, destination, amountRaw: amount.toString() });
  }
  return transfers.length === recipients.length && sum === total ? recipients : undefined;
}

function singlePayout(ix: Instruction, opcode: string, body: Buffer, children: Instruction[], creator: string): PayoutDetails | undefined {
  const accounts = ix.accounts ?? [];
  const amm = opcode === collectAmm;
  const legacy = opcode === collect;
  if (legacy ? body.length !== 48 && body.length !== 80 : body.length !== (amm ? 112 : 80)) return;
  const total = body.readBigUInt64LE(40);
  if (total <= 0n || keyAt(body, 8) !== creator || accounts[amm ? 2 : 0] !== creator) return;
  const vault = payoutVault(amm ? pumpSwap : PUMP_PROGRAM_ID, creator);
  if (accounts[amm ? 3 : legacy ? 1 : 2] !== vault.toBase58()) return;
  const quote = amm ? accounts[0] : legacy ? nativeMint : accounts[4];
  if (!amm && body.length === 80 && keyAt(body, 48) !== quote &&
      !(quote === nativeMint && keyAt(body, 48) === PublicKey.default.toBase58())) return;
  if (!amm && quote === nativeMint) {
    // The signed Pump event is emitted after the transfer. Later instructions can move
    // the proceeds, so the recipient's end-of-transaction balance is not the payout.
    return { program: "Pump.fun", asset: "SOL", recipients: [{ address: creator, destination: creator, amountRaw: total.toString() }] };
  }
  if ((quote !== nativeMint && quote !== usdcMint.toBase58()) || accounts[amm ? 1 : 5] !== TOKEN_PROGRAM_ID.toBase58()) return;
  const coin = new PublicKey(quote);
  const source = getAssociatedTokenAddressSync(coin, vault, true).toBase58();
  const dest = accounts[amm ? 5 : 1];
  if (accounts[amm ? 4 : 3] !== source || (amm && (keyAt(body, 48) !== source || keyAt(body, 80) !== dest))) return;
  const recipients = tokenPayouts(coin, vault, [creator], [dest], children, total);
  if (recipients) return { program: amm ? "PumpSwap" : "Pump.fun", asset: quote === nativeMint ? "WSOL" : "USDC", recipients };
}

function splitPayout(ix: Instruction, opcode: string, body: Buffer, children: Instruction[], mint: PublicKey, config: string, tx: Receipt): PayoutDetails | undefined {
  const accounts = ix.accounts ?? [];
  const legacy = opcode === distribute;
  const start = legacy ? 0 : 1;
  const curve = pumpCurveForMint(mint).toBase58();
  const vault = payoutVault(PUMP_PROGRAM_ID, config);
  if (body.length < 148 || accounts[start] !== mint.toBase58() || keyAt(body, 8) !== mint.toBase58() ||
      accounts[start + 1] !== curve || keyAt(body, 40) !== curve ||
      accounts[start + 2] !== config || keyAt(body, 72) !== config ||
      accounts[start + 3] !== vault.toBase58()) return;
  const count = body.readUInt32LE(136);
  const totalOffset = 140 + count * 34;
  if (count < 1 || count > 10 || (legacy ? ![totalOffset + 8, totalOffset + 40].includes(body.length) : body.length !== totalOffset + 40)) return;
  const quote = legacy ? nativeMint : accounts[9];
  if (body.length === totalOffset + 40 && keyAt(body, totalOffset + 8) !== quote &&
      !(quote === nativeMint && keyAt(body, totalOffset + 8) === PublicKey.default.toBase58())) return;
  const total = body.readBigUInt64LE(totalOffset);
  const owners = Array.from({ length: count }, (_, index) => keyAt(body, 140 + index * 34));
  const destinations = accounts.slice(legacy ? 7 : 12);
  if (total <= 0n || new Set(owners).size !== count || owners.includes(vault.toBase58()) ||
      owners.some((owner, i) => owner === PublicKey.default.toBase58() || owner !== destinations[i])) return;
  if (quote === usdcMint.toBase58() && accounts[10] === TOKEN_PROGRAM_ID.toBase58() &&
      accounts[8] === getAssociatedTokenAddressSync(usdcMint, vault, true).toBase58()) {
    const recipients = tokenPayouts(usdcMint, vault, owners, destinations.slice(count), children, total);
    return recipients ? { program: "Pump.fun", asset: "USDC", recipients } : undefined;
  }
  if (quote !== nativeMint || nativeDelta(tx, vault.toBase58()) !== -total) return;
  const endpoints = [vault.toBase58(), ...owners];
  const otherInstructions = [...(tx.transaction?.message?.instructions ?? []),
    ...(tx.meta?.innerInstructions ?? []).flatMap(group => group.instructions)].filter(other => other !== ix);
  if (otherInstructions.some(other => {
    const references = other.accounts?.join(" ") ?? JSON.stringify(other.parsed ?? "");
    return endpoints.some(address => references.includes(address));
  })) return;
  const credited = owners.map(address => ({ address, amount: nativeDelta(tx, address) }));
  // Native split events report only the combined payout. Use exact reconciled balances
  // for individual amounts and withhold the entire split if other activity obscures them.
  if (credited.some(row => row.amount === undefined || row.amount < 0n) ||
      credited.reduce((sum, row) => sum + (row.amount ?? 0n), 0n) !== total) return;
  return { program: "Pump.fun", asset: "SOL", recipients: credited.filter(row => row.amount! > 0n)
    .map(row => ({ address: row.address, destination: row.address, amountRaw: row.amount!.toString() })) };
}

export function verifyFeePayouts(tx: Receipt, entry: SignatureEntry, mint: PublicKey, history: Pick<PumpCreatorFeeHistory, "scope" | "searchedAddress">): PumpFeePayout[] {
  const groups = tx.meta?.innerInstructions;
  const message = tx.transaction?.message;
  if (tx.meta?.err !== null || tx.slot !== entry.slot || tx.transaction?.signatures?.[0] !== entry.signature ||
      !Array.isArray(groups) || new Set(groups.map(group => group.index)).size !== groups.length ||
      !Array.isArray(message?.instructions)) return [];
  const rows: PumpFeePayout[] = [];
  for (const { index, instructions } of groups) {
    const top = message.instructions[index];
    if (!top || !Array.isArray(instructions)) continue;
    const group = [top, ...instructions];
    for (const [i, ix] of group.entries()) {
      const eventAuthority = eventAuthorities.get(ix.programId);
      if (!eventAuthority) continue;
      const opcode = instructionBytes(ix).subarray(0, 8).toString("hex");
      const split = history.scope === "token" && ix.programId === PUMP_PROGRAM_ID.toBase58() && [distribute, distributeV2].includes(opcode);
      const curveCollect = history.scope === "creator" && ix.programId === PUMP_PROGRAM_ID.toBase58() && [collect, collectV2].includes(opcode);
      const amm = history.scope === "creator" && ix.programId === pumpSwap.toBase58() && opcode === collectAmm;
      if (!split && !curveCollect && !amm) continue;
      const depth = i === 0 ? 1 : ix.stackHeight;
      if (!depth) continue;
      const children: Instruction[] = [];
      for (const child of group.slice(i + 1)) {
        if (child.stackHeight == null || child.stackHeight <= depth) break;
        if (child.stackHeight === depth + 1) children.push(child);
      }
      const prefix = eventTag + (split ? distributedEvent : amm ? ammEvent : collectedEvent);
      const events = children.filter(child => child.programId === ix.programId &&
        child.accounts?.length === 1 && child.accounts[0] === eventAuthority)
        .map(instructionBytes).filter(bytes => bytes.subarray(0, 16).toString("hex") === prefix);
      if (events.length !== 1) continue;
      const body = events[0].subarray(16);
      const details = split ? splitPayout(ix, opcode, body, children, mint, history.searchedAddress, tx)
        : singlePayout(ix, opcode, body, children, history.searchedAddress);
      if (details) rows.push({ signature: entry.signature, slot: tx.slot, blockTime: tx.blockTime ?? null,
        instruction: `${index}.${i}`, ...details });
    }
  }
  return rows;
}

export async function collectPumpFeePayouts(mint: PublicKey, route: PumpCreatorFeeRoute, rpc: ReadRpc): Promise<PumpCreatorFeeHistory | undefined> {
  const scope = route.sharingConfig ? "token" : "creator";
  const searchedAddress = route.sharingConfig ?? (route.status === "single" ? route.recipients[0]?.address : undefined);
  if (!searchedAddress) return;
  const limit = 24;
  const history: PumpCreatorFeeHistory = { scope, searchedAddress, sampled: 0, requested: 0, read: 0, unavailable: false, limit, oldestSlot: null, payouts: [] };
  const signatures = await rpc<SignatureEntry[]>("getSignaturesForAddress", [searchedAddress, { limit, commitment: "finalized" }], 2200);
  if (!Array.isArray(signatures)) return { ...history, unavailable: true };
  const entries = [...new Map(signatures.slice(0, limit).filter(row =>
    typeof row?.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature) &&
    Number.isSafeInteger(row.slot) && row.slot > 0 && row.slot <= route.slot && row.confirmationStatus === "finalized"
  ).map(row => [row.signature, row])).values()];
  history.sampled = entries.length;
  history.oldestSlot = entries.length ? Math.min(...entries.map(entry => entry.slot)) : null;
  const eligible = entries.filter(entry => entry.err === null);
  history.requested = eligible.length;
  for (let start = 0; start < eligible.length; start += 8) {
    const batch = await Promise.all(eligible.slice(start, start + 8).map(async entry => ({
      entry, receipt: await rpc<Receipt>("getTransaction", [entry.signature, {
        commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 1,
      }], 2200),
    })));
    for (const { entry, receipt } of batch) {
      if (!receipt) continue;
      history.read++;
      history.payouts.push(...verifyFeePayouts(receipt, entry, mint, history));
    }
  }
  return history;
}
