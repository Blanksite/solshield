/**
 * Native TRON Mainnet Drain & Multisig Hijack Autopsy Engine
 *
 * Zero-dependency public TronGrid API forensic analyzer that decodes:
 * - TRC-20 `Transfer` & `Approval` event logs (USDT, USDC, WTRX, USDD, etc.)
 * - `TriggerSmartContract` selectors (`transfer`, `transferFrom`, `approve`, custom sweepers)
 * - `AccountPermissionUpdateContract` (TRON multisig takeover — #1 TRON wallet drainer!)
 * - Native TRX (`TransferContract`) & TRC-10 (`TransferAssetContract`) drains
 * - Live `wallet/getaccount` owner/active permission audit on the affected TRON wallet so
 *   victims pasting a USDT drain tx immediately see if their account is multisig-hijacked.
 */

import crypto from "node:crypto";
import { displayUnits } from "./airdrop-effects";
import type {
  IncidentApproval,
  IncidentReport,
  IncidentTransfer,
} from "./wallet-incident";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>(
  BASE58_ALPHABET.split("").map((ch, i) => [ch, i])
);

const TRON_TX_HASH_RE = /^[0-9a-f]{64}$/i;
const TRON_BASE58_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TRC20_TRANSFER_TOPIC =
  "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TRC20_APPROVAL_TOPIC =
  "8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";

const TRONGRID_BASE = "https://api.trongrid.io";
export const TRONSCAN_BASE = "https://tronscan.org";

export interface KnownTronToken {
  address: string;
  symbol: string;
  decimals: number;
}

export const KNOWN_TRON_TOKENS: Record<string, KnownTronToken> = {
  TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: {
    address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    symbol: "USDT",
    decimals: 6,
  },
  TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8: {
    address: "TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8",
    symbol: "USDC",
    decimals: 6,
  },
  TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR: {
    address: "TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR",
    symbol: "WTRX",
    decimals: 6,
  },
  TPYmHEhy5n8TCEfYGqW2rPxsghSfzghPDn: {
    address: "TPYmHEhy5n8TCEfYGqW2rPxsghSfzghPDn",
    symbol: "USDD",
    decimals: 18,
  },
  TMwFHYXLJaRUPeW6421aqXL4ZEzPRFGkGT: {
    address: "TMwFHYXLJaRUPeW6421aqXL4ZEzPRFGkGT",
    symbol: "USDJ",
    decimals: 18,
  },
  TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S: {
    address: "TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S",
    symbol: "SUN",
    decimals: 18,
  },
  TAFjULxiVgT4qWk6UZwjqwZXTSaGaqnVp4: {
    address: "TAFjULxiVgT4qWk6UZwjqwZXTSaGaqnVp4",
    symbol: "BTT",
    decimals: 18,
  },
  TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7: {
    address: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
    symbol: "WIN",
    decimals: 6,
  },
};

function doubleSha256(buf: Buffer): Buffer {
  const first = crypto.createHash("sha256").update(buf).digest();
  return crypto.createHash("sha256").update(first).digest();
}

function encodeBase58(bytes: Buffer): string {
  let num = BigInt("0x" + (bytes.toString("hex") || "0"));
  let encoded = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  for (const byte of bytes) {
    if (byte === 0) encoded = "1" + encoded;
    else break;
  }
  return encoded;
}

function decodeBase58(input: string): Buffer | null {
  let num = 0n;
  for (const ch of input) {
    const digit = BASE58_MAP.get(ch);
    if (digit === undefined) return null;
    num = num * 58n + BigInt(digit);
  }
  let hex = num.toString(16);
  if (hex.length % 2 !== 0) hex = "0" + hex;
  const raw = num === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let leadingZeros = 0;
  for (const ch of input) {
    if (ch === "1") leadingZeros += 1;
    else break;
  }
  return Buffer.concat([Buffer.alloc(leadingZeros), raw]);
}

export function isTronTxHash(raw: string): boolean {
  return TRON_TX_HASH_RE.test(raw.trim());
}

export function isValidTronAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!TRON_BASE58_RE.test(trimmed)) return false;
  const decoded = decodeBase58(trimmed);
  if (!decoded || decoded.length !== 25 || decoded[0] !== 0x41) return false;
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21, 25);
  return doubleSha256(payload).subarray(0, 4).equals(checksum);
}

/**
 * Converts a 20-byte EVM hex address, 21-byte TRON hex address (`41...`),
 * or 32-byte ABI-padded topic into canonical Base58Check TRON `T...` format.
 */
