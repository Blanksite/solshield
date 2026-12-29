/**
 * Multi-Chain EIP-7702 Delegation & Type-4 Transaction Inspector
 *
 * Inspects `0xef0100<20-byte-delegate>` SetCode delegations across 10 EVM networks
 * (Ethereum, BSC, Base, Arbitrum, Optimism, Polygon, Robinhood Chain, HyperEVM,
 * Elysium, Monad), classifies known official smart-account delegators vs unknown
 * contracts, decodes Type-4 `authorizationList` + Uniswap Calibur `execute(...)`
 * calls (distinguishing root EOA key signatures from session keys), and generates
 * non-custodial undelegation instructions.
 */

import { isValidEvmAddress, normalizeEvmAddress } from "./evm-security";

export const EIP7702_PREFIX = "0xef0100";
export const EIP7702_ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const CALIBUR_EXECUTE_SELECTOR = "0xc3c16ee4";

export interface KnownEip7702Delegate {
  address: string;
  name: string;
  provider: string;
  tier: "official" | "known-wallet" | "suspicious";
  description: string;
}

export const KNOWN_EIP7702_DELEGATES: Record<string, KnownEip7702Delegate> = {
  "0x000000009b1d0af20d8c6d0a44e162d11f9b8f00": {
    address: "0x000000009b1d0af20d8c6d0a44e162d11f9b8f00",
    name: "Uniswap Calibur v1.0.0",
    provider: "Uniswap Labs",
    tier: "official",
    description:
      "Audited non-upgradeable EIP-7702 smart account singleton supporting batched execute() calls signed by root EOA key or registered keys.",
  },
  "0xe6cae83bde06e4c305530e199d7217f42808555b": {
    address: "0xe6cae83bde06e4c305530e199d7217f42808555b",
    name: "Simple7702Account (ERC-4337 v0.8)",
    provider: "eth-infinitism / FOMO",
    tier: "official",
    description:
      "Reference ERC-4337 v0.8 EIP-7702 delegator used by FOMO and AA-enabled wallets.",
  },
  "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b": {
    address: "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b",
    name: "MetaMask EIP-7702 Delegator",
    provider: "MetaMask",
    tier: "official",
    description: "Official MetaMask smart account EIP-7702 delegator contract.",
  },
  "0x5a7fc11397e9a8ad41bf10bf13f22b0a63f96f6d": {
    address: "0x5a7fc11397e9a8ad41bf10bf13f22b0a63f96f6d",
    name: "Ambire EIP-7702 Account",
    provider: "Ambire",
    tier: "known-wallet",
    description: "Ambire smart wallet EIP-7702 delegation implementation.",
  },
  "0x80296ff8d1ed46f8e3c7992664d13b833504c2bb": {
    address: "0x80296ff8d1ed46f8e3c7992664d13b833504c2bb",
    name: "OKX Smart Account 7702",
    provider: "OKX Web3",
    tier: "known-wallet",
    description: "OKX Wallet EIP-7702 smart account implementation.",
  },
  "0x000000004f43c49e93c970e84001853a70923b03": {
    address: "0x000000004f43c49e93c970e84001853a70923b03",
    name: "Coinbase Smart Wallet 7702",
    provider: "Coinbase",
    tier: "official",
    description: "Coinbase Smart Wallet EIP-7702 delegation target.",
  },
};

export interface Eip7702ChainDescriptor {
  key: string;
  chainId: number;
  name: string;
  shortName: string;
  rpcUrls: string[];
  explorerUrl: string;
}

