import { finalizedMainnetRpc } from "../rings-receipt";
import { mainnetSignature } from "../rings-receipt-input";
import { stakingClaimForDeepCheck } from "./evidence";
import {
  stakeFastSnapshot, stakeFastWithdrawal, stakingAddress, type StakeFastSnapshot, type StakeFastWithdrawal,
} from "./stake-fast-lifecycle";
import {
  STAKE_FAST_HISTORICAL_RECEIPT, STAKE_FAST_MINT, STAKE_FAST_PROGRAM,
  stakeFastDeposit, type ParsedStakingTransaction, type StakeFastDepositEvidence,
} from "./staking-usage";
import type { BuildCheckReport, StakingUsage } from "./types";

export interface StakingDeepCheck {
  status: "verified" | "not-found" | "incomplete" | "unsupported-program";
  previousEvidence: string;
  detail: string;
  remaining: string[];
  mint?: string;
  programId?: string;
  receipt?: StakingUsage["receipt"];
  checkedAt: string;
  sampled: number;
  inspected: number;
  unavailableReads: number;
  signature?: string;
  suppliedReceipt?: "deposit" | "withdrawal" | "not-matched" | "unavailable";
  withdrawals?: { status: "verified" | "not-found" | "incomplete"; receipts: StakeFastWithdrawal[] };
  rewards?: { status: "no-program-rewards"; source: string };
  activity?: {
    snapshot?: StakeFastSnapshot;
    recent: "observed" | "none-in-sample" | "unknown";
    windowDays: number;
    latest?: { action: "Deposit" | "Withdrawal"; signature: string; slot: number; blockTime?: number };
  };
}

interface Candidate {
  signature: string;
  slot?: number;
}

interface SignatureHistoryRow {
  signature?: unknown;
  slot?: unknown;
  err?: unknown;
  confirmationStatus?: unknown;
}

const MAX_TRANSACTIONS = 16;
const BATCH_SIZE = 8;
const ACTIVITY_WINDOW_DAYS = 7;
const finalized = { commitment: "finalized" } as const;
const parsedFinalized = { ...finalized, encoding: "jsonParsed", maxSupportedTransactionVersion: 1 } as const;

