import type { Eip7702ChainStatus, Eip7702MultiChainReport } from "./eip7702-inspector";

/** Contracts that EIP-7702 currently lets act for one wallet, grouped by contract. */
export interface AttachedContract {
  contract: string;
  name: string | null;
  networks: { name: string; explorerUrl: string }[];
}

export interface AttachedContracts {
  wallet: string;
  unrecognized: AttachedContract[];
  recognized: AttachedContract[];
  checked: number;
  unreachable: number;
}

function group(statuses: Eip7702ChainStatus[]): AttachedContract[] {
  const found = new Map<string, AttachedContract>();
  for (const { parsed, chainName, explorerUrl } of statuses) {
    if (!parsed.delegateAddress) continue;
    const item = found.get(parsed.delegateAddress) ??
      { contract: parsed.delegateAddress, name: parsed.knownDelegate?.name ?? null, networks: [] };
    item.networks.push({ name: chainName, explorerUrl });
    found.set(parsed.delegateAddress, item);
  }
  return [...found.values()];
}

export function summarizeAttachedContracts(report: Pick<Eip7702MultiChainReport, "walletAddress" | "statuses">): AttachedContracts {
  const attached = report.statuses.filter(status => status.reachable && status.parsed.isDelegated);
  const safe = (status: Eip7702ChainStatus) => !!status.parsed.knownDelegate && status.parsed.riskLevel !== "CRITICAL";
  const checked = report.statuses.filter(status => status.reachable).length;
  return {
    wallet: report.walletAddress,
    unrecognized: group(attached.filter(status => !safe(status))),
    recognized: group(attached.filter(safe)),
    checked,
    unreachable: report.statuses.length - checked,
  };
}
