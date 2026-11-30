export type RugCheckReport = {
  mint?: string;
  creator?: string;
  creatorBalance?: number;
  totalHolders?: number;
  totalMarketLiquidity?: number;
  price?: number;
  graphInsidersDetected?: number;
  creatorTokens?: Array<{ mint?: string; name?: string | null; symbol?: string | null; createdAt?: string | null }>;
  topHolders?: Array<{
    address?: string;
    owner?: string;
    pct?: number;
    uiAmount?: number;
    uiAmountString?: string;
    decimals?: number;
    amount?: number | string;
    insider?: boolean;
  }>;
  markets?: Array<{
    pubkey?: string;
    marketType?: string;
    liquidityA?: string;
    liquidityB?: string;
    liquidityAAccount?: { owner?: string; mint?: string };
    liquidityBAccount?: { owner?: string; mint?: string };
    lp?: { lpLockedPct?: number; lpLockedUSD?: number };
  }>;
};

export async function getRugCheckReport(mint: string): Promise<RugCheckReport | null> {
  try {
    const response = await fetch(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`, {
      cache: "no-store", signal: AbortSignal.timeout(5200),
    });
    if (!response.ok) return null;
    const report: RugCheckReport = await response.json();
    return report.mint === mint ? report : null;
  } catch {
    return null;
  }
}

// Some indexer rows carry uiAmount=0 even though the exact decimal string is positive.
export function indexedHolderAmount(holder: NonNullable<RugCheckReport["topHolders"]>[number], decimals?: number) {
  if (holder.uiAmountString?.trim()) {
    const value = Number(holder.uiAmountString);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  const scale = holder.decimals ?? decimals;
  if (holder.amount != null && scale != null) {
    const value = Number(holder.amount) / 10 ** scale;
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return holder.uiAmount ?? 0;
}

export function indexedPoolOwners(report: RugCheckReport | null) {
  const owners = new Set<string>();
  for (const market of report?.markets || []) {
    if (market.liquidityAAccount?.owner) owners.add(market.liquidityAAccount.owner);
    if (market.liquidityBAccount?.owner) owners.add(market.liquidityBAccount.owner);
  }
  return owners;
}

export function indexedPoolAccounts(report: RugCheckReport | null, mint: string) {
  const accounts = new Set<string>();
  for (const market of report?.markets || []) {
    // These pool layouts are decoded on-chain. The indexed token account can
    // belong to a different token program, particularly for Token-2022.
    if (/raydium|pump[ _-]?(?:fun|swap)/i.test(market.marketType ?? "")) continue;
    if (market.liquidityA && market.liquidityAAccount?.mint === mint) accounts.add(market.liquidityA);
    if (market.liquidityB && market.liquidityBAccount?.mint === mint) accounts.add(market.liquidityB);
  }
  return accounts;
}
