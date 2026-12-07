import bs58 from "bs58";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ComputeBudgetProgram, SystemProgram } from "@solana/web3.js";
import { PUMP_PROGRAM_ID } from "../holder-vaults";
import type { verifyFeePayouts } from "./pump-fee-payouts";

type PumpReceipt = Parameters<typeof verifyFeePayouts>[0];
type PumpIx = NonNullable<NonNullable<NonNullable<PumpReceipt["transaction"]>["message"]>["instructions"]>[number];
interface Balance {
  accountIndex: number;
  owner?: string;
  mint?: string;
  programId?: string;
  uiTokenAmount?: { amount: string; decimals: number };
}
type Ix = PumpIx & {
  parsed?: { info?: { account?: string; lamports?: number; tokenAmount?: { decimals?: number } } };
};
export interface FeeReceipt {
  slot: number;
  blockTime?: number | null;
  transaction?: { signatures?: string[]; message?: { accountKeys?: { pubkey: string; signer?: boolean }[]; instructions?: Ix[] } };
  meta?: { err?: unknown; fee: number; preBalances?: number[]; postBalances?: number[];
    preTokenBalances?: Balance[]; postTokenBalances?: Balance[]; innerInstructions?: { index: number; instructions: Ix[] }[] };
}
const pump = PUMP_PROGRAM_ID.toBase58();
export const PUMP_FEES_PROGRAM = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";
const system = SystemProgram.programId.toBase58();
const budget = ComputeBudgetProgram.programId.toBase58();
const tokenPrograms = new Set([TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()]);

export function units(raw: bigint, decimals: number) {
  const digits = raw.toString().padStart(decimals + 1, "0");
  if (!decimals) return digits;
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (fraction ? "." + fraction : "");
}

export function nativeBalances(tx: FeeReceipt, wallet: string) {
  const i = tx.transaction?.message?.accountKeys?.findIndex(k => k.pubkey === wallet) ?? -1;
  const pre = tx.meta?.preBalances?.[i], post = tx.meta?.postBalances?.[i];
  const fee = i === 0 ? tx.meta?.fee : 0;
  if (pre === undefined || post === undefined || fee === undefined ||
    ![pre, post, fee].every(n => Number.isSafeInteger(n) && n >= 0)) return;
  return { pre: BigInt(pre), post: BigInt(post), fee: BigInt(fee) };
}

function balancePair(tx: FeeReceipt, account: string, owner: string, mint: string, program: string) {
  const index = tx.transaction?.message?.accountKeys?.findIndex(k => k.pubkey === account);
  if (index === undefined || index < 0) return;
  const parse = (rows?: Balance[]) => {
    const matches = rows?.filter(r => r.accountIndex === index);
    const b = matches?.[0], amount = b?.uiTokenAmount?.amount, decimals = b?.uiTokenAmount?.decimals;
    if (matches?.length !== 1 || b?.owner !== owner || b.mint !== mint || (b.programId && b.programId !== program) ||
      decimals === undefined || !Number.isInteger(decimals) || decimals < 0 || decimals > 255 ||
      typeof amount !== "string" || !/^\d{1,20}$/.test(amount)) return;
    return { raw: BigInt(amount), decimals };
  };
  const pre = parse(tx.meta?.preTokenBalances), post = parse(tx.meta?.postTokenBalances);
  if (pre && post && pre.decimals === post.decimals) return { pre: pre.raw, post: post.raw, decimals: pre.decimals };
}

