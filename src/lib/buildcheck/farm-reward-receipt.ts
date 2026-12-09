import bs58 from "bs58";
import { finalizedMainnetRpc } from "../rings-receipt";
import { mainnetSignature } from "../rings-receipt-input";
import { isAccessLimitedBrowserStop } from "./evidence";
import { isExcludedWebsiteHost } from "./input-parser";
import { stakingAddress } from "./stake-fast-lifecycle";
import { verifiedReward } from "./verified-reward";
import type { ParsedStakingTransaction } from "./staking-usage";
import type { BuildCheckReport } from "./types";

export const KAMINO_FARMS = "FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr";
const tokenPrograms = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const farmHistoryLimit = 12;
const finalized = { commitment: "finalized" } as const;

export interface FarmRewardReceipt {
  signature: string;
  slot: number;
  farm: string;
  wallet: string;
  mint: string;
  amountRaw: string;
  decimals: number;
}

function u64(value: unknown): bigint | undefined {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,19})$/.test(value)) return;
  const n = BigInt(value);
  return n <= 0xffffffffffffffffn ? n : undefined;
}

// Kamino's handler constrains the destination owner to the farm user's wallet.
// The payer can be a different wallet on permissionless harvests.
// https://github.com/Kamino-Finance/kfarms/blob/master/programs/kfarms/src/handlers/handler_harvest_reward.rs
export function decodeFarmRewardReceipt(tx: ParsedStakingTransaction | null, farm: string): FarmRewardReceipt | undefined {
  if (!stakingAddress(farm) || tx?.meta?.err !== null || !Number.isSafeInteger(tx.slot) || tx.slot <= 0) return;
  const signature = tx.transaction?.signatures?.[0];
  const message = tx.transaction?.message;
  if (!signature || mainnetSignature(signature) !== signature || !Array.isArray(message?.accountKeys) || !Array.isArray(message.instructions)) return;
  const before = tx.meta.preTokenBalances, after = tx.meta.postTokenBalances;
  if (!Array.isArray(before) || !Array.isArray(after)) return;
  const balance = (rows: typeof before, account: string) => rows.find(row => message.accountKeys[row.accountIndex]?.pubkey === account);

  for (const [index, ix] of message.instructions.entries()) {
    if (ix.programId !== KAMINO_FARMS || ix.accounts?.[2] !== farm || !ix.data || !/^[1-9A-HJ-NP-Za-km-z]{16,23}$/.test(ix.data)) continue;
    const data = Buffer.from(bs58.decode(ix.data));
    const matchingHarvest = data.length === 16 && data.subarray(0, 8).toString("hex") === "44c8e4e9b820e2bc" && data.readBigUInt64LE(8) < 10n;
    if (!matchingHarvest) continue;
    const [payer, , , , mint, destination, vault, treasury, authority, , tokenProgram] = ix.accounts;
    if (![mint, destination, vault, treasury, authority].every(stakingAddress)) continue;
    const user = balance(after, destination), previousUser = balance(before, destination);
    const vaultBefore = balance(before, vault), vaultAfter = balance(after, vault);
    const wallet = user?.owner, decimals = user?.uiTokenAmount?.decimals;
    if (!stakingAddress(wallet) || !vaultBefore || !vaultAfter || typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) continue;
    const matchingAccounts = new Set([vault, destination, treasury]).size === 3 && wallet !== authority &&
      message.accountKeys.some(k => k.pubkey === payer && k.signer) && vaultBefore.owner === authority &&
      vaultAfter.owner === authority && (!previousUser || previousUser.owner === wallet);
    const matchingAsset = tokenPrograms.has(tokenProgram) && [user, previousUser, vaultBefore, vaultAfter]
      .every(row => !row || (row.mint === mint && row.uiTokenAmount?.decimals === decimals));
    const start = u64(vaultBefore.uiTokenAmount?.amount), end = u64(vaultAfter.uiTokenAmount?.amount);
    const received = u64(user?.uiTokenAmount?.amount);
    let prior = u64(previousUser?.uiTokenAmount?.amount);
    if (!previousUser) {
      // Missing token balances establish a zero balance only for a newly created account.
      const preLamports = (tx.meta as { preBalances?: number[] }).preBalances;
      if (preLamports?.[message.accountKeys.findIndex(k => k.pubkey === destination)] === 0) prior = 0n;
    }
    if (prior === undefined || received === undefined || start === undefined || end === undefined) continue;
    let reward = 0n, fees = 0n;
    const transfers = tx.meta.innerInstructions?.find(group => group.index === index)?.instructions;
    if (!transfers?.length) continue;
    for (const child of transfers) {
      if (child.stackHeight !== 2 || child.programId !== tokenProgram) continue;
      const info = child.parsed?.info;
      if (!info || info.source !== vault) continue;
      const amount = u64(info.tokenAmount?.amount);
      if (child.parsed?.type !== "transferChecked" || info.authority !== authority || info.mint !== mint ||
          info.tokenAmount?.decimals !== decimals || amount === undefined) continue;
      if (info.destination === destination) reward += amount;
      else if (info.destination === treasury) fees += amount;
    }
    const payout = verifiedReward({
      // inspectFarmReward supplies finalized, signature-matched RPC data.
      matchingFinalizedHarvest: matchingHarvest, matchingAccounts, matchingAsset,
      walletBefore: prior, walletAfter: received, vaultBefore: start, vaultAfter: end,
      rewardToWallet: reward, feesToTreasury: fees,
    });
    if (payout !== undefined) {
      return { signature, slot: tx.slot, farm, wallet, mint, amountRaw: payout.toString(), decimals };
    }
  }
}

