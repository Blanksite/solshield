import { languageNames, type SiteLanguage } from "./site-language";
/**
 * Multi-Chain EVM Approval & Permit2 Detox Engine
 *
 * Read-only zero-retention scanner for ERC-20 `approve()` allowances and
 * Uniswap Permit2 (`0x000000000022D473030F116dDEE9F6B43aC78BA3`) permissions
 * across Robinhood Chain L2, Ethereum, Base, Arbitrum, Optimism, Polygon, and BSC.
 * Builds non-custodial `approve(spender, 0)` & Permit2 `lockdown()` revocation calldata.
 */

import {
  parseEip7702Code,
  type ParsedEip7702Code,
} from "./eip7702-inspector";
import {
  decodeAbiAddressSlot,
  decodeAbiString,
  decodeAbiUint256,
  encodeErc20ApproveZero,
  encodePermit2Lockdown,
  EVM_CHAINS,
  EvmChainKey,
  evmRpcCall,
  isValidEvmAddress,
  normalizeEvmAddress,
  padAddress32,
  PERMIT2_SINGLETON,
  resolveEvmChainConfig,
} from "./evm-security";
import { fetchApprovalIndex, type ApprovalIndexStatus } from "./approval-index";
import {
  COMPROMISED_PROBE_TOKENS,
  compromisedSpendersOn,
  findCompromisedSpender,
  hasFlawOnly,
} from "./compromised-spenders";
import { DEFAULT_VENICE_MODEL, VENICE_API_BASE_URL } from "./venice-ai";
import { describeVeniceReply, VENICE_ANSWER_ONLY, warnVeniceFallback } from "./venice-params";
import { extractJsonObject } from "./venice-router";

const ERC20_APPROVAL_TOPIC =
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const PERMIT2_PERMIT_TOPIC =
  "0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec";
const PERMIT2_APPROVAL_TOPIC =
  "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b";

export const ERC20_UNLIMITED_THRESHOLD = BigInt(1) << BigInt(250);
export const PERMIT2_UNLIMITED_THRESHOLD = BigInt(1) << BigInt(155);

export type EvmDetoxSeverity = "SAFE" | "CAUTION" | "CRITICAL";
export type EvmDetoxApprovalKind = "erc20" | "permit2";

export interface EvmApprovalIndexCoverage {
  status: ApprovalIndexStatus;
  /** Indexed approvals that could not be confirmed on-chain in this scan. */
  unchecked: number;
}

/** Set when the approved contract is publicly reported as exploited. */
export interface EvmExploitedSpender {
  label: string;
  reportedOn: string;
  /** Empty when the contract only shares a flaw that was exploited elsewhere. */
  exploitedOn: string[];
  /** False when theft was reported on other networks but not on this one. */
  onThisNetwork: boolean;
  reportUrl: string;
}

export interface EvmParsedAllowanceInput {
  kind: EvmDetoxApprovalKind;
  tokenAddress: string;
  spenderAddress: string;
  allowanceRaw: string;
  decimals?: number;
  balanceRaw?: string;
  symbol?: string | null;
  name?: string | null;
  spenderLabel?: string | null;
  spenderTrusted?: boolean;
  spenderIsContract?: boolean | null;
  permit2Expiration?: number | null;
  permit2Nonce?: number | null;
}

export interface EvmDetoxAllowanceAudit {
  id: string;
  kind: EvmDetoxApprovalKind;
  tokenAddress: string;
  tokenSymbol: string | null;
  tokenName: string | null;
  decimals: number;
  balanceRaw: string;
  balanceUi: number;
  spenderAddress: string;
  spenderLabel: string | null;
  spenderTrusted: boolean;
  spenderIsContract: boolean | null;
  allowanceRaw: string;
  allowanceUi: number | null;
  isUnlimited: boolean;
  permit2Expiration: number | null;
  permit2Nonce: number | null;
  severity: EvmDetoxSeverity;
  flags: string[];
  summary: string;
  exploited: EvmExploitedSpender | null;
}

export interface EvmDetoxReport {
  summaryLanguage?: SiteLanguage;
  chainFamily: "evm";
  walletAddress: string;
  chainKey: EvmChainKey;
  chainId: number;
  chainIdHex: string;
  networkName: string;
  explorerUrl: string;
  nativeSymbol: string;
  nativeBalance: number;
  blockNumber: number;
  tokensScannedCount: number;
  spendersCheckedCount: number;
  activeApprovalCount: number;
  unlimitedApprovalCount: number;
  permit2ApprovalCount: number;
  eoaSpenderCount: number;
  exploitedSpenderCount: number;
  approvalIndex: EvmApprovalIndexCoverage | null;
  scanComplete: boolean;
  healthScore: number | null;
  riskScore: number | null;
  classification: EvmDetoxSeverity;
  verdictLabel: string;
  eip7702Delegation?: ParsedEip7702Code;
  findings: EvmDetoxAllowanceAudit[];
  scannedTokens: Array<{
    tokenAddress: string;
    symbol: string | null;
    name: string | null;
    decimals: number;
    balanceUi: number;
  }>;
  veniceSummary: string;
  veniceActionPlan: string[];
  inferenceMode: "venice-live-api" | "deterministic-fallback";
  modelUsed: string;
  privacyAttestation: string;
  walletConnectionRequired: false;
  latencyMs: number;
}

export interface EvmRevokeTargetSpec {
  kind: EvmDetoxApprovalKind;
  tokenAddress: string;
  spenderAddress: string;
}

export interface EvmRevokeTxSpec {
  id: string;
  kind: EvmDetoxApprovalKind;
  label: string;
  to: string;
  data: string;
  value: "0x0";
  chainId: number;
  chainIdHex: string;
  networkName: string;
  tokenAddress: string;
  spenderAddress: string;
}

export interface EvmRevokeArtifact {
  chainFamily: "evm";
  owner: string;
  chainKey: EvmChainKey;
  chainId: number;
  chainIdHex: string;
  networkName: string;
  txCount: number;
  transactions: EvmRevokeTxSpec[];
}

