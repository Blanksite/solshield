/**
 * $SHIELD On-Chain Holder Utility & Tier Verifier
 *
 * Non-custodial, read-only Solana RPC balance verification against the official
 * $SHIELD SPL mint (`CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx`).
 * Core security remains 100% free; verified $SHIELD holders unlock higher
 * Watchdog wallet slots, Forensic Dossier exports, and elevated MCP/API quotas.
 */

import { DEFAULT_TOKEN_CA, validateSolanaMintAddress } from "./token-config";

export const SHIELD_INITIAL_SUPPLY = 1_000_000_000;
export const HOLDER_WALLET_HEADER = "x-solshield-holder-wallet";
export const HOLDER_WALLET_COOKIE = "solshield_holder_wallet";
export const SHIELD_TIER_CACHE_TTL_MS = 5 * 60_000;
const SHIELD_TIER_CACHE_MAX_ENTRIES = 500;

export type ShieldTierId = "FREE" | "SCOUT" | "GUARDIAN" | "SENTINEL";

export interface ShieldTierSpec {
  id: ShieldTierId;
  label: string;
  minTokens: number;
  maxWatchedWallets: number;
  maxWatchedProjects: number;
  apiRpm: number;
  forensicDossierExport: boolean;
  eip7702DriftAlerts: boolean;
  priorityTgAlerts: boolean;
  perks: string[];
}

export const SHIELD_TIERS: readonly ShieldTierSpec[] = [
  {
    id: "FREE",
    label: "Public Shield",
    minTokens: 0,
    maxWatchedWallets: 2,
    maxWatchedProjects: 2,
    apiRpm: 20,
    forensicDossierExport: true,
    eip7702DriftAlerts: false,
    priorityTgAlerts: false,
    perks: [
      "Unlimited BuildCheck V2, Wallet Detox & Browser Guard protection",
      "EIP-7702 10-chain inspector & Relay cross-chain tx autopsy",
      "Up to 2 watched wallets & 2 Proof-of-Ship Watchdog projects",
      "20 req/min public API & MCP agent rate limit",
    ],
  },
  {
    id: "SCOUT",
    label: "Shield Scout",
    minTokens: 100_000,
    maxWatchedWallets: 8,
    maxWatchedProjects: 8,
    apiRpm: 60,
    forensicDossierExport: true,
    eip7702DriftAlerts: true,
    priorityTgAlerts: false,
    perks: [
      "Everything in Public Shield (zero custody — read-only balance check)",
      "Up to 8 watched wallets + EIP-7702 delegation drift monitoring",
      "8 Proof-of-Ship Watchdog slots with contract/GitHub mutation alerts",
      "3× API & @usesolshield/mcp rate quota (60 req/min)",
    ],
  },
  {
    id: "GUARDIAN",
    label: "Shield Guardian",
    minTokens: 500_000,
    maxWatchedWallets: 20,
    maxWatchedProjects: 20,
    apiRpm: 180,
    forensicDossierExport: true,
    eip7702DriftAlerts: true,
    priorityTgAlerts: true,
    perks: [
      "Up to 20 watched wallets across Solana + 7 EVM chains",
      "Priority Telegram Watchdog & EIP-7702 alert queue",
      "Batch CEX Compliance Forensic Dossier exports (.md + .json)",
      "9× API & @usesolshield/mcp rate quota (180 req/min)",
    ],
  },
  {
    id: "SENTINEL",
    label: "Shield Sentinel",
    minTokens: 2_000_000,
    maxWatchedWallets: 50,
    maxWatchedProjects: 50,
    apiRpm: 600,
    forensicDossierExport: true,
    eip7702DriftAlerts: true,
    priorityTgAlerts: true,
    perks: [
      "Up to 50 watched wallets & 50 Watchdog projects for teams/DAOs",
      "Highest @usesolshield/mcp & Lean 4 CI verifier quota (600 req/min)",
      "Dedicated project verification badge & priority forensic support",
      "Zero staking lockup — keep 100% custody of your $SHIELD",
    ],
  },
] as const;