export function readCurveBuy(tx: FeeReceipt, wallet: string, mint: string, curve: string) {
  const message = tx.transaction?.message;
  const instructions = message?.instructions ?? [];
  const trade = instructions.filter(ix => ix.programId !== budget);
  if (trade.length !== 1 || trade[0].programId !== pump || !message?.accountKeys?.some(k => k.pubkey === wallet && k.signer)) return;
  const ix = trade[0], accounts = ix.accounts ?? [];
  if (accounts[2] !== mint || accounts[3] !== curve || accounts[6] !== wallet ||
    !accounts[4] || !accounts[5] || typeof ix.data !== "string" || ix.data.length > 64) return;
  let data: Buffer;
  try { data = Buffer.from(bs58.decode(ix.data)); } catch { return; }
  if (![24, 25].includes(data.length) || data.subarray(0, 8).toString("hex") !== "66063d1201daebea") return;
  const quantity = data.readBigUInt64LE(8), maximum = data.readBigUInt64LE(16);
  if (quantity === 0n) return;
  const groups = tx.meta?.innerInstructions?.filter(group => group.index === instructions.indexOf(ix));
  if (groups?.length !== 1) return;
  const children = groups[0].instructions.filter(child => child.stackHeight === 2);
  const payment = children.filter(child => child.programId === system && child.parsed?.type === "transfer" &&
    child.parsed.info?.source === wallet && child.parsed.info.destination === curve);
  const transfers = children.filter(child => tokenPrograms.has(child.programId) &&
    ["transfer", "transferChecked"].includes(child.parsed?.type ?? "") && child.parsed?.info?.source === accounts[4] &&
    child.parsed.info.destination === accounts[5] && child.parsed.info.authority === curve);
  const lamports = payment[0]?.parsed?.info?.lamports;
  const info = transfers[0]?.parsed?.info;
  if (payment.length !== 1 || transfers.length !== 1 || !Number.isSafeInteger(lamports) || !lamports || lamports < 0 ||
    BigInt(lamports) > maximum || (info?.mint && info.mint !== mint) ||
    (info?.tokenAmount?.amount ?? info?.amount) !== quantity.toString()) return;
  const program = transfers[0].programId;
  const bought = balancePair(tx, accounts[5], wallet, mint, program);
  const sold = balancePair(tx, accounts[4], curve, mint, program);
  const native = nativeBalances(tx, wallet);
  if (!native || native.pre - native.post - native.fee < BigInt(lamports) || !bought || !sold ||
    bought.decimals !== sold.decimals || bought.post - bought.pre !== quantity || sold.pre - sold.post !== quantity ||
    (transfers[0].parsed?.type === "transferChecked" && info?.tokenAmount?.decimals !== bought.decimals)) return;
  // A Token-2022 hook, another incoming payment or an unmatched balance change can mix money
  // inside the buy itself. The trade remains observable, but its funding is then ambiguous.
  let nativeTransfers = 0n;
  const knownFlow = groups[0].instructions.every(child => {
    if (child.programId !== system) {
      return child.programId === pump || child.programId === PUMP_FEES_PROGRAM || tokenPrograms.has(child.programId);
    }
    const movement = child.parsed?.info;
    if (child.parsed?.type !== "transfer" || !movement || movement.destination === wallet) return false;
    if (movement.source === wallet) {
      if (child.stackHeight !== 2 || !Number.isSafeInteger(movement.lamports) || movement.lamports! < 0) return false;
      nativeTransfers += BigInt(movement.lamports!);
    }
    return true;
  });
  const isolatedSpend = knownFlow && native.pre - native.post - native.fee === nativeTransfers;
  return { account: accounts[5], program, quantity, lamports: BigInt(lamports), bought, native, isolatedSpend };
}

export function readBurn(tx: FeeReceipt, wallet: string, mint: string, account: string, program: string) {
  const message = tx.transaction?.message;
  if (!message?.accountKeys?.some(k => k.pubkey === wallet && k.signer)) return;
  const operations = message.instructions?.filter(ix => ix.programId !== budget) ?? [];
  if (operations.length !== 1) return;
  const ix = operations[0], info = ix.parsed?.info;
  if (ix.programId !== program || !tokenPrograms.has(program) || !["burn", "burnChecked"].includes(ix.parsed?.type ?? "") ||
    info?.mint !== mint || info?.authority !== wallet || info.account !== account) return;
  const amount = info.tokenAmount?.amount ?? info.amount;
  const delta = balancePair(tx, account, wallet, mint, program);
  if (!delta || !amount || !/^\d{1,20}$/.test(amount) || BigInt(amount) === 0n || delta.pre - delta.post !== BigInt(amount) ||
    (ix.parsed?.type === "burnChecked" && info.tokenAmount?.decimals !== delta.decimals)) return;
  return { ...delta, amount: BigInt(amount) };
}