export interface AuditEvmDetoxOptions {
  language?: SiteLanguage;
  chain?: string | number | null;
  rpcUrl?: string;
  veniceApiKey?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Skip the Venice summary and return the rule-based one. */
  localSummary?: boolean;
  additionalTokens?: string[];
  additionalSpenders?: string[];
  loadEvmSnapshot?: (
    owner: string,
    chainKey: EvmChainKey
  ) => Promise<{
    blockNumber: number;
    nativeBalanceWei: bigint;
    allowances: EvmParsedAllowanceInput[];
    scannedTokens?: EvmDetoxReport["scannedTokens"];
    accountCode?: string;
    discoveryReady: boolean;
    approvalIndex?: EvmApprovalIndexCoverage | null;
  }>;
}

function formatBigIntDecimalUi(raw: string, decimals: number): number {
  try {
    const val = BigInt(raw);
    if (val === 0n) return 0;
    const clampedDec = Math.max(0, Math.min(36, Math.trunc(decimals || 18)));
    const divisor = 10n ** BigInt(clampedDec);
    const whole = val / divisor;
    if (whole > 1_000_000_000_000n) return Number.POSITIVE_INFINITY;
    const rem = val % divisor;
    const frac = Number(rem) / Number(divisor);
    return Number((Number(whole) + frac).toFixed(6));
  } catch {
    return 0;
  }
}

export function evaluateEvmAllowanceRisk(
  input: EvmParsedAllowanceInput,
  chainKey?: EvmChainKey
): EvmDetoxAllowanceAudit {
  const tokenAddress = normalizeEvmAddress(input.tokenAddress);
  const spenderAddress = normalizeEvmAddress(input.spenderAddress);
  const decimals = Math.max(0, Math.min(36, input.decimals ?? 18));
  const rawAllowance = BigInt(input.allowanceRaw || "0");
  const balanceRaw = input.balanceRaw || "0";
  const balanceUi = formatBigIntDecimalUi(balanceRaw, decimals);

  const isUnlimited =
    input.kind === "permit2"
      ? rawAllowance >= PERMIT2_UNLIMITED_THRESHOLD
      : rawAllowance >= ERC20_UNLIMITED_THRESHOLD;

  const allowanceUi = isUnlimited
    ? null
    : formatBigIntDecimalUi(rawAllowance.toString(), decimals);

  const flags: string[] = [];
  let severity: EvmDetoxSeverity = "SAFE";

  if (input.spenderIsContract === false) {
    severity = "CRITICAL";
    flags.push("EOA_SPENDER_APPROVAL");
  }

  if (input.kind === "permit2") {
    flags.push("PERMIT2_ACTIVE_ALLOWANCE");
    if (isUnlimited) {
      severity = "CRITICAL";
      flags.push("UNLIMITED_PERMIT2_ALLOWANCE");
    } else if (!input.spenderTrusted && severity !== "CRITICAL") {
      severity = "CAUTION";
    }
  } else if (isUnlimited) {
    severity = !input.spenderTrusted || input.spenderIsContract === false
      ? "CRITICAL"
      : "CAUTION";
    flags.push("UNLIMITED_ERC20_ALLOWANCE");
  } else if (rawAllowance > 0n) {
    flags.push("ACTIVE_ERC20_ALLOWANCE");
    if (!input.spenderTrusted && severity !== "CRITICAL") {
      severity = "CAUTION";
    }
  }

  const incident = chainKey ? findCompromisedSpender(spenderAddress, chainKey) : null;
  const exploited: EvmExploitedSpender | null = incident && chainKey
    ? {
        label: incident.label,
        reportedOn: incident.reportedOn,
        exploitedOn: incident.exploitedOn.map((key) => EVM_CHAINS[key].name),
        onThisNetwork: incident.exploitedOn.includes(chainKey),
        reportUrl: incident.reportUrl,
      }
    : null;
  if (exploited) {
    severity = "CRITICAL";
    flags.unshift("EXPLOITED_SPENDER");
  }
  const spenderLabel = exploited?.label ?? input.spenderLabel ?? null;

  const label = input.symbol ? `$${input.symbol}` : tokenAddress.slice(0, 10);
  const spenderDesc = spenderLabel
    ? `${spenderLabel} (${spenderAddress.slice(0, 8)}...)`
    : `${spenderAddress.slice(0, 8)}...${spenderAddress.slice(-4)}`;

  const scopeWord = isUnlimited
    ? "UNLIMITED"
    : `${allowanceUi !== null ? allowanceUi.toLocaleString("en-US") : "Bounded"}`;

  let summary = "";
  if (exploited) {
    summary = `CRITICAL: ${spenderDesc} ${hasFlawOnly(exploited)
      ? `has a flaw that was exploited on ${exploited.reportedOn}, according to its team,`
      : `was exploited ${exploited.onThisNetwork ? "" : `on ${exploited.exploitedOn.join(", ")} `}on ${exploited.reportedOn}`
    } and can still spend ${scopeWord} ${label} from this wallet. Revoke it now.`;
  } else if (input.spenderIsContract === false) {
    summary = `CRITICAL: ${label} grants ${scopeWord} ${input.kind.toUpperCase()} allowance to an externally owned wallet (EOA ${spenderDesc}) instead of a verified DEX contract.`;
  } else if (isUnlimited) {
    summary = `${
      severity === "CRITICAL" ? "CRITICAL" : "CAUTION"
    }: ${label} exposes UNLIMITED ${input.kind.toUpperCase()} spending power to ${spenderDesc}.`;
  } else {
    summary = `Active ${input.kind.toUpperCase()} allowance of ${scopeWord} on ${label} granted to ${spenderDesc}.`;
  }

  return {
    id: `${input.kind}:${tokenAddress}:${spenderAddress}`,
    kind: input.kind,
    tokenAddress,
    tokenSymbol: input.symbol ?? null,
    tokenName: input.name ?? null,
    decimals,
    balanceRaw,
    balanceUi: Number.isFinite(balanceUi) ? balanceUi : 0,
    spenderAddress,
    spenderLabel,
    spenderTrusted: Boolean(input.spenderTrusted) && !exploited,
    spenderIsContract: input.spenderIsContract ?? null,
    allowanceRaw: rawAllowance.toString(),
    allowanceUi,
    isUnlimited,
    permit2Expiration: input.permit2Expiration ?? null,
    permit2Nonce: input.permit2Nonce ?? null,
    severity,
    flags,
    summary,
    exploited,
  };
}