export interface ShieldSupplyTelemetry {
  mint: string;
  decimals: number;
  initialSupply: number;
  currentSupply: number | null;
  burnedAmount: number | null;
  burnedPct: number | null;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
}

export interface ShieldHolderVerification {
  walletAddress: string | null;
  mint: string;
  balanceUi: number;
  balanceRaw: string;
  tier: ShieldTierSpec;
  nextTier: ShieldTierSpec | null;
  tokensToNextTier: number;
  progressToNextTierPct: number;
  rateMultiplier: number;
  supply: ShieldSupplyTelemetry;
  verifiedAt: string;
  nonCustodialAttestation: string;
}

export interface ResolvedShieldTier {
  walletAddress: string | null;
  balanceUi: number;
  tier: ShieldTierSpec;
  nextTier: ShieldTierSpec | null;
  tokensToNextTier: number;
  progressToNextTierPct: number;
  rateMultiplier: number;
  cached: boolean;
  source: "anonymous" | "rpc" | "cache" | "api-key";
}

export interface ShieldTierLimitPayload {
  ok: false;
  code: "SHIELD_TIER_LIMIT";
  resource: "watched_projects" | "watched_wallets" | "lean_custom_sim";
  tier: ShieldTierId;
  tierLabel: string;
  limit: number;
  used: number;
  walletLinked: boolean;
  nextTier: {
    id: ShieldTierId;
    label: string;
    minTokens: number;
    limit: number;
  } | null;
  upgradeUrl: string;
  error: string;
}

interface CachedHolderBalanceEntry {
  balanceUi: number;
  cachedAtMs: number;
}

function getHolderTierCache(): Map<string, CachedHolderBalanceEntry> {
  const g = globalThis as unknown as {
    __solshieldHolderTierCache?: Map<string, CachedHolderBalanceEntry>;
  };
  if (!g.__solshieldHolderTierCache) {
    g.__solshieldHolderTierCache = new Map();
  }
  return g.__solshieldHolderTierCache;
}

export function getShieldTierById(id: ShieldTierId): ShieldTierSpec {
  return SHIELD_TIERS.find((t) => t.id === id) ?? SHIELD_TIERS[0];
}

export function getShieldTierRateMultiplier(tierId: ShieldTierId): number {
  switch (tierId) {
    case "SENTINEL":
      return 20;
    case "GUARDIAN":
      return 9;
    case "SCOUT":
      return 3;
    case "FREE":
    default:
      return 1;
  }
}