export function tronHexToBase58(rawHex: string | null | undefined): string | null {
  if (!rawHex) return null;
  const trimmed = rawHex.trim();
  if (isValidTronAddress(trimmed)) return trimmed;
  const clean = trimmed.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(clean)) return null;

  let payloadHex: string;
  if (clean.length === 42 && clean.startsWith("41")) {
    payloadHex = clean;
  } else if (clean.length === 40) {
    payloadHex = "41" + clean;
  } else if (clean.length === 64) {
    payloadHex = "41" + clean.slice(24);
  } else {
    return null;
  }

  const payload = Buffer.from(payloadHex, "hex");
  const checksum = doubleSha256(payload).subarray(0, 4);
  return encodeBase58(Buffer.concat([payload, checksum]));
}

export interface TronPermissionKey {
  address: string;
  weight: number;
}

export interface TronPermissionObject {
  permission_name?: string;
  threshold?: number;
  operations?: string;
  keys?: TronPermissionKey[];
}

export interface TronAccountResponse {
  address?: string;
  balance?: number;
  owner_permission?: TronPermissionObject;
  active_permission?: TronPermissionObject[];
}

export interface TronPermissionAudit {
  walletAddress: string;
  checked: boolean;
  isHijacked: boolean;
  victimHasSoloOwnerControl: boolean;
  ownerThreshold: number;
  ownerKeys: TronPermissionKey[];
  foreignSigners: string[];
  activePermissionCount: number;
  summary: string;
}

export interface TronRawTransaction {
  txID?: string;
  ret?: Array<{ contractRet?: string }>;
  signature?: string[];
  raw_data?: {
    timestamp?: number;
    expiration?: number;
    contract?: Array<{
      type?: string;
      parameter?: {
        value?: Record<string, unknown>;
        type_url?: string;
      };
    }>;
  };
}

export interface TronTransactionInfo {
  id?: string;
  fee?: number;
  blockNumber?: number;
  blockTimeStamp?: number;
  contractResult?: string[];
  contract_address?: string;
  receipt?: {
    result?: string;
    energy_usage_total?: number;
    net_usage?: number;
  };
  resMessage?: string;
  log?: Array<{
    address?: string;
    topics?: string[];
    data?: string;
  }>;
}

export interface TronAutopsyResult {
  txHash: string;
  contractType: string;
  affectedWallet: string | null;
  outerSender: string | null;
  rootCause:
    | "TRON_MULTISIG_PERMISSION_HIJACK"
    | "TRON_TRC20_APPROVAL_DRAIN"
    | "DIRECT_OWNER_TRANSFER"
    | "CONTRACT_INTERACTION"
    | "FAILED_OR_PENDING";
  headline: string;
  explanation: string;
  isOldApproval: boolean;
  emergencyActions: string[];
  permissionAudit: TronPermissionAudit | null;
  incident: IncidentReport;
}