const EXPLOITED_VERDICT = "EXPLOITED CONTRACT STILL APPROVED";
const UNSAFE_VERDICT = "UNSAFE CONTRACT STILL APPROVED";

function computeEvmHealthScore(findings: EvmDetoxAllowanceAudit[]): {
  healthScore: number;
  riskScore: number;
  classification: EvmDetoxSeverity;
  verdictLabel: string;
} {
  if (findings.length === 0) {
    return {
      healthScore: 100,
      riskScore: 0,
      classification: "SAFE",
      verdictLabel: "HYGIENE CLEAN",
    };
  }

  let penalty = 0;
  for (const f of findings) {
    if (f.spenderIsContract === false) penalty += 38;
    else if (f.severity === "CRITICAL") penalty += 26;
    else if (f.severity === "CAUTION") penalty += 14;
    else penalty += 6;
  }

  // An exploited contract can be used against this wallet today, whatever else is approved.
  const hasExploited = findings.some((f) => f.exploited);
  const riskScore = Math.min(99, Math.max(hasExploited ? 90 : 8, penalty));
  const healthScore = Math.max(1, 100 - riskScore);

  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const classification: EvmDetoxSeverity =
    hasCritical || riskScore >= 65
      ? "CRITICAL"
      : riskScore >= 28
        ? "CAUTION"
        : "SAFE";

  const verdictLabel = hasExploited
    ? findings.some((f) => f.exploited && !hasFlawOnly(f.exploited)) ? EXPLOITED_VERDICT : UNSAFE_VERDICT
    : classification === "CRITICAL"
      ? "IMMEDIATE REVOKE RECOMMENDED"
      : classification === "CAUTION"
        ? "ALLOWANCE CLEANUP ADVISED"
        : "MINOR ALLOWANCES PRESENT";

  return { healthScore, riskScore, classification, verdictLabel };
}

