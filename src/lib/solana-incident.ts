import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, SystemProgram } from "@solana/web3.js";
import type { ParsedTransactionWithMeta, TokenBalance } from "@solana/web3.js";
import bs58 from "bs58";
import { displayUnits } from "./airdrop-effects";
import { SOLANA_MAINNET_RPC_URL } from "./anchor-vault";
import { solAmount } from "./wallet-incident";
import type { IncidentApproval, IncidentReport, IncidentTransfer } from "./wallet-incident";
import { VersionedTransaction } from "@solana/web3.js";
import { analyzeBase64Transaction } from "./solana-parser";
import { getSingleSolTransfer, solanaMessageHash } from "./solana-transfer-review";
import type { FinalizedSolTransferReview } from "./solana-review-comparison";

const classicToken = TOKEN_PROGRAM_ID.toBase58();
const token2022 = TOKEN_2022_PROGRAM_ID.toBase58();
const system = SystemProgram.programId.toBase58();

export function validBase58(value: string, bytes: 32 | 64) {
  const maxLength = bytes === 32 ? 44 : 88;
  if (value.length < bytes || value.length > maxLength || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(value)) return false;
  return bs58.decode(value).length === bytes;
}

async function loadFinalizedTransaction<T>(read: (connection: Connection) => Promise<T | null>, matches: (tx: T) => boolean) {
  const endpoints = new Set([SOLANA_MAINNET_RPC_URL, "https://solana-rpc.publicnode.com"]);
  let missing = 0;
  // Some nodes only keep recent transactions, so "not here" from one of them isn't an answer while the other is too busy.
  for (const [attempt, endpoint] of [...endpoints, SOLANA_MAINNET_RPC_URL].entries()) {
    if (attempt === endpoints.size) {
      if (missing !== 1 || endpoints.size === 1) break;
      await new Promise(resolve => setTimeout(resolve, 1_200));
    }
    try {
      const connection = new Connection(endpoint, {
        disableRetryOnRateLimit: true,
        fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(6500) }),
      });
      const transaction = await read(connection);
      if (transaction) {
        if (!matches(transaction)) continue;
        return transaction;
      }
      missing++;
    } catch {
      // Keep provider details private and retry with the configured fallback.
    }
  }
  if (missing >= endpoints.size) return null;
  throw new Error("No Solana RPC returned transaction data.");
}

export function loadIncidentTransaction(signature: string) {
  return loadFinalizedTransaction(
    connection => connection.getParsedTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 1 }),
    transaction => transaction.transaction.signatures[0] === signature,
  );
}

export async function loadFinalizedSolTransferReview(signature: string): Promise<FinalizedSolTransferReview | null> {
  const record = await loadFinalizedTransaction(
    connection => connection.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 }),
    transaction => transaction.transaction.signatures[0] === signature,
  );
  if (!record) return null;
  const { message, signatures } = record.transaction;
  const status = !record.meta ? "metadata-unavailable" : record.meta.err !== null ? "failed" : "success";
  let transfer = null;
  if (status === "success") {
    const transaction = new VersionedTransaction(message, signatures.map(value => bs58.decode(value)));
    const raw = Buffer.from(transaction.serialize()).toString("base64");
    transfer = getSingleSolTransfer(analyzeBase64Transaction(raw).instructions);
  }
  return {
    status,
    messageHash: solanaMessageHash(message.serialize()),
    transfer,
    fee: record.meta ? solAmount(record.meta.fee) : null,
  };
}

type Instruction = ParsedTransactionWithMeta["transaction"]["message"]["instructions"][number];

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(value: unknown) {
  return typeof value === "string" && value.length ? value : undefined;
}

function tokenAmount(value: unknown, decimals: unknown) {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) return null;
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;
  return displayUnits(BigInt(value), decimals);
}

function orderedInstructions(transaction: ParsedTransactionWithMeta) {
  const inner = new Map(transaction.meta?.innerInstructions?.map(group => [group.index, group.instructions]));
  return transaction.transaction.message.instructions.flatMap((instruction, i) => [
    { instruction, ref: String(i + 1) },
    ...(inner.get(i) ?? []).map((nested, j) => ({ instruction: nested, ref: (i + 1) + "." + (j + 1) })),
  ]);
}