export function cacheShieldHolderBalance(
  walletAddress: string,
  balanceUi: number,
  nowMs = Date.now()
): void {
  const valid = validateSolanaMintAddress(walletAddress);
  if (!valid) return;
  const cache = getHolderTierCache();
  cache.delete(valid);
  if (cache.size >= SHIELD_TIER_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(valid, {
    balanceUi: Number.isFinite(balanceUi) && balanceUi > 0 ? Number(balanceUi.toFixed(6)) : 0,
    cachedAtMs: nowMs,
  });
}

export function resetShieldTierCacheForTests(): void {
  getHolderTierCache().clear();
}

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const segment of cookieHeader.split(";")) {
    const eqIdx = segment.indexOf("=");
    if (eqIdx <= 0) continue;
    if (segment.slice(0, eqIdx).trim() === name) {
      try {
        return decodeURIComponent(segment.slice(eqIdx + 1).trim());
      } catch {
        return segment.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

/**
 * Extracts and validates a Solana public wallet address carried via
 * `x-solshield-holder-wallet` header, explicit payload field, or
 * `solshield_holder_wallet` cookie. Returns null when absent or invalid.
 */
export function extractHolderWalletFromRequest(
  req: Request,
  explicitWallet?: string | null
): string | null {
  const candidates = [
    req.headers.get(HOLDER_WALLET_HEADER),
    explicitWallet ?? null,
    parseCookieValue(req.headers.get("cookie"), HOLDER_WALLET_COOKIE),
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    const valid = validateSolanaMintAddress(trimmed);
    if (valid) return valid;
  }
  return null;
}

export function buildShieldTierLimitPayload(params: {
  resource: "watched_projects" | "watched_wallets" | "lean_custom_sim";
  currentCount: number;
  limit: number;
  resolved: ResolvedShieldTier;
  retryAfterSec?: number;
}): ShieldTierLimitPayload {
  const { resource, currentCount, limit, resolved } = params;
  const next = resolved.nextTier;
  const nextLimit = next
    ? resource === "watched_projects"
      ? next.maxWatchedProjects
      : resource === "watched_wallets"
        ? next.maxWatchedWallets
        : 5 * getShieldTierRateMultiplier(next.id)
    : limit;

  const resourceNoun =
    resource === "watched_projects"
      ? "Proof-of-Ship Watchdog projects"
      : resource === "watched_wallets"
        ? "watched wallets"
        : "custom Lean 4 Mainnet/Devnet replays per 15 min";

  const upgradeHint = next
    ? ` Hold ${next.minTokens.toLocaleString("en-US")}+ $SHIELD (${next.label}) to unlock ${nextLimit} ${resourceNoun} — verify read-only at /shield.`
    : "";

  const retryHint =
    resource === "lean_custom_sim" && params.retryAfterSec
      ? ` Retry in ${params.retryAfterSec}s or verify a $SHIELD holder wallet at /shield.`
      : "";

  return {
    ok: false,
    code: "SHIELD_TIER_LIMIT",
    resource,
    tier: resolved.tier.id,
    tierLabel: resolved.tier.label,
    limit,
    used: currentCount,
    walletLinked: Boolean(resolved.walletAddress),
    nextTier: next
      ? {
          id: next.id,
          label: next.label,
          minTokens: next.minTokens,
          limit: nextLimit,
        }
      : null,
    upgradeUrl: "/shield",
    error: `${resolved.tier.label} (${resolved.tier.id}) allows up to ${limit} ${resourceNoun}.${upgradeHint}${retryHint}`,
  };
}

export function resolveShieldTierForBalance(balanceUi: number): {
  tier: ShieldTierSpec;
  nextTier: ShieldTierSpec | null;
  tokensToNextTier: number;
  progressToNextTierPct: number;
} {
  const safeBalance =
    Number.isFinite(balanceUi) && balanceUi > 0 ? balanceUi : 0;
  let currentIdx = 0;
  for (let i = 0; i < SHIELD_TIERS.length; i++) {
    if (safeBalance >= SHIELD_TIERS[i].minTokens) {
      currentIdx = i;
    }
  }
  const tier = SHIELD_TIERS[currentIdx];
  const nextTier =
    currentIdx + 1 < SHIELD_TIERS.length ? SHIELD_TIERS[currentIdx + 1] : null;
  const tokensToNextTier = nextTier
    ? Math.max(0, Number((nextTier.minTokens - safeBalance).toFixed(2)))
    : 0;

  let progressToNextTierPct = 100;
  if (nextTier) {
    const span = Math.max(1, nextTier.minTokens - tier.minTokens);
    progressToNextTierPct = Math.max(
      0,
      Math.min(100, Math.round(((safeBalance - tier.minTokens) / span) * 100))
    );
  }

  return { tier, nextTier, tokensToNextTier, progressToNextTierPct };
}

async function solanaRpcPost<T>(
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch
): Promise<T | null> {
  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    process.env.SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: unknown };
    if (json.error) return null;
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchShieldSupplyTelemetry(
  fetchImpl: typeof fetch = fetch,
  mint = DEFAULT_TOKEN_CA
): Promise<ShieldSupplyTelemetry> {
  const info = await solanaRpcPost<{
    value?: {
      data?: {
        parsed?: {
          info?: {
            decimals?: number;
            supply?: string;
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
          };
        };
      };
    };
  }>("getAccountInfo", [mint, { encoding: "jsonParsed" }], fetchImpl);

  const parsed = info?.value?.data?.parsed?.info;
  const decimals = typeof parsed?.decimals === "number" ? parsed.decimals : 6;
  const rawSupply = parsed?.supply ? BigInt(parsed.supply) : null;
  const currentSupply =
    rawSupply !== null
      ? Number((Number(rawSupply) / 10 ** decimals).toFixed(2))
      : null;
  const burnedAmount =
    currentSupply !== null
      ? Math.max(0, Number((SHIELD_INITIAL_SUPPLY - currentSupply).toFixed(2)))
      : null;
  const burnedPct =
    burnedAmount !== null
      ? Number(((burnedAmount / SHIELD_INITIAL_SUPPLY) * 100).toFixed(2))
      : null;

  return {
    mint,
    decimals,
    initialSupply: SHIELD_INITIAL_SUPPLY,
    currentSupply,
    burnedAmount,
    burnedPct,
    mintAuthorityRevoked: parsed ? parsed.mintAuthority === null : null,
    freezeAuthorityRevoked: parsed ? parsed.freezeAuthority === null : null,
  };
}

export async function fetchHolderShieldBalanceUi(
  walletAddress: string,
  options?: { fetchImpl?: typeof fetch; mint?: string }
): Promise<{ balanceUi: number; balanceRaw: string; rpcOk: boolean }> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const mint = options?.mint ?? DEFAULT_TOKEN_CA;
  const tokenAccounts = await solanaRpcPost<{
    value?: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              tokenAmount?: {
                amount?: string;
                uiAmount?: number;
                uiAmountString?: string;
              };
            };
          };
        };
      };
    }>;
  }>(
    "getTokenAccountsByOwner",
    [walletAddress, { mint }, { encoding: "jsonParsed" }],
    fetchImpl
  );

  if (tokenAccounts === null) {
    return { balanceUi: 0, balanceRaw: "0", rpcOk: false };
  }

  let totalRaw = 0n;
  let totalUi = 0;
  for (const acct of tokenAccounts.value ?? []) {
    const amt = acct.account?.data?.parsed?.info?.tokenAmount;
    if (amt?.amount && /^\d+$/.test(amt.amount)) {
      totalRaw += BigInt(amt.amount);
    }
    const uiNum = Number(amt?.uiAmountString ?? amt?.uiAmount ?? 0);
    if (Number.isFinite(uiNum) && uiNum > 0) {
      totalUi += uiNum;
    }
  }
  return {
    balanceUi: Number(totalUi.toFixed(6)),
    balanceRaw: totalRaw.toString(),
    rpcOk: true,
  };
}

