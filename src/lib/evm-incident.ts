import { receiptTokenMetadata, type ReceiptToken } from "./incident-token-metadata";
import { displayUnits } from "./airdrop-effects";
import { EIP7702_ZERO_ADDRESS, parseEip7702Transaction } from "./eip7702-inspector";
import { evmRpcCall, isValidEvmAddress, type EvmChainConfig } from "./evm-security";
import { detectRelayDepositsFromLogs, RELAY_DEPOSITORY_ADDRESS } from "./incident-relay-trace";
import type { IncidentReport } from "./wallet-incident";
import { incidentPublicFetch } from "./incident-public-http";

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const APPROVAL_FOR_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const ZERO_ADDRESS = "0x" + "0".repeat(40);
const UINT256_MAX = (1n << 256n) - 1n;
const MAX_LOGS = 256;
const wordPattern = /^0x[0-9a-f]{64}$/i;

export interface EvmIncidentTransaction {
  hash: string;
  from: string;
  to: string | null;
  input: string;
  value: string;
  blockHash: string | null;
  type?: string;
  authorizationList?: unknown;
}

export interface EvmIncidentReceipt {
  transactionHash: string;
  blockHash: string;
  blockNumber: string;
  status?: string;
  gasUsed?: string;
  effectiveGasPrice?: string;
  contractAddress?: string | null;
  logs?: unknown[];
}

interface EvmIncidentData {
  transaction: EvmIncidentTransaction;
  receipt: EvmIncidentReceipt | null;
  time: number | null;
  tokens: ReadonlyMap<string, ReceiptToken>;
}

export function isEvmTxHash(value: unknown): value is string {
  return typeof value === "string" && wordPattern.test(value);
}

function quantity(value: unknown): bigint | null {
  return typeof value === "string" && /^0x[\da-f]{1,64}$/i.test(value) ? BigInt(value) : null;
}

function toNumber(value: unknown) {
  const raw = quantity(value);
  return raw !== null && raw <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(raw) : null;
}

function address(value: unknown): string | null {
  return typeof value === "string" && isValidEvmAddress(value) ? value.toLowerCase() : null;
}

function topicAddress(word: unknown) {
  return typeof word === "string" && /^0x0{24}[0-9a-f]{40}$/i.test(word) ? "0x" + word.slice(-40).toLowerCase() : null;
}

function eventLog(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const log = value as { address?: unknown; topics?: unknown; data?: unknown; removed?: boolean };
  const contract = address(log.address);
  if (!contract || log.removed || !Array.isArray(log.topics) ||
    log.topics.length < 3 || log.topics.length > 4 ||
    !log.topics.every((topic: unknown) => isEvmTxHash(topic)) || typeof log.data !== "string") return null;
  const [signature, from, to, tokenId] = log.topics.map((topic: string) => topic.toLowerCase());
  const source = topicAddress(from);
  const target = topicAddress(to);
  if (!source || !target) return null;
  return { contract, signature, source, target, tokenId, data: log.data };
}

function tokenValue(raw: bigint, contract: string, chain: EvmChainConfig, metadata: ReceiptToken = {}) {
  const registered = chain.canonicalTokens.find(token => token.address.toLowerCase() === contract);
  const tokenSymbol = registered?.symbol ?? metadata.symbol;
  const tokenName = registered?.name ?? metadata.name;
  const rawAmount = raw.toString();
  const { decimals, currentDecimals } = metadata;
  return {
    rawAmount, tokenSymbol, tokenName,
    tokenLabelSource: registered ? "registry" as const : tokenSymbol || tokenName ? "contract" as const : undefined,
    tokenLabelBlock: metadata.currentLabel ? "latest" as const : undefined,
    tokenMetadataBlock: decimals !== undefined ? "receipt" as const : currentDecimals !== undefined ? "latest" as const : undefined,
    currentTokenAmount: decimals === undefined && currentDecimals !== undefined ? displayUnits(raw, currentDecimals) : undefined,
    amount: decimals === undefined ? rawAmount : displayUnits(raw, decimals),
    unit: decimals === undefined ? "base units" : tokenSymbol ?? "tokens",
  };
}