function tokenSnapshots(balances: TokenBalance[] | null | undefined, accounts: string[]) {
  const entries = new Map<string, TokenBalance>();
  for (const balance of balances ?? []) {
    const address = accounts[balance.accountIndex];
    if (address) entries.set(address, balance);
  }
  return entries;
}

function parseApproval(info: Record<string, unknown>, type: string, ref: string, snapshot?: TokenBalance): IncidentApproval | null {
  const account = text(info.source ?? info.account);
  if (!account) return null;
  if (type === "approve" || type === "approveChecked") {
    const target = text(info.delegate);
    if (!target) return null;
    const amount = record(info.tokenAmount);
    return {
      instruction: ref, action: "approve", account, target,
      owner: text(info.owner ?? info.multisigOwner),
      mint: text(info.mint) ?? snapshot?.mint,
      amount: tokenAmount(amount.amount ?? info.amount, amount.decimals ?? snapshot?.uiTokenAmount.decimals) ?? undefined,
    };
  }
  if (type === "revoke") return { instruction: ref, action: "revoke", account, owner: text(info.owner ?? info.multisigOwner) };
  if (type === "setAuthority" && info.authorityType === "accountOwner") {
    return { instruction: ref, action: "change-owner", account, owner: text(info.authority ?? info.multisigAuthority), target: text(info.newAuthority) };
  }
  return null;
}

function getParsed(instruction: Instruction) {
  if (!("parsed" in instruction)) return null;
  const parsed = record(instruction.parsed);
  return { type: text(parsed.type) ?? "", info: record(parsed.info) };
}

