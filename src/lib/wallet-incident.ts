import { displayUnits } from "./airdrop-effects";
import type { EvmChainKey } from "./evm-security";

export const evidenceLimit =
  "On-chain data can show signatures and instructions. It cannot establish who controlled a key, what site was opened, or whether the wallet holder intended the action.";

export type IncidentNetwork = "solana" | "tron" | EvmChainKey;
export type TransferAuthority = "owner" | "delegate" | "other" | "transfer-from" | "unknown";

export interface IncidentTransfer {
  instruction: string;
  asset: "sol" | "native" | "token";
  mint: string | null;
  amount: string | null;
  unit?: string;
  rawAmount?: string;
  tokenName?: string;
  tokenSymbol?: string;
  tokenLabelSource?: "registry" | "contract";
  tokenLabelBlock?: "latest";
  tokenMetadataBlock?: "receipt" | "latest";
  currentTokenAmount?: string;
  tokenId?: string;
  source: string;
  destination: string;
  sourceOwner?: string;
  destinationOwner?: string;
  authority?: string;
  authorityType: TransferAuthority;
  approvalInstruction?: string;
}

export interface IncidentApproval {
  instruction: string;
  action: "approve" | "revoke" | "change-owner" | "allowance" | "nft-approval" | "operator-approved" | "operator-revoked";
  account: string;
  owner?: string;
  target?: string;
  amount?: string;
  unit?: string;
  tokenId?: string;
  unlimited?: boolean;
  mint?: string;
}

export interface IncidentBalance {
  account: string;
  owner?: string;
  mint: string | null;
  delta: string;
}

export interface IncidentReport {
  /** Server-issued evidence proof used only when the reader chooses to share. */
  shareProof?: string;
  network: IncidentNetwork;
  networkLabel: string;
  explorerBase: string;
  nativeSymbol: string;
  signature: string;
  wallet: string | null;
  walletObserved: boolean;
  status: "success" | "failed" | "pending" | "metadata-unavailable";
  slot: number | null;
  time: number | null;
  feePayer: string | null;
  fee: string | null;
  signers: string[];
  transfers: IncidentTransfer[];
  approvals: IncidentApproval[];
  balances: IncidentBalance[];
  /** EIP-7702: the transaction asked to attach this contract to a wallet, and we don't recognize it. */
  attachedContract?: string;
  notes: string[];
}

export interface IncidentFlowBranch {
  reviewed: number;
  incomplete: number;
  olderActivity: boolean;
  transfers: {
    signature: string;
    slot: number;
    time: number | null;
    transfer: IncidentTransfer;
  }[];
}

export function authorityLabel(transfer: IncidentTransfer) {
  switch (transfer.authorityType) {
    case "owner": return transfer.asset === "token" ? "Token-account owner" : "Source authority";
    case "delegate": return "SPL delegate";
    case "other": return "Non-owner token authority";
    case "transfer-from": return "Direct transferFrom caller";
    default: return "Authority role unverified";
  }
}

export function incidentAmount(transfer: IncidentTransfer, nativeSymbol: string) {
  if (transfer.tokenId !== undefined) return "NFT #" + transfer.tokenId;
  if (transfer.amount === null) return "Amount unavailable";
  return transfer.amount + " " + (transfer.unit ?? (transfer.asset === "token" ? "tokens" : nativeSymbol));
}

export function solAmount(lamports: number) {
  return Number.isSafeInteger(lamports) && lamports >= 0 ? displayUnits(BigInt(lamports), 9) : null;
}