async function tronGridPost<T>(
  endpoint: string,
  body: Record<string, unknown>,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<T | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 5500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const apiKey = process.env.TRONGRID_API_KEY?.trim();
  try {
    const res = await fetchImpl(`${TRONGRID_BASE}${endpoint}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { "TRON-PRO-API-KEY": apiKey } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as T;
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTronTxBundle(
  rawHash: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<{ tx: TronRawTransaction; info: TronTransactionInfo | null } | null> {
  const hash = rawHash.trim().replace(/^0x/i, "").toLowerCase();
  if (!isTronTxHash(hash)) return null;

  const [tx, info] = await Promise.all([
    tronGridPost<TronRawTransaction>(
      "/wallet/gettransactionbyid",
      { value: hash, visible: true },
      options
    ),
    tronGridPost<TronTransactionInfo>(
      "/wallet/gettransactioninfobyid",
      { value: hash, visible: true },
      options
    ),
  ]);

  if (!tx || tx.txID?.toLowerCase() !== hash) return null;
  return { tx, info: info && info.id ? info : null };
}

export function analyzeTronAccountPermissions(
  account: TronAccountResponse | null,
  rawWalletAddress: string
): TronPermissionAudit {
  const walletAddress = tronHexToBase58(rawWalletAddress) ?? rawWalletAddress;
  if (!account || (!account.address && !account.owner_permission && !account.active_permission)) {
    return {
      walletAddress,
      checked: false,
      isHijacked: false,
      victimHasSoloOwnerControl: true,
      ownerThreshold: 1,
      ownerKeys: [],
      foreignSigners: [],
      activePermissionCount: 0,
      summary: "Account permission state unavailable (unactivated or RPC unavailable).",
    };
  }

  const ownerPerm = account.owner_permission;
  const ownerThreshold =
    typeof ownerPerm?.threshold === "number" && ownerPerm.threshold > 0
      ? ownerPerm.threshold
      : 1;
  const ownerKeys: TronPermissionKey[] = (ownerPerm?.keys ?? [])
    .map((k) => ({
      address: tronHexToBase58(k.address) ?? k.address,
      weight: typeof k.weight === "number" ? k.weight : 1,
    }))
    .filter((k) => Boolean(k.address));

  const foreignSet = new Set<string>();
  for (const k of ownerKeys) {
    if (k.address !== walletAddress) foreignSet.add(k.address);
  }
  const activePerms = Array.isArray(account.active_permission)
    ? account.active_permission
    : [];
  for (const perm of activePerms) {
    for (const k of perm.keys ?? []) {
      const addr = tronHexToBase58(k.address) ?? k.address;
      if (addr && addr !== walletAddress) foreignSet.add(addr);
    }
  }

  const selfOwnerWeight = ownerKeys
    .filter((k) => k.address === walletAddress)
    .reduce((sum, k) => sum + k.weight, 0);
  const victimHasSoloOwnerControl =
    ownerKeys.length === 0 ? true : selfOwnerWeight >= ownerThreshold && foreignSet.size === 0;
  const foreignSigners = Array.from(foreignSet);
  const isHijacked =
    foreignSigners.length > 0 || (ownerKeys.length > 0 && selfOwnerWeight < ownerThreshold);

  let summary = "Standard single-owner TRON account — owner permission intact.";
  if (isHijacked) {
    if (ownerKeys.length > 0 && selfOwnerWeight === 0) {
      summary = `CRITICAL MULTISIG TAKEOVER: Owner permission was replaced by ${foreignSigners.join(", ") || "foreign key(s)"} (threshold ${ownerThreshold}). The original seed can NO LONGER sign transactions.`;
    } else if (ownerKeys.length > 0 && selfOwnerWeight < ownerThreshold) {
      summary = `CRITICAL MULTISIG LOCKOUT: Owner threshold is ${ownerThreshold}, victim weight is only ${selfOwnerWeight}, and foreign signer(s) ${foreignSigners.join(", ")} control execution.`;
    } else {
      summary = `WARNING: Foreign cosigner(s) ${foreignSigners.join(", ")} are authorized on this TRON account's permissions.`;
    }
  }

  return {
    walletAddress,
    checked: true,
    isHijacked,
    victimHasSoloOwnerControl,
    ownerThreshold,
    ownerKeys,
    foreignSigners,
    activePermissionCount: activePerms.length,
    summary,
  };
}