export function analyzeIncident(signature: string, transaction: ParsedTransactionWithMeta, wallet: string | null): IncidentReport {
  const keys = transaction.transaction.message.accountKeys;
  const accounts = keys.map(key => key.pubkey.toBase58());
  const meta = transaction.meta;
  const before = tokenSnapshots(meta?.preTokenBalances, accounts);
  const after = tokenSnapshots(meta?.postTokenBalances, accounts);
  const report: IncidentReport = {
    network: "solana", networkLabel: "Solana mainnet",
    explorerBase: "https://explorer.solana.com", nativeSymbol: "SOL",
    signature, wallet, walletObserved: !!wallet && (accounts.includes(wallet) ||
      [...before.values(), ...after.values()].some(balance => balance.owner === wallet)),
    status: !meta ? "metadata-unavailable" : meta.err !== null ? "failed" : "success",
    slot: transaction.slot,
    time: transaction.blockTime ?? null,
    feePayer: accounts[0] ?? null,
    fee: meta ? solAmount(meta.fee) : null,
    signers: keys.filter(key => key.signer).map(key => key.pubkey.toBase58()),
    transfers: [], approvals: [], balances: [], notes: [],
  };

  if (!meta || report.status === "failed") {
    report.notes.push(!meta ? "The RPC did not return execution metadata."
      : "The transaction failed. Its instructions did not commit. A network fee may still have been charged.");
    return report;
  }

  if (!meta.innerInstructions) report.notes.push("Inner instructions were unavailable, so the transfer and authority records may be incomplete.");
  const trace = orderedInstructions(transaction);
  const owners = new Map<string, string>();
  if (meta.innerInstructions) {
    for (const [account, balance] of before) {
      if (balance.owner) owners.set(account, balance.owner);
    }
  }
  const liveApprovals = new Map<string, IncidentApproval>();
  for (const { instruction, ref } of trace) {
    const program = instruction.programId.toBase58();
    if (program !== system && program !== classicToken && program !== token2022) continue;
    const parsed = getParsed(instruction);
    if (!parsed && program !== system && "accounts" in instruction) {
      for (const key of instruction.accounts) {
        owners.delete(key.toBase58());
        liveApprovals.delete(key.toBase58());
      }
      report.notes.push("An undecoded token instruction may limit authority attribution.");
    }
    if (!parsed) continue;
    const { type, info } = parsed;
    const source = text(info.source);
    const destination = text(info.destination);
    if (program === system && (type === "transfer" || type === "transferWithSeed") && source && destination && source !== destination) {
      report.transfers.push({
        instruction: ref, asset: "sol", mint: null, amount: typeof info.lamports === "number" ? solAmount(info.lamports) : null,
        source, destination, authority: type === "transferWithSeed" ? text(info.sourceBase) : source,
        authorityType: type === "transferWithSeed" ? "unknown" : "owner",
      });
      continue;
    }
    if (program !== classicToken && program !== token2022) continue;
    const tokenAccount = text(info.account ?? info.source);
    if (tokenAccount && (type.startsWith("initializeAccount") || type === "closeAccount")) {
      const owner = type !== "closeAccount" ? text(info.owner) : undefined;
      if (owner && meta.innerInstructions) owners.set(tokenAccount, owner);
      else owners.delete(tokenAccount);
      liveApprovals.delete(tokenAccount);
    }
    const approval = parseApproval(info, type, ref, tokenAccount ? before.get(tokenAccount) ?? after.get(tokenAccount) : undefined);
    if (approval) {
      report.approvals.push(approval);
      if (approval.action === "approve") liveApprovals.set(approval.account, approval);
      else liveApprovals.delete(approval.account);
      if (approval.action === "change-owner") {
        if (approval.target && meta.innerInstructions) owners.set(approval.account, approval.target);
        else owners.delete(approval.account);
      }
      continue;
    }

    if (!source || !destination || source === destination || !["transfer", "transferChecked", "transferCheckedWithFee"].includes(type)) continue;
    const sourcePre = before.get(source);
    const sourcePost = after.get(source);
    const destinationPre = before.get(destination);
    const destinationPost = after.get(destination);
    const sourceOwner = owners.get(source);
    const destinationOwner = owners.get(destination);
    const authority = text(info.authority ?? info.multisigAuthority);
    const mint = text(info.mint) ?? sourcePre?.mint ?? sourcePost?.mint ?? destinationPost?.mint ?? destinationPre?.mint ?? null;
    const amount = record(info.tokenAmount);
    const event: IncidentTransfer = {
      instruction: ref, asset: "token", source, destination, sourceOwner, destinationOwner, authority, mint,
      amount: tokenAmount(amount.amount ?? info.amount,
        amount.decimals ?? sourcePre?.uiTokenAmount.decimals ?? sourcePost?.uiTokenAmount.decimals ?? destinationPost?.uiTokenAmount.decimals),
      authorityType: "unknown",
    };
    if (sourceOwner && authority) {
      const sameTxApproval = liveApprovals.get(source);
      if (sourceOwner === authority) event.authorityType = "owner";
      else {
        event.authorityType = program === classicToken ? "delegate" : "other";
        if (sameTxApproval?.target === authority) event.approvalInstruction = sameTxApproval.instruction;
      }
    }
    report.transfers.push(event);
  }

  let missingBalances = meta.preBalances.length !== accounts.length || meta.postBalances.length !== accounts.length ||
    !meta.preTokenBalances || !meta.postTokenBalances;
  for (const [index, account] of accounts.entries()) {
    const oldLamports = meta.preBalances[index];
    const newLamports = meta.postBalances[index];
    if (Number.isSafeInteger(oldLamports) && Number.isSafeInteger(newLamports)) {
      const delta = BigInt(newLamports) - BigInt(oldLamports);
      if (delta) report.balances.push({ account, mint: null, delta: displayUnits(delta, 9) });
    } else missingBalances = true;

    const oldToken = before.get(account);
    const newToken = after.get(account);
    if (!oldToken && !newToken) continue;
    const token = newToken ?? oldToken!;
    const start = oldToken?.uiTokenAmount.amount ?? (meta.preTokenBalances && oldLamports === 0 ? "0" : null);
    const end = newToken?.uiTokenAmount.amount ?? (meta.postTokenBalances && newLamports === 0 ? "0" : null);
    if (start === null || end === null || !/^\d{1,20}$/.test(start) || !/^\d{1,20}$/.test(end) ||
      (oldToken && newToken && (oldToken.mint !== newToken.mint || oldToken.uiTokenAmount.decimals !== newToken.uiTokenAmount.decimals))) {
      missingBalances = true;
      continue;
    }
    const rawDelta = BigInt(end) - BigInt(start);
    const decimals = token.uiTokenAmount.decimals;
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
      missingBalances = true;
      continue;
    }
    if (rawDelta) report.balances.push({
      account, mint: token.mint, delta: displayUnits(rawDelta, decimals),
      owner: (rawDelta < 0n ? oldToken : newToken)?.owner ?? token.owner,
    });
  }
  if (missingBalances) report.notes.push("Some balance snapshots were missing or could not be compared.");
  report.notes = [...new Set(report.notes)];
  return report;
}