function projectOrigin(value: string): string | undefined {
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && !u.username && !u.password && !isExcludedWebsiteHost(u.hostname)) return u.origin;
  } catch { /* Old archives can include free-form website strings. */ }
}

function farmCandidates(report: BuildCheckReport) {
  const target = report.target, chain = report.chain;
  const mint = chain?.mintAddress ?? target.mintAddress;
  const direct = target.kind === "token_ca" && target.chainFamily === "solana" && target.rawInput?.trim() === target.mintAddress;
  const addresses = new Set<string>();
  if (!stakingAddress(mint) || target.chainFamily === "evm" || chain?.chainFamily === "evm" ||
      (target.kind === "token_ca" && target.mintAddress !== mint)) return { mint, direct: false, addresses };
  const mintProgram = chain?.tokenReport?.programId;
  if (direct && !(mintProgram && tokenPrograms.has(mintProgram))) addresses.add(mint);
  const origins = new Set([...(chain?.dexPair?.websites ?? []), ...(chain?.deep?.metadata?.websites ?? [])].map(projectOrigin).filter(Boolean));
  for (const stop of report.browser?.stops ?? []) {
    const origin = projectOrigin(stop.url);
    if (!origin || !origins.has(origin) || stop.hasPlaceholderCopy || (stop.statusCode ?? 200) >= 400 || isAccessLimitedBrowserStop(stop)) continue;
    for (const address of stop.outboundSolanaAddresses ?? []) {
      if (addresses.size < 8 && address !== mint && address !== KAMINO_FARMS && stakingAddress(address)) addresses.add(address);
    }
  }
  return { mint, direct, addresses };
}

function farmMint(account: { owner?: string; executable?: boolean; data?: string[] } | null): string | undefined {
  if (account?.owner !== KAMINO_FARMS || account.executable !== false || account.data?.[1] !== "base64") return;
  // FarmState begins with the discriminator, farm_admin, global_config and TokenInfo.mint.
  // https://github.com/Kamino-Finance/kfarms/blob/master/programs/kfarms/src/state.rs
  const bytes = Buffer.from(account.data[0], "base64");
  if (bytes.length < 104 || bytes.subarray(0, 8).toString("hex") !== "c666d84a3f42a3be") return;
  return bs58.encode(bytes.subarray(72, 104));
}

export type FarmRewardInspection =
  | { status: "verified"; receipt: FarmRewardReceipt }
  | { status: "unverified"; farm?: string }
  | { status: "unsupported" };

export async function inspectFarmReward(report: BuildCheckReport, signature?: string, rpc = finalizedMainnetRpc): Promise<FarmRewardInspection> {
  const { mint, direct, addresses } = farmCandidates(report);
  if (!addresses.size || (signature !== undefined && (!signature || mainnetSignature(signature) !== signature))) return { status: "unsupported" };
  const keys = [...addresses];
  const accounts = await rpc("getMultipleAccounts", [keys, { ...finalized, encoding: "base64", dataSlice: { offset: 0, length: 104 } }]);
  if (accounts.error || !Array.isArray(accounts.result?.value) || accounts.result.value.length !== keys.length) throw new Error("Farm account evidence unavailable.");
  const farms = keys.filter((key, i) => {
    const stakeMint = farmMint(accounts.result.value[i]);
    if (stakeMint === undefined) return false;
    if (direct && key === mint) return true;
    // The zero pubkey means there is no staked mint (e.g. a delegated lending farm).
    return key !== mint && stakeMint !== "11111111111111111111111111111111" && stakeMint === mint;
  });
  if (!farms.length) return { status: "unsupported" };
  if (!signature && farms.length !== 1) return { status: "unverified" };
  let candidates: Array<{ signature: string; slot?: number }> = [];
  if (signature) candidates = [{ signature }];
  else {
    const result = await rpc("getSignaturesForAddress", [farms[0], { ...finalized, limit: farmHistoryLimit }]);
    if (result.error || !Array.isArray(result.result)) throw new Error("Farm history unavailable.");
    candidates = result.result.slice(0, farmHistoryLimit).filter((row: { signature?: string; slot?: number; err?: unknown; confirmationStatus?: string }) =>
      row?.err === null && typeof row.signature === "string" && mainnetSignature(row.signature) === row.signature &&
      Number.isSafeInteger(row.slot) && (row.slot ?? 0) > 0 && (!row.confirmationStatus || row.confirmationStatus === "finalized"));
  }
  let unavailable = false;
  for (let i = 0; i < candidates.length; i += 3) {
    const batch = candidates.slice(i, i + 3);
    const outcomes = await Promise.allSettled(batch.map(row => rpc("getTransaction", [row.signature, {
      ...finalized, encoding: "jsonParsed", maxSupportedTransactionVersion: 0,
    }])));
    for (const [j, outcome] of outcomes.entries()) {
      const row = batch[j];
      const tx = outcome.status === "fulfilled" && !outcome.value.error ? outcome.value.result : null;
      if (tx?.transaction?.signatures?.[0] !== row.signature || !tx.meta || (row.slot !== undefined && tx.slot !== row.slot)) {
        unavailable = true;
        continue;
      }
      for (const farm of farms) {
        const receipt = decodeFarmRewardReceipt(tx, farm);
        if (receipt) return { status: "verified", receipt };
      }
    }
  }
  if (unavailable) throw new Error("Some finalized farm transactions were unavailable.");
  return farms.length === 1 ? { status: "unverified", farm: farms[0] } : { status: "unverified" };
}

export async function findFarmRewardReceipt(report: BuildCheckReport, signature?: string, rpc = finalizedMainnetRpc): Promise<FarmRewardReceipt | undefined> {
  const result = await inspectFarmReward(report, signature, rpc);
  return result.status === "verified" ? result.receipt : undefined;
}