export async function fetchTronAccountPermissions(
  walletAddress: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<TronPermissionAudit> {
  const account = await tronGridPost<TronAccountResponse>(
    "/wallet/getaccount",
    { address: walletAddress, visible: true },
    options
  );
  return analyzeTronAccountPermissions(account, walletAddress);
}

function parseHexUint256(rawHex: string | undefined): bigint | null {
  if (!rawHex) return null;
  const clean = rawHex.replace(/^0x/i, "").trim();
  if (!clean || !/^[0-9a-f]+$/i.test(clean)) return null;
  try {
    return BigInt("0x" + clean);
  } catch {
    return null;
  }
}

function formatTronTokenAmount(
  rawAmount: bigint,
  contractBase58: string | null
): { amount: string; unit: string } {
  const known = contractBase58 ? KNOWN_TRON_TOKENS[contractBase58] : undefined;
  if (known) {
    return {
      amount: displayUnits(rawAmount, known.decimals),
      unit: known.symbol,
    };
  }
  return {
    amount: rawAmount.toString(),
    unit: contractBase58 ? `TRC-20 (${contractBase58.slice(0, 6)}…)` : "TRC-20",
  };
}

export function analyzeTronTransaction(params: {
  txHash: string;
  tx: TronRawTransaction;
  info: TronTransactionInfo | null;
  permissionAudit?: TronPermissionAudit | null;
  walletHint?: string | null;
}): TronAutopsyResult {
  const { tx, info, permissionAudit = null } = params;
  const txHash = params.txHash.trim().replace(/^0x/i, "").toLowerCase();
  const contract = tx.raw_data?.contract?.[0];
  const contractType = contract?.type ?? "UnknownContract";
  const value = contract?.parameter?.value ?? {};

  const outerSender =
    tronHexToBase58(typeof value.owner_address === "string" ? value.owner_address : null) ??
    null;
  const contractAddr =
    tronHexToBase58(
      typeof value.contract_address === "string"
        ? value.contract_address
        : info?.contract_address ?? null
    ) ?? null;

  const contractRet = tx.ret?.[0]?.contractRet ?? info?.receipt?.result ?? "";
  const status: IncidentReport["status"] =
    contractRet === "SUCCESS" || (contractRet === "" && info?.blockNumber !== undefined)
      ? "success"
      : contractRet
        ? "failed"
        : "pending";

  const timestampMs = info?.blockTimeStamp ?? tx.raw_data?.timestamp ?? null;
  const timeSec =
    typeof timestampMs === "number" && Number.isFinite(timestampMs)
      ? Math.floor(timestampMs / 1000)
      : null;
  const feeSun = typeof info?.fee === "number" && info.fee > 0 ? info.fee : null;
  const feeStr = feeSun !== null ? `${displayUnits(BigInt(feeSun), 6)} TRX` : null;

  const transfers: IncidentTransfer[] = [];
  const approvals: IncidentApproval[] = [];
  const notes: string[] = [];

  let calldataSelector = "";
  let isTransferFromCall = false;
  let isPermissionUpdateTx = contractType === "AccountPermissionUpdateContract";
  let updatedForeignKeys: string[] = [];

  if (contractType === "TransferContract") {
    const toAddr =
      tronHexToBase58(typeof value.to_address === "string" ? value.to_address : null) ?? "";
    const amountSun =
      typeof value.amount === "number" && Number.isFinite(value.amount)
        ? BigInt(Math.max(0, Math.floor(value.amount)))
        : null;
    if (outerSender && toAddr) {
      transfers.push({
        instruction: "TransferContract",
        asset: "native",
        mint: null,
        amount: amountSun !== null ? displayUnits(amountSun, 6) : null,
        unit: "TRX",
        source: outerSender,
        destination: toAddr,
        authority: outerSender,
        authorityType: permissionAudit?.isHijacked ? "other" : "owner",
      });
    }
  } else if (contractType === "AccountPermissionUpdateContract") {
    isPermissionUpdateTx = true;
    const ownerObj = value.owner as TronPermissionObject | undefined;
    const activeObjs = Array.isArray(value.actives)
      ? (value.actives as TronPermissionObject[])
      : [];
    const newForeign = new Set<string>();
    for (const k of ownerObj?.keys ?? []) {
      const addr = tronHexToBase58(k.address) ?? k.address;
      if (addr && addr !== outerSender) newForeign.add(addr);
    }
    for (const act of activeObjs) {
      for (const k of act.keys ?? []) {
        const addr = tronHexToBase58(k.address) ?? k.address;
        if (addr && addr !== outerSender) newForeign.add(addr);
      }
    }
    updatedForeignKeys = Array.from(newForeign);
    for (const foreign of updatedForeignKeys) {
      approvals.push({
        instruction: "AccountPermissionUpdateContract",
        action: "change-owner",
        account: outerSender ?? "unknown",
        owner: outerSender ?? undefined,
        target: foreign,
      });
    }
    notes.push(
      `AccountPermissionUpdateContract executed on ${outerSender ?? "wallet"} (owner threshold=${ownerObj?.threshold ?? "?"}, foreign signer(s): ${updatedForeignKeys.join(", ") || "none"}).`
    );
  } else if (contractType === "TriggerSmartContract") {
    const rawData =
      typeof value.data === "string" ? value.data.replace(/^0x/i, "").toLowerCase() : "";
    calldataSelector = rawData.slice(0, 8);
    if (calldataSelector === "23b872dd" && rawData.length >= 200) {
      isTransferFromCall = true;
      const fromAddr = tronHexToBase58(rawData.slice(8, 72));
      const toAddr = tronHexToBase58(rawData.slice(72, 136));
      const amt = parseHexUint256(rawData.slice(136, 200));
      if (fromAddr && toAddr && amt !== null) {
        const formatted = formatTronTokenAmount(amt, contractAddr);
        transfers.push({
          instruction: "TRC-20 transferFrom",
          asset: "token",
          mint: contractAddr,
          amount: formatted.amount,
          unit: formatted.unit,
          source: fromAddr,
          destination: toAddr,
          authority: outerSender ?? undefined,
          authorityType: "transfer-from",
        });
      }
    } else if (calldataSelector === "095ea7b3" && rawData.length >= 136) {
      const spender = tronHexToBase58(rawData.slice(8, 72));
      const amt = parseHexUint256(rawData.slice(72, 136));
      const unlimited = amt !== null && amt >= BigInt("0xffffffffffffffffffffffff");
      if (spender) {
        const formatted = amt !== null ? formatTronTokenAmount(amt, contractAddr) : null;
        approvals.push({
          instruction: "TRC-20 approve",
          action: amt === 0n ? "revoke" : "approve",
          account: outerSender ?? "unknown",
          owner: outerSender ?? undefined,
          target: spender,
          amount: unlimited ? "UNLIMITED" : formatted?.amount,
          unit: formatted?.unit,
          unlimited,
          mint: contractAddr ?? undefined,
        });
      }
    }
  }

  // Parse all TRC-20 Transfer / Approval event logs from receipt (catches custom sweepers & routers too)
  if (Array.isArray(info?.log) && info.log.length > 0) {
    info.log.slice(0, 64).forEach((entry, idx) => {
      const topic0 = (entry.topics?.[0] ?? "").replace(/^0x/i, "").toLowerCase();
      const logContract = tronHexToBase58(entry.address) ?? contractAddr;
      if (topic0 === TRC20_TRANSFER_TOPIC && (entry.topics?.length ?? 0) >= 3) {
        const fromAddr = tronHexToBase58(entry.topics?.[1]);
        const toAddr = tronHexToBase58(entry.topics?.[2]);
        const amt = parseHexUint256(entry.data);
        if (fromAddr && toAddr && amt !== null) {
          const alreadyLogged = transfers.some(
            (t) =>
              t.mint === logContract &&
              t.source === fromAddr &&
              t.destination === toAddr
          );
          if (!alreadyLogged) {
            const formatted = formatTronTokenAmount(amt, logContract);
            const pulledByThirdParty = Boolean(outerSender && fromAddr !== outerSender);
            if (pulledByThirdParty) isTransferFromCall = true;
            transfers.push({
              instruction: `TRC-20 Transfer log #${idx + 1}`,
              asset: "token",
              mint: logContract,
              amount: formatted.amount,
              unit: formatted.unit,
              source: fromAddr,
              destination: toAddr,
              authority: outerSender ?? undefined,
              authorityType: pulledByThirdParty
                ? "transfer-from"
                : permissionAudit?.isHijacked
                  ? "other"
                  : "owner",
            });
          }
        }
      } else if (topic0 === TRC20_APPROVAL_TOPIC && (entry.topics?.length ?? 0) >= 3) {
        const ownerAddr = tronHexToBase58(entry.topics?.[1]);
        const spenderAddr = tronHexToBase58(entry.topics?.[2]);
        const amt = parseHexUint256(entry.data);
        const unlimited = amt !== null && amt >= BigInt("0xffffffffffffffffffffffff");
        if (ownerAddr && spenderAddr) {
          const alreadyLogged = approvals.some(
            (a) => a.mint === logContract && a.target === spenderAddr
          );
          if (!alreadyLogged) {
            approvals.push({
              instruction: `TRC-20 Approval log #${idx + 1}`,
              action: amt === 0n ? "revoke" : "approve",
              account: ownerAddr,
              owner: ownerAddr,
              target: spenderAddr,
              amount: unlimited ? "UNLIMITED" : amt?.toString(),
              unlimited,
              mint: logContract ?? undefined,
            });
          }
        }
      }
    });
  }

  const affectedWallet =
    (params.walletHint && isValidTronAddress(params.walletHint) ? params.walletHint.trim() : null) ??
    transfers[0]?.source ??
    outerSender;

  if (permissionAudit?.checked) {
    notes.push(permissionAudit.summary);
  }

  const incident: IncidentReport = {
    network: "tron",
    networkLabel: "TRON Mainnet",
    explorerBase: TRONSCAN_BASE,
    nativeSymbol: "TRX",
    signature: txHash,
    wallet: affectedWallet,
    walletObserved: Boolean(affectedWallet),
    status,
    slot: typeof info?.blockNumber === "number" ? info.blockNumber : null,
    time: timeSec,
    feePayer: outerSender,
    fee: feeStr,
    signers: outerSender ? [outerSender] : [],
    transfers,
    approvals,
    balances: [],
    notes,
  };

  if (status !== "success") {
    return {
      txHash,
      contractType,
      affectedWallet,
      outerSender,
      rootCause: "FAILED_OR_PENDING",
      headline: `TRON Transaction ${status.toUpperCase()}`,
      explanation: `Transaction ${txHash.slice(0, 12)}… did not succeed on TRON Mainnet (${contractRet || status}).`,
      isOldApproval: false,
      emergencyActions: [
        "Verify the transaction hash on Tronscan and inspect your account permissions.",
      ],
      permissionAudit,
      incident,
    };
  }

  if (isPermissionUpdateTx || permissionAudit?.isHijacked) {
    const attackers =
      updatedForeignKeys.length > 0
        ? updatedForeignKeys
        : permissionAudit?.foreignSigners ?? [];
    return {
      txHash,
      contractType,
      affectedWallet,
      outerSender,
      rootCause: "TRON_MULTISIG_PERMISSION_HIJACK",
      headline: isPermissionUpdateTx
        ? "CRITICAL: TRON AccountPermissionUpdate Multisig Hijack"
        : "CRITICAL: TRON Drain on Multisig-Hijacked Wallet (NOT Normal Transfer)",
      explanation: isPermissionUpdateTx
        ? `This transaction modified TRON account permissions for ${affectedWallet ?? "the wallet"}, granting signing control to foreign address(es): ${attackers.join(", ") || "unknown key"}. The attacker now controls owner/active permissions and can block or drain any future deposits.`
        : `Funds were drained on TRON AND live permission inspection confirms ${affectedWallet ?? "this wallet"} is MULTISIG-HIJACKED (${permissionAudit?.summary ?? ""}).`,
      isOldApproval: false,
      emergencyActions: [
        "STOP IMMEDIATELY: Do NOT send TRX for gas or more USDT to this TRON address — the attacker's multisig key will block your withdrawals or auto-sweep every deposit.",
        "This wallet is permanently burned/compromised unless you still hold sole owner weight >= threshold. Create a brand-new wallet on a clean device with a new seed phrase.",
        "Export this SolShield Forensic Dossier (.md) and report the destination sweeper/exchange hub address to the receiving CEX compliance team.",
      ],
      permissionAudit,
      incident,
    };
  }

  if (isTransferFromCall || transfers.some((t) => t.authorityType === "transfer-from")) {
    return {
      txHash,
      contractType,
      affectedWallet,
      outerSender,
      rootCause: "TRON_TRC20_APPROVAL_DRAIN",
      headline: "TRC-20 Allowance / transferFrom Drain (Prior Approval Abused)",
      explanation: `Spender ${outerSender ?? "unknown"} invoked TRC-20 transferFrom() to pull tokens from ${affectedWallet ?? "victim"} using a previously granted TRC-20 spending allowance.`,
      isOldApproval: true,
      emergencyActions: [
        `Immediately revoke the TRC-20 approval for spender ${outerSender ?? "unknown"} on Tronscan Approval Management (or Revoke) before holding more USDT/TRC-20 in this wallet.`,
        "Because this used a TRC-20 allowance rather than an owner permission takeover, revoking the malicious spender stops further pulls on that token (still check account permissions to be 100% sure).",
      ],
      permissionAudit,
      incident,
    };
  }

  const isSimpleOwner =
    transfers.length > 0 && transfers.every((t) => t.authorityType === "owner");

  return {
    txHash,
    contractType,
    affectedWallet,
    outerSender,
    rootCause: isSimpleOwner ? "DIRECT_OWNER_TRANSFER" : "CONTRACT_INTERACTION",
    headline: isSimpleOwner
      ? "Direct TRON Owner-Signed Transfer"
      : `TRON Smart Contract Execution (${contractType})`,
    explanation: isSimpleOwner
      ? `Funds moved via a direct owner-signed TRON transaction (${contractType}) from ${affectedWallet ?? "sender"} (${permissionAudit?.checked ? "account owner permission is intact" : "permission check pending"}).`
      : `Completed TRON ${contractType} call with ${transfers.length} observed transfer(s) and ${approvals.length} approval event(s).`,
    isOldApproval: false,
    emergencyActions: isSimpleOwner
      ? [
          "If you did NOT authorize this transfer yourself, your TRON private key or seed phrase is compromised — move any remaining funds immediately to a brand-new wallet.",
          "Inspect active TRC-20 approvals and check for address-poisoning lookalike recipients before sending again.",
        ]
      : [
          "Review any unlimited TRC-20 approvals created by this transaction and revoke untrusted spenders immediately.",
        ],
    permissionAudit,
    incident,
  };
}