export function readEvmReceiptTokens(
  receipt: EvmIncidentReceipt | null, chain: EvmChainConfig, endpoint: string, wallet: string | null,
  rpc: typeof evmRpcCall, deadline: number,
) {
  if (!receipt || quantity(receipt.status) !== 1n) return Promise.resolve(new Map<string, ReceiptToken>());
  const logs = (Array.isArray(receipt.logs) ? receipt.logs : []).slice(0, MAX_LOGS).map(eventLog)
    .filter((log): log is NonNullable<typeof log> => log !== null && !log.tokenId && wordPattern.test(log.data) &&
      (log.signature === TRANSFER || log.signature === APPROVAL));
  // Wallet-related assets have priority if a receipt mentions more than five contracts.
  const contracts = [...new Set([
    ...logs.filter(log => wallet && (wallet === log.source || wallet === log.target)),
    ...logs,
  ].map(log => log.contract))].slice(0, 5);
  return receiptTokenMetadata(contracts, chain, endpoint, receipt, rpc, deadline);
}

function observedTransferFrom(tx: EvmIncidentTransaction, sender: string, log: NonNullable<ReturnType<typeof eventLog>>, raw: bigint) {
  if (log.tokenId || !sender || sender === log.source || address(tx.to) !== log.contract) return false;
  if (typeof tx.input !== "string" || !/^0x23b872dd[a-f0-9]{192}$/i.test(tx.input)) return false;
  return topicAddress("0x" + tx.input.slice(10, 74)) === log.source &&
    topicAddress("0x" + tx.input.slice(74, 138)) === log.target &&
    quantity("0x" + tx.input.slice(138)) === raw;
}

export function analyzeEvmIncident(hash: string, chain: EvmChainConfig, data: EvmIncidentData, wallet: string | null): IncidentReport {
  const { transaction: tx, receipt } = data;
  const sender = address(tx.from);
  const target = address(tx.to) ?? address(receipt?.contractAddress);
  const gasUsed = quantity(receipt?.gasUsed);
  const gasPrice = quantity(receipt?.effectiveGasPrice);
  const deposit = quantity(tx.type) === 0x7en;
  const status = quantity(receipt?.status);
  const report: IncidentReport = {
    network: chain.key, networkLabel: chain.shortName, explorerBase: chain.explorerUrl, nativeSymbol: chain.nativeSymbol,
    signature: hash, wallet, walletObserved: !!wallet && (wallet === sender || wallet === target),
    status: !receipt && tx.blockHash === null ? "pending"
      : status === 1n ? "success" : status === 0n ? "failed" : "metadata-unavailable",
    slot: toNumber(receipt?.blockNumber), time: data.time,
    feePayer: deposit ? null : sender,
    fee: deposit || gasUsed === null || gasPrice === null ? null : displayUnits(gasUsed * gasPrice, 18),
    signers: sender ? [sender] : [],
    transfers: [], approvals: [], balances: [], notes: [],
  };
  if (report.status !== "success") {
    report.notes.push(report.status === "pending" ? "This transaction has no mined receipt yet."
      : report.status === "failed" ? "The transaction reverted. A gas fee may still have been charged."
      : "The receipt did not establish an execution result.");
    return report;
  }

  report.notes.push("Evidence comes from the mined receipt and the outer transaction. This lookup does not include internal native transfers or historical allowance state.");
  if (report.fee !== null) report.notes.push("The execution fee is gas used × effective gas price. Extra chain-specific fees may be separate.");
  const value = quantity(tx.value);
  if (value && sender && target) report.transfers.push({
    instruction: "transaction value", asset: "native", mint: null, amount: displayUnits(value, 18),
    source: sender, destination: target, authority: sender, authorityType: "owner",
  });

  const logs = Array.isArray(receipt?.logs) ? receipt.logs : [];
  if (!Array.isArray(receipt?.logs)) report.notes.push("Receipt logs were unavailable.");
  if (logs.length > MAX_LOGS) report.notes.push("Only the first 256 receipt logs were inspected.");

  const eip7702 = parseEip7702Transaction(tx);
  if (eip7702.rootCauseCode !== "NOT_EIP7702") {
    report.notes.push(`EIP-7702 detected: ${eip7702.summary}`);
    const unknown = eip7702.authorizations.find(entry => entry.address !== EIP7702_ZERO_ADDRESS && !entry.knownDelegate);
    if (unknown) report.attachedContract = unknown.address;
    if (eip7702.notOldApprovalProof) {
      report.notes.push(eip7702.notOldApprovalProof);
    }
  }

  const relayDeposits = detectRelayDepositsFromLogs(
    logs.slice(0, MAX_LOGS).map((entry, idx) => {
      const rec = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
      return {
        address: typeof rec.address === "string" ? rec.address : undefined,
        topics: Array.isArray(rec.topics) ? rec.topics.filter((t): t is string => typeof t === "string") : undefined,
        data: typeof rec.data === "string" ? rec.data : undefined,
        instruction: `log ${idx + 1}`,
      };
    })
  );
  if (relayDeposits.length > 0) {
    report.notes.push(
      `Relay Protocol cross-chain deposit detected (Relay: Depository ${RELAY_DEPOSITORY_ADDRESS}). Inspect destination fill at https://relay.link/transaction/${hash}.`
    );
  }
  for (const [index, entry] of logs.slice(0, MAX_LOGS).entries()) {
    const log = eventLog(entry);
    if (!log) continue;
    const { contract, signature, source, target: destination, tokenId, data: eventData } = log;
    const instruction = "log " + (index + 1);
    if (signature === APPROVAL_FOR_ALL && !tokenId && wordPattern.test(eventData)) {
      const approved = quantity(eventData);
      if (approved !== 0n && approved !== 1n) continue;
      report.approvals.push({ instruction, action: approved ? "operator-approved" : "operator-revoked", account: contract, owner: source, target: destination });
    } else if (signature === TRANSFER || signature === APPROVAL) {
      const raw = tokenId ? (eventData === "0x" ? quantity(tokenId) : null)
        : wordPattern.test(eventData) ? quantity(eventData) : null;
      if (raw === null) continue;

      if (signature === TRANSFER) {
        const direct = observedTransferFrom(tx, sender ?? "", log, raw);
        report.transfers.push({
          instruction, asset: "token", mint: contract, source, destination,
          ...(tokenId ? { amount: null, tokenId: raw.toString() } : tokenValue(raw, contract, chain, data.tokens.get(contract))),
          authority: direct ? sender! : undefined, authorityType: direct ? "transfer-from" : "unknown",
        });
      } else {
        report.approvals.push({
          instruction, action: tokenId ? "nft-approval" : "allowance", account: contract, owner: source, target: destination,
          ...(tokenId ? { tokenId: raw.toString() } : { ...tokenValue(raw, contract, chain, data.tokens.get(contract)), unlimited: raw === UINT256_MAX }),
        });
      }
    } else continue;
    if (wallet && [source, destination, contract].includes(wallet)) report.walletObserved = true;
  }
  return report;
}