export const EIP7702_SCAN_CHAINS: Eip7702ChainDescriptor[] = [
  {
    key: "ethereum",
    chainId: 1,
    name: "Ethereum Mainnet",
    shortName: "Ethereum",
    rpcUrls: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://gateway.tenderly.co/public/mainnet"],
    explorerUrl: "https://etherscan.io",
  },
  {
    key: "bsc",
    chainId: 56,
    name: "BNB Smart Chain",
    shortName: "BNB Chain",
    rpcUrls: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed1.binance.org"],
    explorerUrl: "https://bscscan.com",
  },
  {
    key: "base",
    chainId: 8453,
    name: "Base",
    shortName: "Base",
    rpcUrls: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"],
    explorerUrl: "https://basescan.org",
  },
  {
    key: "arbitrum",
    chainId: 42161,
    name: "Arbitrum One",
    shortName: "Arbitrum",
    rpcUrls: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"],
    explorerUrl: "https://arbiscan.io",
  },
  {
    key: "optimism",
    chainId: 10,
    name: "Optimism",
    shortName: "Optimism",
    rpcUrls: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"],
    explorerUrl: "https://optimistic.etherscan.io",
  },
  {
    key: "polygon",
    chainId: 137,
    name: "Polygon PoS",
    shortName: "Polygon",
    rpcUrls: ["https://polygon-bor-rpc.publicnode.com", "https://polygon-rpc.com"],
    explorerUrl: "https://polygonscan.com",
  },
  {
    key: "robinhood",
    chainId: 4663,
    name: "Robinhood Chain L2",
    shortName: "Robinhood L2",
    rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"],
    explorerUrl: "https://robinhoodchain.blockscout.com",
  },
  {
    key: "hyperevm",
    chainId: 999,
    name: "HyperEVM",
    shortName: "HyperEVM",
    rpcUrls: ["https://rpc.hyperliquid.xyz/evm"],
    explorerUrl: "https://hyperevmscan.io",
  },
  {
    key: "elysium",
    chainId: 99901,
    name: "Elysium (Kinetiq)",
    shortName: "Elysium",
    rpcUrls: ["https://rpc.elysium.kinetiq.xyz"],
    explorerUrl: "https://elysium.kinetiq.xyz/explorer",
  },
  {
    key: "monad",
    chainId: 143,
    name: "Monad",
    shortName: "Monad",
    rpcUrls: ["https://rpc.monad.xyz"],
    explorerUrl: "https://monadvision.com",
  },
];

export type Eip7702RiskLevel = "NONE" | "INFO" | "CAUTION" | "CRITICAL";

export interface ParsedEip7702Code {
  isDelegated: boolean;
  isContractAccount: boolean;
  rawCode: string;
  delegateAddress: string | null;
  knownDelegate: KnownEip7702Delegate | null;
  riskLevel: Eip7702RiskLevel;
  summary: string;
}

export interface Eip7702ChainStatus {
  chainKey: string;
  chainId: number;
  chainName: string;
  explorerUrl: string;
  reachable: boolean;
  nonce: number | null;
  parsed: ParsedEip7702Code;
}

export interface Eip7702MultiChainReport {
  walletAddress: string;
  chainsChecked: number;
  chainsReachable: number;
  delegatedCount: number;
  unknownDelegateCount: number;
  highestRisk: Eip7702RiskLevel;
  statuses: Eip7702ChainStatus[];
  revokeGuidance: string[];
  latencyMs: number;
}

export interface Eip7702AuthEntry {
  chainId: number | null;
  address: string;
  nonce: number | null;
  knownDelegate: KnownEip7702Delegate | null;
}

export interface ParsedCaliburCall {
  isCaliburExecute: boolean;
  nonce: string | null;
  keyHash: string | null;
  isRootKey: boolean;
  executor: string | null;
  deadline: number | null;
  callCount: number | null;
}

export interface ParsedEip7702Transaction {
  isType4: boolean;
  authorizations: Eip7702AuthEntry[];
  calibur: ParsedCaliburCall | null;
  rootCauseCode:
    | "EIP7702_ROOT_KEY_EXECUTION"
    | "EIP7702_SESSION_KEY_EXECUTION"
    | "EIP7702_UNKNOWN_DELEGATE"
    | "EIP7702_SET_CODE_ONLY"
    | "NOT_EIP7702";
  summary: string;
  notOldApprovalProof: string | null;
}

export function lookupKnownEip7702Delegate(address: string | null | undefined): KnownEip7702Delegate | null {
  if (!address || !isValidEvmAddress(address)) return null;
  return KNOWN_EIP7702_DELEGATES[address.toLowerCase()] ?? null;
}

/**
 * Deterministically parses `eth_getCode` output for EIP-7702 delegation designators (`0xef0100` + 20 bytes).
 */
