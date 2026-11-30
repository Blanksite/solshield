import bs58 from "bs58";
import { finalizedMainnetRpc } from "../rings-receipt";
import { mainnetSignature } from "../rings-receipt-input";
import { isExcludedWebsiteHost } from "./input-parser";
import type { BrowserRunSummary, ChainTokenIntelReport, StakingUsage } from "./types";

export const STAKE_FAST_PROGRAM = "FBnvdpMLZFFPGuANzPHvgRoRdW6LpnkqTxB8o6ntBq2X";
export const STAKE_FAST_MINT = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
export const STAKE_FAST_HISTORICAL_RECEIPT = "5gSGhEE7RhF1F1eGP3EDVoBBLMiMbvndzFm6RWY2bD3LGV7BxZMzrom7FYj1WUc8XF8Vui9QZYf5KbQU4JZPi6Hq";
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const parsedFinalized = { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 0 } as const;

interface Instruction {
  programId?: string; data?: string; accounts?: string[]; stackHeight?: number;
  parsed?: { type?: string; info?: { mint?: string; authority?: string; source?: string; destination?: string; tokenAmount?: { amount?: string; decimals?: number } } };
}
interface Balance { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals?: number } }
export interface ParsedStakingTransaction {
  slot: number;
  blockTime?: number | null;
  transaction: { signatures: string[]; message: { accountKeys: { pubkey: string; signer: boolean }[]; instructions: Instruction[] } };
  meta: { err: unknown; preTokenBalances?: Balance[]; postTokenBalances?: Balance[]; innerInstructions?: { index: number; instructions: Instruction[] }[] };
}

export interface StakeFastVaultReference {
  pool: string;
  account: string;
  mint: string;
  tokenProgram: string;
  position: string;
  wallet: string;
}

export interface StakeFastDepositEvidence {
  receipt: NonNullable<StakingUsage["receipt"]>;
  vault: StakeFastVaultReference;
}

function lockAmount(ix: Instruction) {
  if (!ix.data || ix.data.length > 32) return null;
  try {
    const bytes = Buffer.from(bs58.decode(ix.data));
    if (bytes.length === 16 && bytes.subarray(0, 8).toString("hex") === "1513d02bed3eff57") return bytes.readBigUInt64LE(8);
  } catch { /* A different instruction format provides no evidence. */ }
  return null;
}

export function stakeFastDeposit(tx: ParsedStakingTransaction | null, mint: string): StakeFastDepositEvidence | undefined {
  if (tx?.meta?.err !== null || !Number.isSafeInteger(tx.slot) || tx.slot <= 0) return;
  const sig = tx.transaction?.signatures?.[0];
  if (!sig || mainnetSignature(sig) !== sig) return;
  const message = tx.transaction.message;
  for (const [index, ix] of (message?.instructions ?? []).entries()) {
    if (ix.programId !== STAKE_FAST_PROGRAM || !Array.isArray(ix.accounts)) continue;
    const [signer, vaultOwner, position, lockMint, source, vault] = ix.accounts;
    if (lockMint !== mint || !source || !vault || source === vault || signer === vaultOwner) continue;
    if (!message.accountKeys.some(k => k.pubkey === signer && k.signer)) continue;
    const amount = lockAmount(ix);
    if (!amount || amount <= 0n) continue;
    const inner = tx.meta.innerInstructions?.find(g => g.index === index)?.instructions ?? [];
    const transfer = inner.find(child => {
      const info = child.parsed?.info;
      return child.stackHeight === 2 && TOKEN_PROGRAMS.has(child.programId ?? "") && child.parsed?.type === "transferChecked" &&
        info?.authority === signer && info?.mint === mint && info?.source === source && info?.destination === vault &&
        info?.tokenAmount?.amount === amount.toString();
    });
    if (!transfer?.programId) continue;
    const balance = (rows: Balance[] | undefined, address: string) => rows?.find(b =>
      message.accountKeys[b.accountIndex]?.pubkey === address);
    const before = balance(tx.meta.preTokenBalances, source);
    const after = balance(tx.meta.postTokenBalances, vault);
    const sourceAfter = balance(tx.meta.postTokenBalances, source);
    const vaultBefore = balance(tx.meta.preTokenBalances, vault);
    if (!before || !after || before.owner !== signer || after.owner !== vaultOwner || before.mint !== mint || after.mint !== mint ||
        (sourceAfter && (sourceAfter.mint !== mint || sourceAfter.owner !== signer)) ||
        (vaultBefore && (vaultBefore.mint !== mint || vaultBefore.owner !== vaultOwner))) continue;
    const values = [before.uiTokenAmount?.amount, sourceAfter?.uiTokenAmount?.amount ?? "0", after.uiTokenAmount?.amount, vaultBefore?.uiTokenAmount?.amount ?? "0"];
    if (!values.every(v => typeof v === "string" && /^\d{1,20}$/.test(v))) continue;
    const [fromBefore, fromAfter, toAfter, toBefore] = values.map(BigInt);
    // A second movement in the same transaction can change either net balance.
    // Attribute this deposit only when both accounts reconcile to the instruction amount.
    if (fromBefore - fromAfter !== amount || toAfter - toBefore !== amount) continue;
    const precisions = new Set([transfer.parsed?.info?.tokenAmount?.decimals, before.uiTokenAmount.decimals,
      after.uiTokenAmount.decimals, sourceAfter?.uiTokenAmount.decimals, vaultBefore?.uiTokenAmount.decimals]
      .filter((value): value is number => value !== undefined));
    const [decimals] = precisions;
    if (precisions.size > 1 || (decimals !== undefined && (!Number.isInteger(decimals) || decimals < 0 || decimals > 255))) continue;
    const blockTime = tx.blockTime;
    return {
      receipt: { signature: sig, slot: tx.slot, action: "stake", amountRaw: amount.toString(), decimals,
        sourceAccount: source, vaultAccount: vault,
        blockTime: validStakingBlockTime(blockTime) ? blockTime : undefined },
      vault: { pool: vaultOwner, account: vault, mint, tokenProgram: transfer.programId, position, wallet: signer },
    };
  }
}