/**
 * Lightweight 5-minute cached `$SHIELD` tier lookup used by backend enforcement
 * routes, API guard rate multipliers, MCP tools, and Telegram bot limits.
 * Makes ZERO RPC calls when no valid Solana wallet address is provided.
 */
export async function resolveCachedShieldTier(
  rawWallet?: string | null,
  options?: {
    fetchImpl?: typeof fetch;
    mint?: string;
    nowMs?: number;
    bypassCache?: boolean;
  }
): Promise<ResolvedShieldTier> {
  const nowMs = options?.nowMs ?? Date.now();
  const trimmed = rawWallet?.trim() ?? "";
  const walletAddress = trimmed ? validateSolanaMintAddress(trimmed) : null;

  if (!walletAddress) {
    const res = resolveShieldTierForBalance(0);
    return {
      walletAddress: null,
      balanceUi: 0,
      ...res,
      rateMultiplier: getShieldTierRateMultiplier(res.tier.id),
      cached: false,
      source: "anonymous",
    };
  }

  const cache = getHolderTierCache();
  if (!options?.bypassCache) {
    const entry = cache.get(walletAddress);
    if (entry && nowMs - entry.cachedAtMs < SHIELD_TIER_CACHE_TTL_MS) {
      const res = resolveShieldTierForBalance(entry.balanceUi);
      return {
        walletAddress,
        balanceUi: entry.balanceUi,
        ...res,
        rateMultiplier: getShieldTierRateMultiplier(res.tier.id),
        cached: true,
        source: "cache",
      };
    }
  }

  const bal = await fetchHolderShieldBalanceUi(walletAddress, {
    fetchImpl: options?.fetchImpl,
    mint: options?.mint,
  });
  if (bal.rpcOk) {
    cacheShieldHolderBalance(walletAddress, bal.balanceUi, nowMs);
  }
  const res = resolveShieldTierForBalance(bal.balanceUi);
  return {
    walletAddress,
    balanceUi: bal.balanceUi,
    ...res,
    rateMultiplier: getShieldTierRateMultiplier(res.tier.id),
    cached: false,
    source: "rpc",
  };
}