async function synthesizeEvmDetoxWithVenice(
  params: {
    networkName: string;
    tokensScannedCount: number;
    findings: EvmDetoxAllowanceAudit[];
    unlimitedCount: number;
    permit2Count: number;
    eoaCount: number;
    healthScore: number;
  },
  options: {
    apiKey?: string;
    language?: SiteLanguage;
    model?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    localSummary?: boolean;
  }
): Promise<{
  summary: string;
  actionPlan: string[];
  inferenceMode: "venice-live-api" | "deterministic-fallback";
  modelUsed: string;
}> {
  const deterministic = (() => {
    if (params.findings.length === 0) {
      return {
        summary: `Zero active ERC-20 or Permit2 spending allowances detected across ${params.tokensScannedCount} inspected token(s) on ${params.networkName}.`,
        actionPlan: [
          "No urgent ERC-20 approve(0) or Permit2 lockdown calls needed.",
          "Re-scan after bridging or trading on newly deployed DEX routers.",
        ],
      };
    }
    const plan: string[] = [];
    if (params.eoaCount > 0) {
      plan.push(
        `Revoke ${params.eoaCount} EOA spender approval(s) immediately — unverified wallets can pull approved tokens without further confirmation.`
      );
    }
    if (params.permit2Count > 0) {
      plan.push(
        `Execute Permit2 lockdown() across ${params.permit2Count} exposed Permit2 allowance(s) in a single transaction.`
      );
    }
    if (params.unlimitedCount > 0) {
      plan.push(
        `Reset ${params.unlimitedCount} unlimited ERC-20 approval(s) to zero via approve(spender, 0).`
      );
    }
    if (plan.length === 0) {
      plan.push("Review remaining bounded allowances and reset stale DEX approvals.");
    }
    return {
      summary: `${params.networkName} detox audit found ${params.findings.length} active spending approval(s) (${params.unlimitedCount} unlimited, ${params.permit2Count} Permit2, Health ${params.healthScore}/100).`,
      actionPlan: plan,
    };
  })();

  if (params.findings.length === 0 || options.localSummary) {
    return {
      ...deterministic,
      inferenceMode: "deterministic-fallback",
      modelUsed: "solshield-evm-detox-deterministic-v1",
    };
  }

  const resolvedApiKey =
    options.apiKey?.trim() || process.env.VENICE_API_KEY?.trim() || "";
  if (!resolvedApiKey) {
    return {
      ...deterministic,
      inferenceMode: "deterministic-fallback",
      modelUsed: "solshield-evm-detox-deterministic-v1",
    };
  }

  const fetcher = options.fetchImpl ?? fetch;
  const model = options.model || DEFAULT_VENICE_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);

  try {
    const res = await fetcher(`${VENICE_API_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resolvedApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        max_tokens: 900,
        venice_parameters: VENICE_ANSWER_ONLY,
        messages: [
          {
            role: "system",
            content:
              'You are SolShield EVM Security Analyst. Return strictly valid JSON {"summary": string, "actionPlan": string[]} prioritizing approvals to exploited contracts first (exploitedContract is set), then dangerous EOA, Permit2, and unlimited ERC-20 approvals without mentioning personal wallet addresses. Write all prose in ' + languageNames[options.language ?? "en"] + '. Keep JSON keys and identifiers unchanged.',
          },
          {
            role: "user",
            content: JSON.stringify({
              networkName: params.networkName,
              healthScore: params.healthScore,
              findings: params.findings.slice(0, 8).map((f) => ({
                kind: f.kind,
                symbol: f.tokenSymbol,
                isUnlimited: f.isUnlimited,
                spenderTrusted: f.spenderTrusted,
                spenderIsContract: f.spenderIsContract,
                severity: f.severity,
                exploitedContract: f.exploited?.label ?? null,
              })),
            }),
          },
        ],
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    const parsed = typeof rawContent === "string" ? extractJsonObject<{ summary?: unknown; actionPlan?: unknown }>(rawContent) : null;
    if (!parsed) throw new Error(describeVeniceReply(data));
    const veniceSummary =
      typeof parsed?.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : deterministic.summary;
    const veniceActionPlan = Array.isArray(parsed?.actionPlan)
      ? parsed.actionPlan
          .map((s: unknown) => (typeof s === "string" ? s.trim() : ""))
          .filter(Boolean)
          .slice(0, 4)
      : deterministic.actionPlan;

    return {
      summary: veniceSummary,
      actionPlan:
        veniceActionPlan.length > 0 ? veniceActionPlan : deterministic.actionPlan,
      inferenceMode: "venice-live-api",
      modelUsed: data?.model || model,
    };
  } catch (error) {
    warnVeniceFallback("EVM detox", error);
    return {
      ...deterministic,
      inferenceMode: "deterministic-fallback",
      modelUsed: "solshield-evm-detox-deterministic-v1",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Upper bound on indexed approvals confirmed on-chain in one scan. */
const MAX_INDEXED_PAIRS = 120;
/** Parallel reads per batch, sized for public RPC endpoints. */
const CHUNK_SIZE = 20;

async function forEachChunk<T>(items: T[], size: number, run: (item: T, index: number) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map((item, offset) => run(item, i + offset)));
  }
}

interface RawRpcLog {
  address?: string;
  topics?: string[];
  data?: string;
}

export async function fetchLiveEvmSnapshot(
  owner: string,
  chainKey: EvmChainKey,
  options: {
    rpcUrl?: string;
    /** Exact endpoints already verified for the requested chain by a caller. */
    verifiedRpcUrls?: string[];
    additionalTokens?: string[];
    additionalSpenders?: string[];
    /** Also look up older approvals through GoPlus, which receives the wallet address. */
    useApprovalIndex?: boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<{
  blockNumber: number;
  nativeBalanceWei: bigint;
  allowances: EvmParsedAllowanceInput[];
  scannedTokens: EvmDetoxReport["scannedTokens"];
  accountCode: string | null;
  discoveryReady: boolean;
  approvalIndex?: EvmApprovalIndexCoverage | null;
}> {
  const chain = EVM_CHAINS[chainKey];
  const rpcUrls = options.verifiedRpcUrls ?? (options.rpcUrl?.trim() ? [options.rpcUrl.trim(), ...chain.rpcUrls] : chain.rpcUrls);
  const fetcher = options.fetchImpl ?? fetch;
  const rpcOpts = { timeoutMs: 4200, fetchImpl: fetcher };
  const ownerTopic = `0x${padAddress32(owner)}`;
  const indexRequest = options.useApprovalIndex
    ? fetchApprovalIndex(owner, chainKey, { fetchImpl: fetcher })
    : Promise.resolve(null);

  const [blockHex, balHex, accountCodeHex, gtPoolsJson] = await Promise.all([
    evmRpcCall<string>(rpcUrls, "eth_blockNumber", [], rpcOpts),
    evmRpcCall<string>(rpcUrls, "eth_getBalance", [owner, "latest"], rpcOpts),
    evmRpcCall<string>(rpcUrls, "eth_getCode", [owner, "latest"], rpcOpts),
    (async () => {
      try {
        const res = await fetcher(
          `https://api.geckoterminal.com/api/v2/networks/${chain.geckoNetwork}/trending_pools`,
          { signal: AbortSignal.timeout(3200), cache: "no-store" }
        );
        if (!res.ok) return null;
        return (await res.json()) as {
          data?: Array<{
            relationships?: {
              base_token?: { data?: { id?: string } };
              quote_token?: { data?: { id?: string } };
            };
          }>;
        };
      } catch {
        return null;
      }
    })(),
  ]);

  const blockNumber = blockHex ? parseInt(blockHex, 16) : 0;
  const nativeBalanceWei = balHex ? BigInt(balHex) : 0n;

  const tokenSet = new Set<string>();
  const spenderSet = new Set<string>();
  const spenderMeta = new Map<string, { label: string; trusted: boolean }>();
  const tokenMetaMap = new Map<
    string,
    { symbol: string | null; name: string | null; decimals: number }
  >();

  for (const tok of chain.canonicalTokens) {
    const norm = normalizeEvmAddress(tok.address);
    tokenSet.add(norm);
    tokenMetaMap.set(norm, { symbol: tok.symbol, name: tok.name, decimals: 18 });
  }
  for (const t of options.additionalTokens || []) {
    if (isValidEvmAddress(t)) tokenSet.add(normalizeEvmAddress(t));
  }
  for (const sp of chain.popularSpenders) {
    const norm = normalizeEvmAddress(sp.address);
    spenderSet.add(norm);
    spenderMeta.set(norm, { label: sp.label, trusted: sp.trusted });
  }
  for (const s of options.additionalSpenders || []) {
    if (isValidEvmAddress(s)) spenderSet.add(normalizeEvmAddress(s));
  }

  for (const pool of gtPoolsJson?.data || []) {
    const baseId = pool.relationships?.base_token?.data?.id || "";
    const quoteId = pool.relationships?.quote_token?.data?.id || "";
    for (const rawId of [baseId, quoteId]) {
      const addr = rawId.split("_")[1];
      if (addr && isValidEvmAddress(addr)) {
        tokenSet.add(normalizeEvmAddress(addr));
      }
    }
  }

  // Broad bounded log queries (with safe fallback window if RPC limits span)
  const broadFrom =
    blockNumber > 0
      ? `0x${Math.max(0, blockNumber - 8_000_000).toString(16)}`
      : "0x0";
  const tightFrom =
    blockNumber > 0
      ? `0x${Math.max(0, blockNumber - 25_000).toString(16)}`
      : "0x0";

  const candidateTokenArr = Array.from(tokenSet).slice(0, 18);
  // Public RPC providers often reject broad log ranges. Retry a bounded recent
  // range before declaring discovery unavailable for a scheduled review.
  const recentFrom = `0x${Math.max(0, blockNumber - 128).toString(16)}`;
  async function inspectLogs(filter: {address?: string | string[]; fromBlock: string; topics: unknown[]}) {
    const query = (fromBlock: string) => evmRpcCall<RawRpcLog[]>(rpcUrls, "eth_getLogs",
      [{ ...filter, fromBlock, toBlock: "latest" }], rpcOpts);
    const requested = await query(filter.fromBlock);
    if (Array.isArray(requested)) return { logs: requested, complete: true };
    const recent = filter.fromBlock === recentFrom ? null : await query(recentFrom);
    return { logs: Array.isArray(recent) ? recent : [], complete: false };
  }
  const [permit2Scan, tokenScan, globalScan] = await Promise.all([
    inspectLogs({ address: PERMIT2_SINGLETON, fromBlock: broadFrom,
      topics: [[PERMIT2_APPROVAL_TOPIC, PERMIT2_PERMIT_TOPIC], ownerTopic] }),
    candidateTokenArr.length > 0
      ? inspectLogs({ address: candidateTokenArr, fromBlock: broadFrom, topics: [ERC20_APPROVAL_TOPIC, ownerTopic] })
      : Promise.resolve({ logs: [], complete: true }),
    inspectLogs({ fromBlock: tightFrom, topics: [ERC20_APPROVAL_TOPIC, ownerTopic] }),
  ]);

  const probePairs = new Map<
    string,
    { kind: EvmDetoxApprovalKind; tokenAddress: string; spenderAddress: string }
  >();

  for (const log of permit2Scan.logs) {
    const tokAddr = decodeAbiAddressSlot(log.topics?.[2]);
    const spAddr = decodeAbiAddressSlot(log.topics?.[3]);
    if (tokAddr && spAddr) {
      tokenSet.add(tokAddr);
      spenderSet.add(spAddr);
      probePairs.set(`permit2:${tokAddr}:${spAddr}`, {
        kind: "permit2",
        tokenAddress: tokAddr,
        spenderAddress: spAddr,
      });
    }
  }

  for (const log of [...tokenScan.logs, ...globalScan.logs]) {
    // ERC-721 uses the same event signature but indexes the token ID in a
    // fourth topic. The approval scanner monitors fungible spending limits.
    if (log.topics?.length !== 3 || !/^0x[0-9a-f]{64}$/i.test(log.data ?? "")) continue;
    const tokAddr = log.address && isValidEvmAddress(log.address)
      ? normalizeEvmAddress(log.address)
      : null;
    const spAddr = decodeAbiAddressSlot(log.topics?.[2]);
    if (tokAddr && spAddr) {
      tokenSet.add(tokAddr);
      spenderSet.add(spAddr);
      probePairs.set(`erc20:${tokAddr}:${spAddr}`, {
        kind: "erc20",
        tokenAddress: tokAddr,
        spenderAddress: spAddr,
      });
    }
  }

  const unconfirmedLogPairs = new Set(probePairs.keys());
  // Also cross-check top candidate tokens x popular spenders (including Permit2!)
  const cappedTokens = Array.from(tokenSet).slice(0, 12);
  const cappedSpenders = Array.from(spenderSet).slice(0, 6);
  for (const tok of cappedTokens) {
    for (const sp of cappedSpenders) {
      probePairs.set(`erc20:${tok}:${sp}`, {
        kind: "erc20",
        tokenAddress: tok,
        spenderAddress: sp,
      });
      if (sp !== normalizeEvmAddress(PERMIT2_SINGLETON)) {
        probePairs.set(`permit2:${tok}:${sp}`, {
          kind: "permit2",
          tokenAddress: tok,
          spenderAddress: sp,
        });
      }
    }
  }

  // Discovery and cross-check pairs keep their own budget. Exploited contracts are
  // read first, followed by the approvals suggested by the index.
  const exploitedSpenders = compromisedSpendersOn(chainKey).map((item) => item.address);
  const approvalIndex = await indexRequest;
  const priorityPairs = new Map<string, { kind: "erc20"; tokenAddress: string; spenderAddress: string }>();
  const addPriority = (tokenAddress: string, spenderAddress: string) =>
    priorityPairs.set(`erc20:${tokenAddress}:${spenderAddress}`, {
      kind: "erc20",
      tokenAddress,
      spenderAddress,
    });
  for (const spender of exploitedSpenders) {
    for (const token of [...candidateTokenArr, ...(COMPROMISED_PROBE_TOKENS[chainKey] ?? [])]) {
      addPriority(token, spender);
    }
  }
  const indexRank = (item: { spenderAddress: string; unlimited: boolean; hasBalance: boolean }) =>
    (exploitedSpenders.includes(item.spenderAddress) ? 4 : 0) +
    (item.hasBalance ? 2 : 0) +
    (item.unlimited ? 1 : 0);
  const indexed = [...(approvalIndex?.approvals ?? [])].sort((a, b) => indexRank(b) - indexRank(a));
  for (const item of indexed.slice(0, MAX_INDEXED_PAIRS)) {
    addPriority(item.tokenAddress, item.spenderAddress);
    if (!tokenMetaMap.has(item.tokenAddress)) {
      tokenMetaMap.set(item.tokenAddress, {
        symbol: item.symbol,
        name: item.name,
        decimals: item.decimals ?? 18,
      });
    }
  }
  const unconfirmedIndexPairs = new Set(
    indexed.map((item) => `erc20:${item.tokenAddress}:${item.spenderAddress}`)
  );

  const requiredPairs = new Set(Array.from(probePairs.keys()).slice(0, 80));
  const pairList = [
    ...priorityPairs.values(),
    ...Array.from(probePairs)
      .slice(0, 80)
      .filter(([key]) => !priorityPairs.has(key))
      .map(([, pair]) => pair),
  ];
  let observedReads = 0;
  let missingProbeReads = false;

  // Batch eth_call live allowance verification in parallel chunks
  const activeRaw: Array<{
    kind: EvmDetoxApprovalKind;
    tokenAddress: string;
    spenderAddress: string;
    allowanceRaw: bigint;
    permit2Expiration: number | null;
    permit2Nonce: number | null;
  }> = [];

  for (let i = 0; i < pairList.length; i += CHUNK_SIZE) {
    const slice = pairList.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      slice.map(async (pair) => {
        if (pair.kind === "erc20") {
          const data = `0xdd62ed3e${padAddress32(owner)}${padAddress32(pair.spenderAddress)}`;
          const res = await evmRpcCall<string>(
            rpcUrls,
            "eth_call",
            [{ to: pair.tokenAddress, data }, "latest"],
            rpcOpts
          );
          const val = decodeAbiUint256(res);
          const key = `erc20:${pair.tokenAddress}:${pair.spenderAddress}`;
          if (typeof res === "string" && /^0x[0-9a-f]{64}$/i.test(res)) {
            observedReads++;
            unconfirmedLogPairs.delete(key);
            unconfirmedIndexPairs.delete(key);
          } else if (res === "0x") {
            // No contract code at the token address, so nothing can be spent.
            unconfirmedIndexPairs.delete(key);
          } else {
            if (requiredPairs.has(key)) missingProbeReads = true;
            return null;
          }
          if (val !== null && val > 0n) {
            return {
              ...pair,
              allowanceRaw: val,
              permit2Expiration: null,
              permit2Nonce: null,
            };
          }
          return null;
        } else {
          const data = `0x927da105${padAddress32(owner)}${padAddress32(pair.tokenAddress)}${padAddress32(pair.spenderAddress)}`;
          const res = await evmRpcCall<string>(
            rpcUrls,
            "eth_call",
            [{ to: PERMIT2_SINGLETON, data }, "latest"],
            rpcOpts
          );
          if (res === "0x") return null;
          if (typeof res !== "string" || !/^0x[\da-f]{192}$/i.test(res)) {
            missingProbeReads = true;
            return null;
          }
          const clean = res.slice(2);
          const amount = decodeAbiUint256(`0x${clean.slice(0, 64)}`);
          const exp = decodeAbiUint256(`0x${clean.slice(64, 128)}`);
          const nonce = decodeAbiUint256(`0x${clean.slice(128, 192)}`);
          if (amount === null || exp === null || nonce === null ||
              amount >= (1n << 160n) || exp >= (1n << 48n) || nonce >= (1n << 48n)) {
            missingProbeReads = true;
            return null;
          }
          observedReads++;
          unconfirmedLogPairs.delete(`permit2:${pair.tokenAddress}:${pair.spenderAddress}`);
          if (amount > 0n) {
            return {
              ...pair,
              allowanceRaw: amount,
              permit2Expiration: exp !== null ? Number(exp) : null,
              permit2Nonce: nonce !== null ? Number(nonce) : null,
            };
          }
          return null;
        }
      })
    );
    for (const r of results) {
      if (r) activeRaw.push(r);
    }
  }

  // Exploited approvals come first so they keep their metadata when the list is long.
  activeRaw.sort((a, b) =>
    Number(exploitedSpenders.includes(b.spenderAddress)) - Number(exploitedSpenders.includes(a.spenderAddress)));

  // Enrich active tokens & spenders + canonical tokens metadata/balances
  const uniqueActiveTokens = Array.from(
    new Set([...activeRaw.map((a) => a.tokenAddress), ...cappedTokens.slice(0, 6)])
  );
  const uniqueActiveSpenders = Array.from(
    new Set(activeRaw.map((a) => a.spenderAddress))
  );

  const tokenBalanceMap = new Map<string, string>();
  await forEachChunk(uniqueActiveTokens, CHUNK_SIZE, async (tok, index) => {
    // Long approval lists reuse the token details from the index and only read the balance.
    const readDetails = index < 16 || !tokenMetaMap.has(tok);
    const detail = (data: string) => readDetails
      ? evmRpcCall<string>(rpcUrls, "eth_call", [{ to: tok, data }, "latest"], rpcOpts)
      : null;
    const [symHex, nameHex, decHex, balTokenHex] = await Promise.all([
      detail("0x95d89b41"),
      detail("0x06fdde03"),
      detail("0x313ce567"),
      evmRpcCall<string>(
        rpcUrls,
        "eth_call",
        [{ to: tok, data: `0x70a08231${padAddress32(owner)}` }, "latest"],
        rpcOpts
      ),
    ]);
    const existing = tokenMetaMap.get(tok);
    const decNum = decHex && decHex !== "0x" ? parseInt(decHex, 16) : existing?.decimals ?? 18;
    tokenMetaMap.set(tok, {
      symbol: decodeAbiString(symHex) || existing?.symbol || null,
      name: decodeAbiString(nameHex) || existing?.name || null,
      decimals: Number.isFinite(decNum) && decNum <= 36 ? decNum : 18,
    });
    const balVal = decodeAbiUint256(balTokenHex);
    if (balVal !== null) {
      tokenBalanceMap.set(tok, balVal.toString());
    }
  });

  const spenderIsContractMap = new Map<string, boolean>();
  await forEachChunk(uniqueActiveSpenders, CHUNK_SIZE, async (sp) => {
    const code = await evmRpcCall<string>(rpcUrls, "eth_getCode", [sp, "latest"], rpcOpts);
    if (typeof code === "string") {
      spenderIsContractMap.set(sp, code.length > 2 && code !== "0x");
    }
  });

  const allowances: EvmParsedAllowanceInput[] = activeRaw.map((item) => {
    const tMeta = tokenMetaMap.get(item.tokenAddress);
    const sMeta = spenderMeta.get(item.spenderAddress);
    return {
      kind: item.kind,
      tokenAddress: item.tokenAddress,
      spenderAddress: item.spenderAddress,
      allowanceRaw: item.allowanceRaw.toString(),
      decimals: tMeta?.decimals ?? 18,
      balanceRaw: tokenBalanceMap.get(item.tokenAddress) || "0",
      symbol: tMeta?.symbol ?? null,
      name: tMeta?.name ?? null,
      spenderLabel: sMeta?.label ?? null,
      spenderTrusted: sMeta?.trusted ?? false,
      spenderIsContract: spenderIsContractMap.get(item.spenderAddress) ?? null,
      permit2Expiration: item.permit2Expiration,
      permit2Nonce: item.permit2Nonce,
    };
  });

  const scannedTokens: EvmDetoxReport["scannedTokens"] = uniqueActiveTokens.map(
    (addr) => {
      const m = tokenMetaMap.get(addr);
      const dec = m?.decimals ?? 18;
      const bRaw = tokenBalanceMap.get(addr) || "0";
      return {
        tokenAddress: addr,
        symbol: m?.symbol ?? null,
        name: m?.name ?? null,
        decimals: dec,
        balanceUi: formatBigIntDecimalUi(bRaw, dec),
      };
    }
  );

  return {
    blockNumber,
    nativeBalanceWei,
    allowances,
    scannedTokens,
    accountCode: typeof accountCodeHex === "string" && /^0x(?:[\da-f]{2})*$/i.test(accountCodeHex)
      ? accountCodeHex
      : null,
    discoveryReady: Number.isSafeInteger(blockNumber) && blockNumber > 0 && observedReads > 0 &&
      !missingProbeReads && unconfirmedLogPairs.size === 0 &&
      permit2Scan.complete && tokenScan.complete && globalScan.complete,
    approvalIndex: approvalIndex
      ? {
          status: approvalIndex.status === "complete" && unconfirmedIndexPairs.size > 0
            ? "partial"
            : approvalIndex.status,
          unchecked: unconfirmedIndexPairs.size,
        }
      : null,
  };
}