export function validStakingBlockTime(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 8.64e12;
}

export function stakeFastReceipt(tx: ParsedStakingTransaction | null, mint: string): StakingUsage["receipt"] {
  return stakeFastDeposit(tx, mint)?.receipt;
}

function projectOrigin(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password ? u.origin : undefined;
  } catch { return undefined; }
}

export async function collectStakingUsage(chain: ChainTokenIntelReport | null, browser: BrowserRunSummary, rpc = finalizedMainnetRpc): Promise<StakingUsage | undefined> {
  if (!chain || chain.chainFamily === "evm" || chain.chainFamily === "unknown" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(chain.mintAddress)) return;
  const mint = chain.mintAddress;
  const canonical = mint === STAKE_FAST_MINT;
  const origins = new Set([...(chain.dexPair?.websites ?? []), ...(chain.deep?.metadata?.websites ?? [])].map(projectOrigin).filter(Boolean));
  if (canonical) origins.add("https://stakefast.app");
  const sites = browser.stops.filter(s => {
    const origin = projectOrigin(s.url);
    return origin && origins.has(origin) && !isExcludedWebsiteHost(origin) &&
      !/(?:^|\.)(?:t\.me|dexscreener\.com|solscan\.io|solana\.com|pump\.fun)$/.test(new URL(origin).hostname);
  });
  if (!canonical && !sites.some(s => /\b(?:staking|stake tokens|stake your)\b/i.test(s.title + " " + s.textExcerpt))) return;
  const result: StakingUsage = { status: "unverified", mint, inspected: 0, checkedAt: new Date().toISOString(), tradingObserved: (chain.dexPair?.volume24hUsd ?? 0) > 0,
    detail: "The project describes staking. Its staking program could not be matched to a supported mainnet instruction." };
  const ids = new Set(sites.flatMap(s => s.stakingProgramIds ?? []));
  if (ids.size > 1 || (ids.size === 1 && !ids.has(STAKE_FAST_PROGRAM)) || (!canonical && !ids.has(STAKE_FAST_PROGRAM))) return result;
  result.programId = STAKE_FAST_PROGRAM;
  result.programSource = projectOrigin(sites.find(s => s.stakingProgramIds?.includes(STAKE_FAST_PROGRAM))?.url ?? "https://stakefast.app");
  let incomplete = false;
  const inspected = new Set<string>();
  function inspect(tx: ParsedStakingTransaction | null, expected?: string) {
    const sig = tx?.transaction?.signatures?.[0];
    if (!tx || !sig || (expected && expected !== sig)) { incomplete = true; return; }
    if (inspected.has(sig)) return;
    inspected.add(sig);
    result.inspected = inspected.size;
    const receipt = stakeFastReceipt(tx, mint);
    if (receipt) {
      result.receipt = receipt;
      result.status = "observed";
      result.detail = "A finalized Stake Fast lock moved tokens of this mint from the signer's token account into the staking vault.";
    }
  }
  async function inspectSignature(sig: string) {
    const response = await rpc("getTransaction", [sig, parsedFinalized]);
    inspect(response.result, sig);
  }
  try {
    const page = await rpc("getTransactionsForAddress", [STAKE_FAST_PROGRAM, {
      ...parsedFinalized, transactionDetails: "full", limit: 20, filters: { status: "succeeded" },
    }]);
    if (Array.isArray(page.result?.data)) {
      for (const tx of page.result.data.slice(0, 20)) { inspect(tx); if (result.receipt) break; }
    } else if (page.error?.code === -32601 || /not supported|not available.*plan|method not found/i.test(page.error?.message ?? "")) {
      const history = await rpc("getSignaturesForAddress", [STAKE_FAST_PROGRAM, { commitment: "finalized", limit: 4 }]);
      if (!Array.isArray(history.result)) throw new Error("Missing signature history");
      const reads = history.result.slice(0, 4).filter((r: { err?: unknown; signature: string }) => r.err === null && mainnetSignature(r.signature));
      const responses = await Promise.allSettled(reads.map((r: { signature: string }) => rpc("getTransaction", [r.signature, parsedFinalized])));
      for (const [i, response] of responses.entries()) {
        if (response.status === "rejected") incomplete = true;
        else inspect(response.value.result, reads[i].signature);
        if (result.receipt) break;
      }
    } else incomplete = true;
  } catch { incomplete = true; }
  // A recent-activity window can age out. Recheck the original receipt against mainnet.
  if (canonical && !result.receipt && !inspected.has(STAKE_FAST_HISTORICAL_RECEIPT)) {
    try { await inspectSignature(STAKE_FAST_HISTORICAL_RECEIPT); } catch { incomplete = true; }
  }
  if (!result.receipt) {
    result.status = incomplete ? "unavailable" : "unverified";
    result.detail = incomplete ? "Mainnet transaction data was incomplete. Staking could not be verified." :
      "No matching staking deposit for this mint was found in the sampled program transactions.";
  }
  return result;
}