/**
 * Resolves the caller's `$SHIELD` holder tier from a Request's header or cookie.
 * Trusted `api-key` callers automatically receive full SENTINEL allowances
 * without making any Solana RPC queries.
 */
export async function resolveRequestShieldTier(
  req: Request,
  options?: {
    authMode?: string;
    explicitWallet?: string | null;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }
): Promise<ResolvedShieldTier> {
  if (options?.authMode === "api-key") {
    const sentinel = getShieldTierById("SENTINEL");
    return {
      walletAddress: extractHolderWalletFromRequest(req, options?.explicitWallet),
      balanceUi: sentinel.minTokens,
      tier: sentinel,
      nextTier: null,
      tokensToNextTier: 0,
      progressToNextTierPct: 100,
      rateMultiplier: getShieldTierRateMultiplier("SENTINEL"),
      cached: false,
      source: "api-key",
    };
  }

  const wallet = extractHolderWalletFromRequest(req, options?.explicitWallet);
  return resolveCachedShieldTier(wallet, {
    fetchImpl: options?.fetchImpl,
    nowMs: options?.nowMs,
  });
}

export async function verifyShieldHolderTier(
  rawWallet?: string | null,
  options?: { fetchImpl?: typeof fetch; mint?: string }
): Promise<ShieldHolderVerification> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const mint = options?.mint ?? DEFAULT_TOKEN_CA;
  const trimmed = rawWallet?.trim() ?? "";

  let walletAddress: string | null = null;
  if (trimmed) {
    const valid = validateSolanaMintAddress(trimmed);
    if (!valid) {
      throw new Error("Enter a valid Solana wallet address (Base58 public key).");
    }
    walletAddress = valid;
  }

  const [supply, bal] = await Promise.all([
    fetchShieldSupplyTelemetry(fetchImpl, mint),
    walletAddress
      ? fetchHolderShieldBalanceUi(walletAddress, { fetchImpl, mint })
      : Promise.resolve({ balanceUi: 0, balanceRaw: "0", rpcOk: false }),
  ]);

  if (walletAddress && bal.rpcOk) {
    cacheShieldHolderBalance(walletAddress, bal.balanceUi);
  }

  const tierResolution = resolveShieldTierForBalance(bal.balanceUi);

  return {
    walletAddress,
    mint,
    balanceUi: bal.balanceUi,
    balanceRaw: bal.balanceRaw,
    ...tierResolution,
    rateMultiplier: getShieldTierRateMultiplier(tierResolution.tier.id),
    supply,
    verifiedAt: new Date().toISOString(),
    nonCustodialAttestation:
      "Read-only Solana mainnet RPC verification. Zero wallet signing, zero token lockup, zero custody.",
  };
}
