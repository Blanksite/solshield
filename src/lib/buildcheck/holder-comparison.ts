import type { BuildCheckReport } from "./types";
import type { HolderSnapshot } from "../holder-concentration";
import { isValidBuildCheckReportId } from "./report-store";

export interface HolderObservation {
  id: string;
  link: string;
  observedAt: string;
  mint: string;
  network: string;
  networkLabel: string;
  snapshot?: HolderSnapshot;
  supply?: { raw: string; decimals: number; atSnapshot?: boolean };
  owners: { address: string; pctOfSupply: number; uiAmount: number }[];
}

export function observationFromReport(report: BuildCheckReport): HolderObservation | null {
  const chain = report.chain;
  const token = chain?.tokenReport;
  if (!chain || !token || report.shareable === false) return null;
  const evm = /^0x[0-9a-f]{40}$/i.test(chain.mintAddress);
  const normalize = (address: string) => evm ? address.toLowerCase() : address;
  if (normalize(chain.mintAddress) !== normalize(token.mintAddress)) return null;
  const chainId = chain.evmSecurity?.chainId;
  const solana = !evm && /^solana mainnet(?:-beta)?$/i.test(chain.networkName ?? "");
  const network = evm && chainId && chainId > 0 ? "eip155:" + chainId : solana ? "solana:mainnet" : "";
  const snapshot = token.holderSnapshot;
  const onChainSupply = snapshot?.supplyAtObservation;
  const reportedSupply = onChainSupply ?? { raw: token.rawSupply, decimals: token.decimals };
  const supply = typeof reportedSupply.raw === "string" && /^\d{1,78}$/.test(reportedSupply.raw) &&
    Number.isInteger(reportedSupply.decimals) && reportedSupply.decimals >= 0 && reportedSupply.decimals <= 255
    ? { ...reportedSupply, atSnapshot: !!onChainSupply } : undefined;
  return { id: report.id, link: "/buildcheck?report=" + encodeURIComponent(report.id), observedAt: report.createdAt,
    mint: normalize(chain.mintAddress), network, networkLabel: chain.networkName ?? (network || "Network unrecorded"),
    snapshot, supply, owners: snapshot && snapshot.walletTop5Pct != null ? (token.topHolders ?? []).slice(0, 5) : [] };
}

export function parseCompareReportId(input: string) {
  const value = input.trim();
  const valid = (text: string) => isValidBuildCheckReportId(text) ? text.trim().toLowerCase() : null;
  if (!value || value.length > 1500) return null;
  if (valid(value)) return valid(value);
  try {
    const url = new URL(value, "https://sol-shield.xyz");
    if (url.origin !== "https://sol-shield.xyz" || url.username || url.password ||
      !/^\/buildcheck\/?$/.test(url.pathname) || url.searchParams.getAll("report").length !== 1) return null;
    return valid(url.searchParams.get("report") ?? "");
  } catch { return null; }
}

export function snapshotHeight(s?: HolderSnapshot) {
  return s?.block ?? s?.slot ?? null;
}

export function compareHolderScans(first: HolderObservation, second: HolderObservation) {
  const firstTime = Date.parse(first.observedAt), secondTime = Date.parse(second.observedAt);
  if (first.id === second.id) return { error: "Choose two different scans." } as const;
  if (!first.network || !second.network) return { error: "The network was not recorded in both scans. A shared ticker or address cannot establish a match." } as const;
  if (first.network !== second.network || first.mint !== second.mint) return { error: "These scans refer to different networks or contracts. Choose two scans of the same token." } as const;
  if (!Number.isFinite(firstTime) || !Number.isFinite(secondTime)) return { error: "The scan timestamps are unavailable." } as const;
  const [before, after] = firstTime <= secondTime ? [first, second] : [second, first];
  const a = before.snapshot, b = after.snapshot;
  const heightA = snapshotHeight(a), heightB = snapshotHeight(b);
  let reason: string | null = null;
  if (!a || !b) reason = "An older report did not save its holder-filtering method.";
  else if (a.walletTop5Pct == null || b.walletTop5Pct == null || !Number.isFinite(a.walletTop5Pct) || !Number.isFinite(b.walletTop5Pct)) reason = "Wallet coverage was incomplete in at least one scan.";
  else if (!a.sampledAccounts || !b.sampledAccounts || a.source !== b.source || a.sampledAccounts !== b.sampledAccounts || (a.block != null) !== (b.block != null))
    reason = "The samples have different coverage or data sources.";
  else if ((a.stakingPct == null) !== (b.stakingPct == null)) reason = "Only one report recorded separate staking exclusions.";
  else if (before.supply && after.supply && before.supply.decimals !== after.supply.decimals) reason = "The reported token decimals differ.";
  else if (heightA == null || heightB == null) reason = "An on-chain height is missing, so the observations cannot be ordered on-chain.";
  else if (heightB <= heightA) reason = heightA === heightB ? "Both scans observed the same on-chain height." : "The later scan returned an older on-chain observation.";
  const change = !reason && a?.walletTop5Pct != null && b?.walletTop5Pct != null
    ? Number((b.walletTop5Pct - a.walletTop5Pct).toFixed(2)) : null;
  return { before, after, reason, change } as const;
}

export function exclusionChanges(before: HolderObservation, after: HolderObservation) {
  const a = before.snapshot, b = after.snapshot;
  const normalize = (key: string) => before.network.startsWith("eip155:") ? key.toLowerCase() : key;
  const entryMap = (snapshot?: HolderSnapshot) => new Map((snapshot?.excluded ?? []).map(row => [normalize(row.address), row]));
  const previous = entryMap(a), current = entryMap(b);
  const sampledBefore = new Set(a?.sampledAccountAddresses?.map(normalize));
  const sampledAfter = new Set(b?.sampledAccountAddresses?.map(normalize));
  return [...new Set([...previous.keys(), ...current.keys()])].map(address => {
    const old = previous.get(address), next = current.get(address);
    let label: string;
    if (old && next) label = old.kind === next.kind ? "Excluded in both" : "Exclusion type changed";
    else if (next) label = sampledBefore.has(address) ? "Previously sampled as a wallet account" : "Listed only in the later exclusions";
    else label = sampledAfter.has(address) ? "Now sampled as a wallet account" : "Listed only in the earlier exclusions";
    return { address, old, next, label };
  });
}