export function parseEip7702Code(rawCode: string | null | undefined): ParsedEip7702Code {
  const code = (rawCode ?? "0x").trim().toLowerCase();
  if (!code || code === "0x") {
    return {
      isDelegated: false,
      isContractAccount: false,
      rawCode: "0x",
      delegateAddress: null,
      knownDelegate: null,
      riskLevel: "NONE",
      summary: "Standard EOA — no EIP-7702 smart-account delegation active.",
    };
  }

  // Exact EIP-7702 designator: 0xef0100 (8 chars incl 0x) + 40 hex chars = 48 chars
  if (/^0xef0100[0-9a-f]{40}$/.test(code)) {
    const delegateAddress = "0x" + code.slice(8);
    if (delegateAddress === EIP7702_ZERO_ADDRESS) {
      return {
        isDelegated: false,
        isContractAccount: false,
        rawCode: code,
        delegateAddress: null,
        knownDelegate: null,
        riskLevel: "NONE",
        summary: "EIP-7702 delegation cleared (zero address).",
      };
    }

    const known = lookupKnownEip7702Delegate(delegateAddress);
    if (known) {
      const riskLevel: Eip7702RiskLevel =
        known.tier === "suspicious" ? "CRITICAL" : "INFO";
      return {
        isDelegated: true,
        isContractAccount: false,
        rawCode: code,
        delegateAddress,
        knownDelegate: known,
        riskLevel,
        summary: `EIP-7702 delegated to ${known.name} (${known.provider}, ${delegateAddress.slice(0, 10)}...).`,
      };
    }

    return {
      isDelegated: true,
      isContractAccount: false,
      rawCode: code,
      delegateAddress,
      knownDelegate: null,
      riskLevel: "CRITICAL",
      summary: `CRITICAL: EOA delegated via EIP-7702 to unverified/unknown contract ${delegateAddress}. High risk of malicious auto-sweeper!`,
    };
  }

  return {
    isDelegated: false,
    isContractAccount: true,
    rawCode: code.slice(0, 66),
    delegateAddress: null,
    knownDelegate: null,
    riskLevel: "NONE",
    summary: `Contract account (${Math.floor((code.length - 2) / 2)} bytes bytecode, not an EIP-7702 designator).`,
  };
}

function parseHexInt(val: unknown): number | null {
  if (typeof val === "number" && Number.isSafeInteger(val)) return val;
  if (typeof val === "string" && /^0x[0-9a-f]+$/i.test(val)) {
    const big = BigInt(val);
    return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : null;
  }
  return null;
}

/**
 * Decodes Uniswap Calibur `execute(SignedBatchedCall, bytes wrappedSignature)` (selector `0xc3c16ee4`).
 * ABI layout:
 *   word[0]: offset to SignedBatchedCall tuple
 *   word[1]: offset to wrappedSignature bytes
 *   SignedBatchedCall:
 *     [0] offset to BatchedCall (calls[], revertOnFailure)
 *     [1] uint256 nonce
 *     [2] bytes32 keyHash (0x00..00 = root EOA private key)
 *     [3] address executor
 *     [4] uint256 deadline
 */
export function parseCaliburExecuteInput(input: string | null | undefined): ParsedCaliburCall | null {
  if (typeof input !== "string") return null;
  const clean = input.trim().toLowerCase();
  if (!clean.startsWith(CALIBUR_EXECUTE_SELECTOR) || clean.length < 10 + 64 * 7) {
    return null;
  }
  const body = clean.slice(10);
  const word = (idx: number): string | null => {
    const start = idx * 64;
    if (start < 0 || start + 64 > body.length) return null;
    return body.slice(start, start + 64);
  };

  const sbcOffsetHex = word(0);
  if (!sbcOffsetHex) return null;
  const sbcOffsetBytes = Number(BigInt("0x" + sbcOffsetHex));
  if (!Number.isSafeInteger(sbcOffsetBytes) || sbcOffsetBytes % 32 !== 0) return null;
  const sbcStart = sbcOffsetBytes / 32;

  const bcOffsetHex = word(sbcStart);
  const nonceHex = word(sbcStart + 1);
  const keyHashHex = word(sbcStart + 2);
  const executorHex = word(sbcStart + 3);
  const deadlineHex = word(sbcStart + 4);
  if (!bcOffsetHex || !nonceHex || !keyHashHex || !executorHex || !deadlineHex) return null;

  const keyHash = "0x" + keyHashHex;
  const isRootKey = keyHash === "0x" + "0".repeat(64);
  const executor = "0x" + executorHex.slice(24);
  const deadlineBig = BigInt("0x" + deadlineHex);
  const deadline =
    deadlineBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(deadlineBig) : null;

  // Try to read BatchedCall calls.length
  let callCount: number | null = null;
  try {
    const bcRelBytes = Number(BigInt("0x" + bcOffsetHex));
    if (Number.isSafeInteger(bcRelBytes) && bcRelBytes % 32 === 0) {
      const bcStart = sbcStart + bcRelBytes / 32;
      const callsArrOffsetHex = word(bcStart);
      if (callsArrOffsetHex) {
        const callsRelBytes = Number(BigInt("0x" + callsArrOffsetHex));
        if (Number.isSafeInteger(callsRelBytes) && callsRelBytes % 32 === 0) {
          const callsLenHex = word(bcStart + callsRelBytes / 32);
          if (callsLenHex) {
            const lenBig = BigInt("0x" + callsLenHex);
            if (lenBig <= 256n) callCount = Number(lenBig);
          }
        }
      }
    }
  } catch {
    callCount = null;
  }

  return {
    isCaliburExecute: true,
    nonce: "0x" + nonceHex,
    keyHash,
    isRootKey,
    executor,
    deadline,
    callCount,
  };
}

