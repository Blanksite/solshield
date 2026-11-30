// Authorities used by SolShield's Solana holder and liquidity analysis.
export const KNOWN_POOL_AND_LOCK_OWNERS = new Set([
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", // Raydium AMM v4
  "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh", // Raydium LaunchLab
  "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC", // Meteora DAMM v2
  "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", // Raydium CPMM
]);

export const KNOWN_BURN_OWNERS = new Set([
  "11111111111111111111111111111111",
  "1nc1nerator11111111111111111111111111111111",
  "deadbeef11111111111111111111111111111111111",
]);

export interface HolderAccount {
  address: string;
  owner?: string;
  uiAmount: number;
  pctOfSupply: number;
}

export interface HolderSnapshot {
  source: "rpc" | "indexer";
  slot: number | null;
  block?: number | null;
  supplyAtObservation?: { raw: string; decimals: number };
  rankedHolders?: { address: string; pctOfSupply: number; uiAmount: number }[];
  sampledAccounts: number;
  /** Resolved token accounts in this sample, including accounts excluded from wallet ranks. */
  sampledAccountAddresses?: string[];
  rawTop5Pct: number;
  rawTop10Pct: number;
  walletTop5Pct: number | null;
  walletTop10Pct: number | null;
  poolPct: number | null;
  stakingPct?: number | null;
  burnPct: number | null;
  excluded: { address: string; owner: string; kind: "pool" | "staking" | "burn"; protocol?: string; pctOfSupply: number }[];
}

const rounded = (value: number) => Number(value.toFixed(2));
const top = (ranked: readonly number[], n: number) => rounded(ranked.slice(0, n).reduce((sum, pct) => sum + pct, 0));

export function isPoolHolderAccount(address: string, owner: string, poolAccounts: ReadonlySet<string>) {
  return owner === "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC" || poolAccounts.has(address);
}

export function formatHolderPercentage(pct: number | null) {
  return pct === null ? "Unavailable" : pct.toFixed(2) + "%";
}

export function rankHolderAccounts(
  accounts: readonly HolderAccount[],
  source: HolderSnapshot["source"],
  slot: number | null,
  poolAccounts: ReadonlySet<string> = new Set(),
  stakingAccounts: ReadonlySet<string> = new Set(),
  poolLabels: ReadonlyMap<string, string> = new Map(),
) {
  const rows = accounts.filter(row => row.pctOfSupply > 0).sort((a, b) => b.pctOfSupply - a.pctOfSupply);
  const raw = rows.map(row => row.pctOfSupply);
  const owners = new Map<string, HolderAccount>();
  const excluded: HolderSnapshot["excluded"] = [];
  let poolPct = 0;
  let stakingPct = 0;
  let burnPct = 0;
  const resolved = rows.length > 0 && rows.every(row => row.owner &&
    (!KNOWN_POOL_AND_LOCK_OWNERS.has(row.owner) || isPoolHolderAccount(row.address, row.owner, poolAccounts)));
  if (resolved) {
    for (const row of rows) {
      const owner = row.owner!;
      const kind = KNOWN_BURN_OWNERS.has(owner) ? "burn" : stakingAccounts.has(row.address) ? "staking" :
        isPoolHolderAccount(row.address, owner, poolAccounts) ? "pool" : null;
      if (kind) {
        if (kind === "pool") poolPct += row.pctOfSupply;
        else if (kind === "staking") stakingPct += row.pctOfSupply;
        else burnPct += row.pctOfSupply;
        excluded.push({ address: row.address, owner, kind, protocol: poolLabels.get(row.address), pctOfSupply: rounded(row.pctOfSupply) });
        continue;
      }
      const previous = owners.get(owner);
      if (previous) {
        previous.pctOfSupply += row.pctOfSupply;
        previous.uiAmount += row.uiAmount;
      } else {
        owners.set(owner, { ...row, address: owner });
      }
    }
  }
  const wallets = [...owners.values()].sort((a,b) => b.pctOfSupply - a.pctOfSupply);
  const ranked = wallets.map(row => row.pctOfSupply);
  // The RPC returns at most 20 token accounts. A full page or an indexer
  // response may omit the next eligible owner after pool/burn exclusions.
  const exhausted = source === "rpc" && accounts.length < 20;
  const walletPct = (n: number) => resolved && (ranked.length >= n || exhausted) ? top(ranked,n) : null;
  const snapshot: HolderSnapshot = {
    source, slot, sampledAccounts: rows.length, rawTop5Pct: top(raw,5), rawTop10Pct: top(raw,10),
    ...(resolved ? { sampledAccountAddresses: rows.slice(0, 20).map(row => row.address) } : {}),
    walletTop5Pct: walletPct(5), walletTop10Pct: walletPct(10),
    poolPct: resolved ? rounded(poolPct) : null, stakingPct: resolved ? rounded(stakingPct) : null,
    burnPct: resolved ? rounded(burnPct) : null, excluded,
  };
  const topHolders = (resolved ? wallets : rows).slice(0,10).map(row => ({
    address: row.address, uiAmount: row.uiAmount, pctOfSupply: rounded(row.pctOfSupply),
  }));
  return { snapshot, topHolders };
}

interface ReportWithHolders {
  mintAddress: string;
  top5Pct: number;
  top10Pct: number;
  topHolders?: unknown[];
  holderSnapshot?: HolderSnapshot;
}

export function holderMetric(report?: ReportWithHolders | null, n: 5 | 10 = 5) {
  const data = report?.holderSnapshot;
  const value = n === 5 ? data?.walletTop5Pct : data?.walletTop10Pct;
  if (!data) {
    const recorded = report && (n === 5 ? report.top5Pct : report.top10Pct);
    const evm = report?.mintAddress?.startsWith("0x");
    const label = evm ? `Top-${n} wallets` : `Recorded Top-${n}`;
    const pct = report?.topHolders?.length && typeof recorded === "number" ? recorded : null;
    return { label, pct, detail: evm ? "Indexed balances" : "Pool filter unrecorded" };
  }
  if ("block" in data) {
    return { label: `Top-${n} sampled holders`, pct: value ?? null,
      detail: data.poolPct === null ? "Holder coverage unavailable" : `Known DEX reserves ${data.poolPct.toFixed(2)}% excluded` };
  }
  const label = `Top-${n} wallets`;
  const detail = data.poolPct === null ? "Holder ownership unavailable" :
    `Excl. vaults ${(data.poolPct + (data.stakingPct ?? 0)).toFixed(2)}% · burn ${(data.burnPct ?? 0).toFixed(2)}%`;
  return { label, pct: value ?? null, detail };
}

export function holderMetricText(report?: ReportWithHolders | null, n: 5 | 10 = 5) {
  const metric = holderMetric(report,n);
  return metric.label + " " + (metric.pct === null ? "unavailable" : metric.pct.toFixed(2) + "%");
}