/**
 * Performs a read-only zero-retention audit of an EVM wallet's live ERC-20 and Permit2 allowances.
 */
export async function auditEvmWalletApprovals(
  rawAddress: string,
  options: AuditEvmDetoxOptions = {}
): Promise<EvmDetoxReport> {
  const startedAt = Date.now();
  const trimmed = rawAddress.trim();
  if (!trimmed) {
    throw new Error("Please provide an EVM wallet address (0x...) to inspect.");
  }
  if (!isValidEvmAddress(trimmed)) {
    throw new Error("Invalid EVM wallet address format (expected 0x + 40 hex chars).");
  }

  const walletAddress = normalizeEvmAddress(trimmed);
  const chain = resolveEvmChainConfig(options.chain);

  const snapshot = options.loadEvmSnapshot
    ? await options.loadEvmSnapshot(walletAddress, chain.key)
    : await fetchLiveEvmSnapshot(walletAddress, chain.key, {
        rpcUrl: options.rpcUrl,
        additionalTokens: options.additionalTokens,
        additionalSpenders: options.additionalSpenders,
        useApprovalIndex: true,
        fetchImpl: options.fetchImpl,
      });

  const findings = snapshot.allowances
    .map((item) => evaluateEvmAllowanceRisk(item, chain.key))
    .filter((a) => BigInt(a.allowanceRaw) > 0n)
    .sort((a, b) => {
      const rank = { CRITICAL: 0, CAUTION: 1, SAFE: 2 };
      return Number(Boolean(b.exploited)) - Number(Boolean(a.exploited)) ||
        rank[a.severity] - rank[b.severity];
    });

  const exploitedFindings = findings.filter((f) => f.exploited);
  const unlimitedApprovalCount = findings.filter((f) => f.isUnlimited).length;
  const permit2ApprovalCount = findings.filter((f) => f.kind === "permit2").length;
  const eoaSpenderCount = findings.filter((f) => f.spenderIsContract === false).length;
  const uniqueTokens = new Set([
    ...findings.map((f) => f.tokenAddress),
    ...(snapshot.scannedTokens || []).map((t) => t.tokenAddress),
  ]);
  const uniqueSpenders = new Set(findings.map((f) => f.spenderAddress));

  const scanComplete = snapshot.discoveryReady && typeof snapshot.accountCode === "string";
  const eip7702Delegation = typeof snapshot.accountCode === "string"
    ? parseEip7702Code(snapshot.accountCode)
    : undefined;
  const baseScore = computeEvmHealthScore(findings);
  const unknown7702 =
    eip7702Delegation?.isDelegated && !eip7702Delegation.knownDelegate;
  const healthScore = unknown7702
    ? Math.min(baseScore.healthScore, 18)
    : baseScore.healthScore;
  const riskScore = unknown7702
    ? Math.max(baseScore.riskScore, 82)
    : baseScore.riskScore;
  const classification: EvmDetoxSeverity = unknown7702
    ? "CRITICAL"
    : !scanComplete && baseScore.classification === "SAFE" ? "CAUTION" : baseScore.classification;
  const verdictLabel = unknown7702
    ? "UNKNOWN EIP-7702 DELEGATION DETECTED"
    : scanComplete || exploitedFindings.length > 0 ? baseScore.verdictLabel : "Scan incomplete";

  const briefing = scanComplete ? await synthesizeEvmDetoxWithVenice(
    {
      networkName: chain.name,
      tokensScannedCount: uniqueTokens.size,
      findings,
      unlimitedCount: unlimitedApprovalCount,
      permit2Count: permit2ApprovalCount,
      eoaCount: eoaSpenderCount,
      healthScore,
    },
    {
      apiKey: options.veniceApiKey,
      language: options.language,
      model: options.model,
      timeoutMs: options.timeoutMs,
      fetchImpl: options.fetchImpl,
      localSummary: options.localSummary,
    }
  ) : {
    summary: "Some approval or delegation data could not be verified. Review the findings shown and try scanning again.",
    actionPlan: [],
    inferenceMode: "deterministic-fallback" as const,
    modelUsed: "solshield-evm-detox-deterministic-v1",
  };

  const exploitedSteps = exploitedFindings.length > 0
    ? [
        `Revoke ${exploitedFindings.length} approval(s) to ${Array.from(
          new Set(exploitedFindings.map((f) => f.exploited!.label))
        ).join(", ")} first. The contract ${exploitedFindings.some((f) => hasFlawOnly(f.exploited!))
          ? "has an exploited flaw" : "was exploited"} and can still move the approved tokens.`,
      ]
    : [];

  const nativeBalance = Number(
    (Number(snapshot.nativeBalanceWei) / 1e18).toFixed(6)
  );

  return {
    chainFamily: "evm",
    walletAddress,
    chainKey: chain.key,
    chainId: chain.chainId,
    chainIdHex: chain.chainIdHex,
    networkName: chain.name,
    explorerUrl: chain.explorerUrl,
    nativeSymbol: chain.nativeSymbol,
    nativeBalance: Number.isFinite(nativeBalance) ? nativeBalance : 0,
    blockNumber: snapshot.blockNumber,
    tokensScannedCount: uniqueTokens.size,
    spendersCheckedCount: Math.max(uniqueSpenders.size, chain.popularSpenders.length),
    activeApprovalCount: findings.length,
    unlimitedApprovalCount,
    permit2ApprovalCount,
    eoaSpenderCount,
    exploitedSpenderCount: exploitedFindings.length,
    approvalIndex: snapshot.approvalIndex ?? null,
    scanComplete,
    healthScore: scanComplete ? healthScore : null,
    riskScore: scanComplete ? riskScore : null,
    classification,
    verdictLabel,
    eip7702Delegation,
    findings,
    scannedTokens: snapshot.scannedTokens || [],
    veniceSummary: unknown7702
      ? `${eip7702Delegation.summary} ${briefing.summary}`
      : eip7702Delegation?.isDelegated
        ? `${eip7702Delegation.summary} ${briefing.summary}`
        : briefing.summary,
    veniceActionPlan: [...exploitedSteps, ...(unknown7702
      ? [
          `CRITICAL: EOA is delegated via EIP-7702 to unverified contract ${eip7702Delegation.delegateAddress}. Undelegate to 0x0000...0000 or abandon this seed if you did not sign it.`,
          ...briefing.actionPlan,
        ]
      : eip7702Delegation?.isDelegated
        ? [
            `Active EIP-7702 delegation: ${eip7702Delegation.knownDelegate?.name ?? eip7702Delegation.delegateAddress}. Verify you recognize this smart-account provider.`,
            ...briefing.actionPlan,
          ]
        : briefing.actionPlan)],
    inferenceMode: briefing.inferenceMode,
    modelUsed: briefing.modelUsed,
    summaryLanguage: briefing.inferenceMode === "venice-live-api" ? options.language ?? "en" : "en",
    privacyAttestation: snapshot.approvalIndex && snapshot.approvalIndex.status !== "unsupported"
      ? `Read-only ${chain.name} scan. SolShield does not store the wallet address or allowances. The address was sent to blockchain providers and to GoPlus to find older approvals.`
      : `Zero Data Retention — read-only ${chain.name} RPC inspection; wallet addresses and allowances are never persisted.`,
    walletConnectionRequired: false,
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}

/**
 * Builds unsigned ERC-20 `approve(spender, 0)` and/or batched Permit2 `lockdown()` revocation transactions.
 */
export function buildEvmRevokeTransactions(params: {
  owner: string;
  chain?: string | number | null;
  targets: EvmRevokeTargetSpec[];
}): EvmRevokeArtifact {
  if (!isValidEvmAddress(params.owner)) {
    throw new Error("Invalid EVM owner address.");
  }
  const owner = normalizeEvmAddress(params.owner);
  const chain = resolveEvmChainConfig(params.chain);
  const validTargets = params.targets
    .filter(
      (t) =>
        isValidEvmAddress(t.tokenAddress) && isValidEvmAddress(t.spenderAddress)
    )
    .slice(0, 12);

  if (validTargets.length === 0) {
    throw new Error("At least one valid (tokenAddress, spenderAddress) target is required.");
  }

  const transactions: EvmRevokeTxSpec[] = [];
  const erc20Targets = validTargets.filter((t) => t.kind === "erc20");
  const permit2Targets = validTargets.filter((t) => t.kind === "permit2");

  for (const t of erc20Targets) {
    const token = normalizeEvmAddress(t.tokenAddress);
    const spender = normalizeEvmAddress(t.spenderAddress);
    transactions.push({
      id: `erc20:${token}:${spender}`,
      kind: "erc20",
      label: `ERC-20 approve(${spender.slice(0, 8)}..., 0)`,
      to: token,
      data: encodeErc20ApproveZero(spender),
      value: "0x0",
      chainId: chain.chainId,
      chainIdHex: chain.chainIdHex,
      networkName: chain.name,
      tokenAddress: token,
      spenderAddress: spender,
    });
  }

  if (permit2Targets.length > 0) {
    const tuples = permit2Targets.map((t) => ({
      token: normalizeEvmAddress(t.tokenAddress),
      spender: normalizeEvmAddress(t.spenderAddress),
    }));
    transactions.push({
      id: `permit2:lockdown:${tuples.length}`,
      kind: "permit2",
      label: `Permit2 lockdown(${tuples.length} approval${tuples.length > 1 ? "s" : ""})`,
      to: PERMIT2_SINGLETON,
      data: encodePermit2Lockdown(tuples),
      value: "0x0",
      chainId: chain.chainId,
      chainIdHex: chain.chainIdHex,
      networkName: chain.name,
      tokenAddress: tuples[0].token,
      spenderAddress: tuples[0].spender,
    });
  }

  return {
    chainFamily: "evm",
    owner,
    chainKey: chain.key,
    chainId: chain.chainId,
    chainIdHex: chain.chainIdHex,
    networkName: chain.name,
    txCount: transactions.length,
    transactions,
  };
}
