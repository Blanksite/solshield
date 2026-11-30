import bs58 from "bs58";
import { mainnetSignature } from "../rings-receipt-input";
import type { SolanaSellReceipt, SolanaSellingVenue } from "./types";

const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const PUMP_SWAP = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const WSOL = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
const SELL = "33e685a4017f83ad";
const SELL_V2 = "5df6823ce7e940b2";
export const SELL_SAMPLE_SECONDS = 86400;

interface Instruction {
  programId?: string;
  accounts?: string[];
  data?: string;
  stackHeight?: number | null;
  parsed?: { type?: string; info?: {
    source?: string; destination?: string; authority?: string; mint?: string; amount?: string;
    account?: string; owner?: string;
    tokenAmount?: { amount?: string; decimals?: number };
  } };
}

interface Balance {
  owner?: string;
  mint?: string;
  accountIndex: number;
  uiTokenAmount?: { amount?: string; decimals?: number };
}

interface Transaction {
  slot?: number;
  blockTime?: number | null;
  transaction?: { signatures?: string[]; message?: { accountKeys?: { pubkey: string; signer?: boolean }[]; instructions?: Instruction[] } };
  meta?: {
    err?: unknown; fee?: number; preBalances?: number[]; postBalances?: number[];
    preTokenBalances?: Balance[]; postTokenBalances?: Balance[];
    innerInstructions?: { index: number; instructions?: Instruction[] }[];
  };
}

export function solanaTradingAddress(value: unknown): value is string {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value) && bs58.decode(value).length === 32;
}

export function solanaSellingVenue(program: unknown): SolanaSellingVenue | undefined {
  if (program === PUMP) return "Pump.fun";
  if (program === PUMP_SWAP) return "PumpSwap";
}

function baseAmount(value: unknown): bigint | undefined {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) return;
  const amount = BigInt(value);
  return amount <= 18446744073709551615n ? amount : undefined;
}

function sellData(ix: Instruction) {
  if (typeof ix.data !== "string" || ix.data.length > 64) return;
  try {
    const bytes = Buffer.from(bs58.decode(ix.data));
    if (bytes.length !== 24) return;
    const discriminator = bytes.subarray(0, 8).toString("hex");
    if (discriminator === SELL || discriminator === SELL_V2) {
      return { v2: discriminator === SELL_V2, amount: bytes.readBigUInt64LE(8) };
    }
  } catch { /* Only the exact documented instruction is considered. */ }
}

function sellAccounts(ix: Instruction, v2: boolean, program: string) {
  const a = ix.accounts;
  if (!Array.isArray(a)) return;
  if (program === PUMP_SWAP) {
    return { pool: a[0], wallet: a[1], mint: a[3], quoteMint: a[4], source: a[5], quoteAccount: a[6], vault: a[7], quoteVault: a[8] };
  }
  if (v2) {
    return { pool: a[10], wallet: a[13], mint: a[1], quoteMint: a[2], source: a[14], quoteAccount: a[15], vault: a[11], quoteVault: a[12] };
  }
  return { pool: a[3], wallet: a[6], mint: a[2], quoteMint: WSOL, source: a[5], vault: a[4] };
}

function directInvocations(tx: Transaction, program: string) {
  const top = tx.transaction?.message?.instructions ?? [];
  const groups = tx.meta?.innerInstructions ?? [];
  return top.flatMap((ix, index) => {
    const inner = groups.find(group => group.index === index)?.instructions ?? [];
    const visits = ix.programId === program ? [{ ix, transfers: inner.filter(child => child.stackHeight === 2) }] : [];
    inner.forEach((child, i) => {
      const depth = child.stackHeight;
      if (child.programId !== program || typeof depth !== "number" || !Number.isInteger(depth) || depth < 2) return;
      const transfers = [];
      for (const next of inner.slice(i + 1)) {
        if (typeof next.stackHeight !== "number" || next.stackHeight <= depth) break;
        if (next.stackHeight === depth + 1) transfers.push(next);
      }
      visits.push({ ix: child, transfers });
    });
    return visits;
  });
}

function closedWrappedSolCredit(tx: Transaction, sale: Instruction, account: string, wallet: string) {
  const sequence = (tx.transaction?.message?.instructions ?? []).flatMap((ix, index) => [
    ix, ...(tx.meta?.innerInstructions?.find(group => group.index === index)?.instructions ?? []),
  ]);
  const at = sequence.indexOf(sale);
  const initializes = sequence.slice(0, at).some(ix => {
    const info = ix.parsed?.info;
    return TOKEN_PROGRAMS.has(ix.programId ?? "") && /^initializeAccount[23]?$/.test(ix.parsed?.type ?? "") &&
      info?.account === account && info.owner === wallet && info.mint === WSOL;
  });
  const closes = sequence.slice(at + 1).some(ix => {
    const info = ix.parsed?.info;
    return TOKEN_PROGRAMS.has(ix.programId ?? "") && ix.parsed?.type === "closeAccount" &&
      info?.account === account && info.owner === wallet && info.destination === wallet;
  });
  return initializes && closes && !sequence.some(ix => TOKEN_PROGRAMS.has(ix.programId ?? "") && ix.parsed?.info?.source === account);
}