export async function checkStakingLifecycle(
  report: BuildCheckReport,
  signature?: string,
  rpc = finalizedMainnetRpc
): Promise<StakingDeepCheck | undefined> {
  const claim = stakingClaimForDeepCheck(report);
  if (!claim) return;

  const usage = report.stakingUsage;
  const mint = report.chain?.mintAddress ?? report.target?.mintAddress;
  const chain = report.chain?.chainFamily ?? report.target?.chainFamily;
  const now = Math.floor(Date.now() / 1000);
  const result = { previousEvidence: claim.evidence, checkedAt: new Date(now * 1000).toISOString(), signature };
  const linkedProgram = usage ? usage.mint === mint && usage.programId === STAKE_FAST_PROGRAM : mint === STAKE_FAST_MINT;
  if (!stakingAddress(mint) || chain === "evm" || chain === "unknown" || !linkedProgram) {
    return {
      ...result, sampled: 0, inspected: 0, unavailableReads: 0,
      status: "unsupported-program",
      detail: "The archived report does not link this mint to a supported Solana mainnet staking program.",
      remaining: ["A project-linked mainnet staking program and finalized receipts for this mint."],
    };
  }
  const stakingMint = mint;

  let unavailableReads = 0;
  const candidates = new Set<string>();
  const attempted = new Set<string>();
  const transactions = new Map<string, ParsedStakingTransaction>();
  const deposits: StakeFastDepositEvidence[] = [];
  let vaultHistory: Candidate[] | undefined;

  async function readHistory(address: string, limit: number): Promise<Candidate[]> {
    try {
      const response = await rpc("getSignaturesForAddress", [address, { ...finalized, limit }]);
      if (response.error || !Array.isArray(response.result)) throw new Error("Signature history unavailable.");
      return response.result.slice(0, limit).flatMap((row: SignatureHistoryRow | null): Candidate[] => {
        if (row?.err !== null || (row.confirmationStatus != null && row.confirmationStatus !== "finalized")) return [];
        if (typeof row.signature !== "string" || mainnetSignature(row.signature) !== row.signature ||
            typeof row.slot !== "number" || !Number.isSafeInteger(row.slot) || row.slot <= 0) throw new Error("Invalid finalized history entry.");
        return [{ signature: row.signature, slot: row.slot }];
      });
    } catch {
      unavailableReads++;
      throw new Error("Signature history unavailable.");
    }
  }

  async function inspect(rows: Candidate[], limit = MAX_TRANSACTIONS) {
    const next: Candidate[] = [];
    for (const row of rows) {
      candidates.add(row.signature);
      if (attempted.has(row.signature) || attempted.size >= limit) continue;
      attempted.add(row.signature);
      next.push(row);
    }
    for (let start = 0; start < next.length; start += BATCH_SIZE) {
      const batch = next.slice(start, start + BATCH_SIZE);
      const loaded = await Promise.allSettled(batch.map(async (row) => {
        const response = await rpc("getTransaction", [row.signature, parsedFinalized]);
        const tx = response.result;
        if (response.error || !tx?.meta || tx.transaction?.signatures?.[0] !== row.signature ||
            !Number.isSafeInteger(tx.slot) || tx.slot <= 0 || (row.slot !== undefined && row.slot !== tx.slot)) {
          throw new Error("Finalized transaction unavailable.");
        }
        return { tx: tx as ParsedStakingTransaction, deposit: stakeFastDeposit(tx, stakingMint) };
      }));
      for (const [index, response] of loaded.entries()) {
        if (response.status === "rejected") {
          unavailableReads++;
          continue;
        }
        transactions.set(batch[index].signature, response.value.tx);
        if (response.value.deposit) deposits.push(response.value.deposit);
      }
    }
  }

  if (signature) await inspect([{ signature }]);
  const archived = claim.status === "VERIFIED" ? usage?.receipt?.signature : undefined;
  const anchors = [archived, mint === STAKE_FAST_MINT ? STAKE_FAST_HISTORICAL_RECEIPT : undefined]
    .filter((value): value is string => typeof value === "string" && mainnetSignature(value) === value);
  for (const anchor of anchors) {
    if (deposits.length) break;
    await inspect([{ signature: anchor }]);
  }

  if (!signature && !deposits.length) {
    const history = await Promise.allSettled([readHistory(mint, 40), readHistory(STAKE_FAST_PROGRAM, 24)]);
    const [mintRows, programRows] = history.map(response => response.status === "fulfilled" ? response.value : []);
    const mintSignatures = new Set(mintRows.map(row => row.signature));
    const ordered = [...programRows.filter(row => mintSignatures.has(row.signature)), ...mintRows.slice(0, 2), ...programRows, ...mintRows];
    await inspect(ordered, 8);
    if (!deposits.length) await inspect(ordered);
  }

  const anchor = deposits[0];
  const vault = anchor?.vault;
  const vaultLinked = Boolean(vault && [vault.pool, vault.account, vault.position, vault.wallet].every(stakingAddress));
  if (!signature && vault && vaultLinked) {
    vaultHistory = await readHistory(vault.account, MAX_TRANSACTIONS).catch(() => undefined);
    if (vaultHistory) await inspect(vaultHistory);
  }

  const withdrawalReceipts = vault && vaultLinked
    ? Array.from(transactions.values()).flatMap(tx => stakeFastWithdrawal(tx, vault) ?? []).sort((a, b) => b.slot - a.slot)
    : [];
  const depositReceipts = deposits.filter(entry => entry.vault.account === vault?.account).map(entry => entry.receipt);
  const last = [
    ...depositReceipts.map(receipt => ({ ...receipt, action: "Deposit" as const })),
    ...withdrawalReceipts.map(receipt => ({ ...receipt, action: "Withdrawal" as const })),
  ].sort((a, b) => b.slot - a.slot)[0];
  const latest = last && { action: last.action, signature: last.signature, slot: last.slot, blockTime: last.blockTime };
  let snapshot: StakeFastSnapshot | undefined;
  if (vault && vaultLinked) {
    try {
      const minContextSlot = latest?.slot ?? anchor.receipt.slot;
      const response = await rpc("getMultipleAccounts", [[vault.pool, vault.account, vault.position], {
        ...finalized, encoding: "jsonParsed", minContextSlot,
      }]);
      if (!response.error) snapshot = stakeFastSnapshot(response.result, vault, now);
      if (!snapshot || snapshot.slot < minContextSlot || !snapshot.balance || !snapshot.position) unavailableReads++;
      if (snapshot && snapshot.slot < minContextSlot) snapshot = undefined;
    } catch { unavailableReads++; }
  }

  const suppliedReceipt = signature
    ? depositReceipts.some(receipt => receipt.signature === signature) ? "deposit"
      : withdrawalReceipts.some(receipt => receipt.signature === signature) ? "withdrawal"
        : transactions.has(signature) ? "not-matched" : "unavailable"
    : undefined;
  const historyComplete = vaultHistory?.every(row => transactions.has(row.signature));
  const recent = typeof latest?.blockTime === "number" && latest.blockTime <= now &&
    latest.blockTime >= now - ACTIVITY_WINDOW_DAYS * 86400 ? "observed"
    : historyComplete && typeof latest?.blockTime === "number" ? "none-in-sample" : "unknown";
  const withdrawals: NonNullable<StakingDeepCheck["withdrawals"]> = {
    status: withdrawalReceipts.length ? "verified"
      : historyComplete || (suppliedReceipt && suppliedReceipt !== "unavailable" && vaultLinked) ? "not-found" : "incomplete",
    receipts: withdrawalReceipts,
  };

  const remaining: string[] = [];
  if (!anchor) remaining.push("A finalized deposit that links this mint to its staking vault.");
  if (!withdrawalReceipts.length) remaining.push("A finalized withdrawal with a reconciled vault debit and wallet credit.");
  if (!snapshot?.balance || !snapshot.position) remaining.push("A readable finalized vault balance and sampled position.");
  if (recent === "unknown") remaining.push("Dated staking activity within the selected window.");

  return {
    ...result, mint, programId: STAKE_FAST_PROGRAM, sampled: candidates.size, inspected: transactions.size, unavailableReads,
    status: anchor ? "verified" : unavailableReads ? "incomplete" : "not-found",
    detail: anchor ? "A finalized deposit moved this mint into the verified staking vault."
      : unavailableReads ? "The available mainnet data could not link a deposit to this staking vault."
        : "No matching deposit was found in the sampled history.",
    receipt: anchor?.receipt, withdrawals,
    rewards: vaultLinked ? { status: "no-program-rewards", source: "https://stakefast.app/" } : undefined,
    activity: { snapshot, recent, windowDays: ACTIVITY_WINDOW_DAYS, latest },
    suppliedReceipt, remaining,
  };
}