/**
 * Analyzes an EVM transaction object for EIP-7702 SetCode (`type: 0x4`) + Calibur batch execution.
 */
export function parseEip7702Transaction(tx: {
  type?: string | number | null;
  input?: string | null;
  authorizationList?: unknown;
}): ParsedEip7702Transaction {
  const txType =
    typeof tx.type === "number"
      ? tx.type
      : typeof tx.type === "string" && /^0x[0-9a-f]+$/i.test(tx.type)
        ? Number(BigInt(tx.type))
        : null;

  const rawAuths = Array.isArray(tx.authorizationList) ? tx.authorizationList : [];
  const authorizations: Eip7702AuthEntry[] = [];
  for (const item of rawAuths) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const addr = typeof rec.address === "string" && isValidEvmAddress(rec.address)
      ? rec.address.toLowerCase()
      : null;
    if (!addr) continue;
    authorizations.push({
      chainId: parseHexInt(rec.chainId),
      address: addr,
      nonce: parseHexInt(rec.nonce),
      knownDelegate: lookupKnownEip7702Delegate(addr),
    });
  }

  const calibur = parseCaliburExecuteInput(tx.input);
  const isType4 = txType === 4 || authorizations.length > 0;

  if (!isType4 && !calibur) {
    return {
      isType4: false,
      authorizations: [],
      calibur: null,
      rootCauseCode: "NOT_EIP7702",
      summary: "Standard non-EIP-7702 transaction.",
      notOldApprovalProof: null,
    };
  }

  const hasUnknownDelegate = authorizations.some(
    (a) => a.address !== EIP7702_ZERO_ADDRESS && !a.knownDelegate
  );
  const primaryDelegate = authorizations[0];
  const delegateDesc = primaryDelegate
    ? primaryDelegate.knownDelegate
      ? `${primaryDelegate.knownDelegate.name} (${primaryDelegate.address.slice(0, 10)}...)`
      : `unknown contract ${primaryDelegate.address}`
    : "pre-delegated EIP-7702 smart account";

  if (hasUnknownDelegate) {
    return {
      isType4: true,
      authorizations,
      calibur,
      rootCauseCode: "EIP7702_UNKNOWN_DELEGATE",
      summary: `CRITICAL EIP-7702 (Type 4) SetCode transaction delegating the EOA to unverified contract ${primaryDelegate?.address}. Requires a fresh EIP-7702 signature from the wallet's private key.`,
      notOldApprovalProof:
        "NOT an old ERC-20 dApp approval: EIP-7702 authorizationList requires a fresh ECDSA signature from the EOA private key itself.",
    };
  }

  if (calibur) {
    if (calibur.isRootKey) {
      return {
        isType4,
        authorizations,
        calibur,
        rootCauseCode: "EIP7702_ROOT_KEY_EXECUTION",
        summary: `EIP-7702 ${delegateDesc} batched execute() (${calibur.callCount ?? "multi"} calls) signed by the wallet's ROOT EOA private key (keyHash = 0x00..00).`,
        notOldApprovalProof:
          "100% NOT an old ERC-20 dApp approval: both the EIP-7702 SetCode authorization and Calibur SignedBatchedCall (keyHash = 0x00..00) required fresh cryptographic signatures from the wallet's root private key.",
      };
    }

    return {
      isType4,
      authorizations,
      calibur,
      rootCauseCode: "EIP7702_SESSION_KEY_EXECUTION",
      summary: `EIP-7702 ${delegateDesc} batched execute() signed by a registered delegated/session key (${calibur.keyHash?.slice(0, 14)}...).`,
      notOldApprovalProof:
        "NOT a standard ERC-20 approval: executed via an authorized EIP-7702 Calibur secondary/session key.",
    };
  }

  return {
    isType4: true,
    authorizations,
    calibur: null,
    rootCauseCode: "EIP7702_SET_CODE_ONLY",
    summary: `EIP-7702 (Type 4) SetCode transaction pointing EOA to ${delegateDesc}.`,
    notOldApprovalProof:
      "EIP-7702 SetCode authorization requires a direct ECDSA signature from the EOA private key.",
  };
}

