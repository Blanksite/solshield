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
      "3× API & @solshield/mcp rate quota (60 req/min)",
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
      "9× API & @solshield/mcp rate quota (180 req/min)",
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
      "Highest @solshield/mcp & Lean 4 CI verifier quota (600 req/min)",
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
  supply: ShieldSupplyTelemetry;
  verifiedAt: string;
  nonCustodialAttestation: string;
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

  const [supply, tokenAccounts] = await Promise.all([
    fetchShieldSupplyTelemetry(fetchImpl, mint),
    walletAddress
      ? solanaRpcPost<{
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
        )
      : Promise.resolve(null),
  ]);

  let totalRaw = 0n;
  let totalUi = 0;
  for (const acct of tokenAccounts?.value ?? []) {
    const amt = acct.account?.data?.parsed?.info?.tokenAmount;
    if (amt?.amount && /^\d+$/.test(amt.amount)) {
      totalRaw += BigInt(amt.amount);
    }
    const uiNum = Number(amt?.uiAmountString ?? amt?.uiAmount ?? 0);
    if (Number.isFinite(uiNum) && uiNum > 0) {
      totalUi += uiNum;
    }
  }
  totalUi = Number(totalUi.toFixed(6));

  const tierResolution = resolveShieldTierForBalance(totalUi);

  return {
    walletAddress,
    mint,
    balanceUi: totalUi,
    balanceRaw: totalRaw.toString(),
    ...tierResolution,
    supply,
    verifiedAt: new Date().toISOString(),
    nonCustodialAttestation:
      "Read-only Solana mainnet RPC verification. Zero wallet signing, zero token lockup, zero custody.",
  };
}