export function receiptRpc<T>(urls: string[], method: string, params: unknown[], options: { timeoutMs?: number } = {}) {
  return evmRpcCall<T>(urls, method, params, {
    ...options,
    fetchImpl: (input, init) => incidentPublicFetch(typeof input === "string" || input instanceof URL ? input : input.url, init ?? {}),
  });
}

export async function loadEvmReceiptBundle(
  hash: string, chain: EvmChainConfig, rpc: typeof evmRpcCall, deadline: number, timeoutMs = 5500,
) {
  let checkedEndpoint = false;
  let transactionFound = false;
  for (const endpoint of chain.rpcUrls) {
    const urls = [endpoint];
    if (Date.now() >= deadline) break;
    const options = () => ({ timeoutMs: Math.max(1, Math.min(timeoutMs, deadline - Date.now())) });
    const network = await rpc<string>(urls, "eth_chainId", [], options());
    if (quantity(network) !== BigInt(chain.chainId)) continue;
    checkedEndpoint = true;

    const [tx, receipt] = await Promise.all([
      rpc<EvmIncidentTransaction>(urls, "eth_getTransactionByHash", [hash], options()),
      rpc<EvmIncidentReceipt>(urls, "eth_getTransactionReceipt", [hash], options()),
    ]);
    if (!tx || tx.hash?.toLowerCase() !== hash || !address(tx.from)) continue;
    transactionFound = true;
    if (tx.blockHash === null && receipt === null) {
      return { tx, receipt, time: null, endpoint, chain };
    }
    if (!receipt || receipt.transactionHash?.toLowerCase() !== hash ||
      !isEvmTxHash(receipt.blockHash) || tx.blockHash?.toLowerCase() !== receipt.blockHash.toLowerCase()) continue;

    const block = await rpc<{ timestamp: string }>(urls, "eth_getBlockByHash", [receipt.blockHash, false], options());
    return { tx, receipt, time: toNumber(block?.timestamp), endpoint, chain };
  }

  if (!checkedEndpoint || transactionFound) throw new Error("No RPC confirmed the transaction receipt.");
  return null;
}

export async function loadEvmIncident(hash: string, chain: EvmChainConfig, wallet: string | null, rpc: typeof evmRpcCall = receiptRpc) {
  const deadline = Date.now() + 23_000;
  const bundle = await loadEvmReceiptBundle(hash, chain, rpc, deadline);
  if (!bundle) return null;
  const { tx, receipt, time, endpoint } = bundle;
  const tokens = await readEvmReceiptTokens(receipt, chain, endpoint, wallet, rpc, deadline);
  return analyzeEvmIncident(hash, chain, { transaction: tx, receipt, time, tokens }, wallet);
}