async function rpcPost<T>(
  urls: string[],
  method: string,
  params: unknown[],
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<T | null> {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: T; error?: unknown };
      if (json.error || json.result === undefined) continue;
      return json.result;
    } catch {
      // try next RPC fallback
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export function buildEip7702RevokeGuidance(
  statuses: Eip7702ChainStatus[]
): string[] {
  const delegated = statuses.filter((s) => s.parsed.isDelegated);
  if (delegated.length === 0) {
    return [
      "No active EIP-7702 smart-account delegations were detected on scanned chains.",
    ];
  }
  const hasUnknown = delegated.some((s) => !s.parsed.knownDelegate);
  const chainNames = delegated.map((s) => s.chainName).join(", ");
  const lines = [
    `Active EIP-7702 delegation found on: ${chainNames}.`,
    "To undelegate an EOA on any chain, sign a Type-4 EIP-7702 authorization setting delegate address to 0x0000000000000000000000000000000000000000 (supported in Ambire, Rabby, MetaMask Smart Account settings, or `cast send --auth 0x0000000000000000000000000000000000000000`).",
  ];
  if (hasUnknown) {
    lines.unshift(
      "CRITICAL: An unknown/unverified EIP-7702 contract is attached! If you did not deliberately authorize it, assume your private key is compromised — DO NOT send gas or funds to this wallet, and migrate immediately to a brand-new seed phrase."
    );
  } else {
    lines.push(
      "Important: If an unauthorized drain used your root private key via a legitimate delegator (e.g. Uniswap Calibur or Simple7702Account), undelegating alone will NOT save the wallet because the attacker can re-sign a new Type-4 tx. First confirm whether the tx was an auto-sweep from a unified-balance app you use; otherwise abandon the seed completely."
    );
  }
  return lines;
}

/**
 * Scans an EVM wallet across all supported EIP-7702 chains in parallel.
 */
export async function inspectEip7702AcrossChains(
  rawAddress: string,
  options?: {
    chainKeys?: string[];
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<Eip7702MultiChainReport> {
  const startedAt = Date.now();
  const trimmed = rawAddress.trim();
  if (!isValidEvmAddress(trimmed)) {
    throw new Error("Invalid EVM wallet address (expected 0x + 40 hex chars).");
  }
  const walletAddress = normalizeEvmAddress(trimmed);
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4500;

  const targetChains = options?.chainKeys?.length
    ? EIP7702_SCAN_CHAINS.filter((c) =>
        options.chainKeys!.map((k) => k.toLowerCase()).includes(c.key)
      )
    : EIP7702_SCAN_CHAINS;

  const statuses = await Promise.all(
    targetChains.map(async (chain): Promise<Eip7702ChainStatus> => {
      const [code, nonceHex] = await Promise.all([
        rpcPost<string>(chain.rpcUrls, "eth_getCode", [walletAddress, "latest"], timeoutMs, fetchImpl),
        rpcPost<string>(
          chain.rpcUrls,
          "eth_getTransactionCount",
          [walletAddress, "latest"],
          timeoutMs,
          fetchImpl
        ),
      ]);
      if (code === null) {
        return {
          chainKey: chain.key,
          chainId: chain.chainId,
          chainName: chain.shortName,
          explorerUrl: chain.explorerUrl,
          reachable: false,
          nonce: null,
          parsed: parseEip7702Code("0x"),
        };
      }
      return {
        chainKey: chain.key,
        chainId: chain.chainId,
        chainName: chain.shortName,
        explorerUrl: chain.explorerUrl,
        reachable: true,
        nonce: parseHexInt(nonceHex),
        parsed: parseEip7702Code(code),
      };
    })
  );

  const delegated = statuses.filter((s) => s.parsed.isDelegated);
  const unknownDelegateCount = delegated.filter((s) => !s.parsed.knownDelegate).length;
  const highestRisk: Eip7702RiskLevel =
    unknownDelegateCount > 0
      ? "CRITICAL"
      : delegated.some((s) => s.parsed.riskLevel === "CAUTION")
        ? "CAUTION"
        : delegated.length > 0
          ? "INFO"
          : "NONE";

  return {
    walletAddress,
    chainsChecked: statuses.length,
    chainsReachable: statuses.filter((s) => s.reachable).length,
    delegatedCount: delegated.length,
    unknownDelegateCount,
    highestRisk,
    statuses,
    revokeGuidance: buildEip7702RevokeGuidance(statuses),
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}