export function verifySolanaPoolSells(
  value: unknown,
  scope: { mint: string; pool: string; program: string; signature: string; slot: number; now: number }
): SolanaSellReceipt[] {
  const tx = value as Transaction | null;
  const blockTime = tx?.blockTime;
  if (!solanaSellingVenue(scope.program) || tx?.meta?.err !== null || tx.slot !== scope.slot ||
      !Number.isSafeInteger(tx.slot) || tx.slot <= 0 ||
      tx.transaction?.signatures?.[0] !== scope.signature || mainnetSignature(scope.signature) !== scope.signature ||
      typeof blockTime !== "number" || !Number.isSafeInteger(blockTime) || blockTime > scope.now ||
      blockTime < scope.now - SELL_SAMPLE_SECONDS) return [];
  const keys = tx.transaction?.message?.accountKeys;
  const pre = tx.meta.preTokenBalances;
  const post = tx.meta.postTokenBalances;
  if (!Array.isArray(keys) || !Array.isArray(pre) || !Array.isArray(post)) return [];

  const indexOf = (address: string) => keys.findIndex(key => key.pubkey === address);
  function balanceDelta(address: string, mint: string) {
    const index = indexOf(address);
    if (index < 0) return;
    const before = pre!.find(balance => balance.accountIndex === index);
    const after = post!.find(balance => balance.accountIndex === index);
    const decimals = after?.uiTokenAmount?.decimals;
    if (!after?.owner || after.mint !== mint || typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255 ||
        (before && (before.mint !== mint || before.owner !== after.owner || before.uiTokenAmount?.decimals !== decimals))) return;
    const opening = before ? baseAmount(before.uiTokenAmount?.amount) : 0n;
    const closing = baseAmount(after.uiTokenAmount?.amount);
    if (opening === undefined || closing === undefined) return;
    return { owner: after.owner, delta: closing - opening, decimals };
  }
  function transferAmount(ix: Instruction, source: string, destination: string, mint: string, authority?: string) {
    const info = ix.parsed?.info;
    if (!TOKEN_PROGRAMS.has(ix.programId ?? "") || info?.source !== source || info.destination !== destination ||
        (authority !== undefined && info.authority !== authority)) return;
    if (ix.parsed?.type === "transferChecked" && info.mint === mint) return baseAmount(info.tokenAmount?.amount);
    if (ix.parsed?.type === "transfer") return baseAmount(info.amount);
  }

  const receipts: SolanaSellReceipt[] = [];
  const usedSources = new Set<string>();
  for (const { ix, transfers } of directInvocations(tx, scope.program)) {
    const data = sellData(ix);
    if (!data || data.amount === 0n) continue;
    const accounts = sellAccounts(ix, data.v2, scope.program);
    if (!accounts || accounts.pool !== scope.pool || accounts.mint !== scope.mint ||
        accounts.quoteMint === scope.mint || !solanaTradingAddress(accounts.wallet) ||
        !solanaTradingAddress(accounts.source) || !solanaTradingAddress(accounts.vault) ||
        accounts.source === accounts.vault || usedSources.has(accounts.source)) continue;
    const sellerIndex = indexOf(accounts.wallet);
    if (!keys[sellerIndex]?.signer) continue;
    const seller = balanceDelta(accounts.source, scope.mint);
    const vault = balanceDelta(accounts.vault, scope.mint);
    if (!seller || !vault || seller.owner !== accounts.wallet || vault.owner !== scope.pool || seller.owner === vault.owner ||
        seller.delta !== -data.amount || vault.delta !== data.amount || seller.decimals !== vault.decimals ||
        !transfers.some(child => transferAmount(child, accounts.source, accounts.vault, scope.mint, accounts.wallet) === data.amount)) continue;

    if (scope.program === PUMP && accounts.quoteMint === WSOL) {
      // Pump's native SOL sale credits lamports directly. Add back only the actual network fee for the fee payer.
      const before = tx.meta.preBalances?.[sellerIndex];
      const after = tx.meta.postBalances?.[sellerIndex];
      const fee = sellerIndex === 0 ? tx.meta.fee : 0;
      if (typeof before !== "number" || typeof after !== "number" || typeof fee !== "number" ||
          ![before, after, fee].every(Number.isSafeInteger) || BigInt(after) - BigInt(before) + BigInt(fee) <= 0n) continue;
    } else {
      const { quoteMint, quoteAccount, quoteVault } = accounts;
      if (!solanaTradingAddress(quoteMint) || !solanaTradingAddress(quoteAccount) ||
          !solanaTradingAddress(quoteVault) || quoteVault === quoteAccount) continue;
      const proceeds = balanceDelta(quoteAccount, quoteMint);
      const quoteDebit = balanceDelta(quoteVault, quoteMint);
      if (!quoteDebit || quoteDebit.delta >= 0n || quoteDebit.owner !== scope.pool) continue;
      const paid = transfers.map(child => transferAmount(child, quoteVault, quoteAccount, quoteMint))
        .find(amount => amount !== undefined && amount > 0n);
      if (paid === undefined || -quoteDebit.delta < paid) continue;
      if (proceeds) {
        if (proceeds.owner !== accounts.wallet || proceeds.delta !== paid) continue;
      } else {
        const quoteIndex = indexOf(quoteAccount);
        if (quoteMint !== WSOL || quoteIndex < 0 || pre.some(row => row.accountIndex === quoteIndex) ||
            post.some(row => row.accountIndex === quoteIndex) ||
            !closedWrappedSolCredit(tx, ix, quoteAccount, accounts.wallet)) continue;
      }
    }

    usedSources.add(accounts.source);
    receipts.push({ signature: scope.signature, slot: tx.slot, blockTime, wallet: accounts.wallet,
      amountRaw: data.amount.toString(), decimals: seller.decimals });
  }
  return receipts;
}
