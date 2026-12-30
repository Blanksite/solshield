import type { EvmChainKey } from "./evm-security";

/**
 * Contracts that can still move tokens from wallets that approved them earlier, and
 * that were publicly reported as exploited or listed by their own team as having the
 * exploited flaw.
 *
 * Add an entry only with a contract address from the project's own docs (or a
 * verified explorer label) and a published incident report. A wrong entry tells
 * people that a safe contract is dangerous.
 */
export interface CompromisedSpender {
  /** Lowercase contract address. */
  address: string;
  label: string;
  /** Day the exploit was reported, YYYY-MM-DD (UTC). */
  reportedOn: string;
  /**
   * Networks where funds were reported stolen through this contract. Empty when its team
   * says it has the flaw but no theft through this address was reported.
   */
  exploitedOn: readonly EvmChainKey[];
  /** Networks with the same contract address where no theft was reported. */
  alsoDeployedOn: readonly EvmChainKey[];
  reportUrl: string;
  addressSourceUrl: string;
}

export const COMPROMISED_SPENDERS: readonly CompromisedSpender[] = [
  {
    address: "0xee030ec6f4307411607e55acd08e628ae6655b86",
    label: "Butter Network Router V3.0",
    reportedOn: "2026-12-24",
    exploitedOn: ["ethereum", "bsc", "arbitrum", "base"],
    alsoDeployedOn: ["polygon", "optimism"],
    reportUrl: "https://panews.io/articles/01a2a7a7-7c4e-704c-aa6a-51954cc7b0ec",
    addressSourceUrl:
      "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
  },
  // On December 25 Butter's docs listed every router below as having the same flaw and
  // asked users to revoke them. No theft through them was reported, so exploitedOn is empty.
  {
    address: "0xee0319cf0bca5d09333f9f6277743e8de31bd69a",
    label: "Butter Network Router V3.1",
    reportedOn: "2026-12-24",
    exploitedOn: [],
    alsoDeployedOn: ["ethereum", "bsc", "arbitrum", "base", "polygon", "optimism", "robinhood"],
    reportUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
    addressSourceUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
  },
  {
    address: "0x9f8e91245f20cb3b3a8ea5e5d74a436af13f2a9e",
    label: "Butter Network Router V3.1",
    reportedOn: "2026-12-24",
    exploitedOn: [],
    alsoDeployedOn: ["polygon"],
    reportUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
    addressSourceUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
  },
  {
    address: "0xbb21e441fb738f54e6ec244e435475096e179d66",
    label: "Butter Network Router V2.1",
    reportedOn: "2026-12-24",
    exploitedOn: [],
    alsoDeployedOn: ["ethereum", "bsc", "arbitrum", "base", "polygon", "optimism"],
    reportUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0/deployed-contracts-v2.1",
    addressSourceUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0/deployed-contracts-v2.1",
  },
  {
    address: "0x63212c5f70d1b374a023950a96be3506779cae24",
    label: "Butter Network Router (earlier version)",
    reportedOn: "2026-12-24",
    exploitedOn: [],
    alsoDeployedOn: ["ethereum", "bsc", "arbitrum", "base", "polygon", "optimism"],
    reportUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
    addressSourceUrl: "https://docs.butternetwork.io/butter-swap-integration/deployed-contracts-v3.0",
  },
  // Same address on seven networks. Blockaid reported theft on the first three, Revoke.cash also on Arbitrum.
  {
    address: "0x65c49e9996a877d062085b71e1460ffbe3c4c5aa",
    label: "Sifi",
    reportedOn: "2026-12-25",
    exploitedOn: ["ethereum", "polygon", "optimism", "arbitrum"],
    alsoDeployedOn: ["base", "bsc"],
    reportUrl: "https://www.tronweekly.com/sifi-exploit-drains-320k-across-four/",
    addressSourceUrl: "https://docs.sifi.org/contracts/addresses/",
  },
];

/**
 * Widely held stablecoins checked against every compromised spender, so a hit
 * does not depend on the approval index being reachable.
 */
export const COMPROMISED_PROBE_TOKENS: Partial<Record<EvmChainKey, readonly string[]>> = {
  arbitrum: [
    "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", // USDT
    "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", // USDC.e
  ],
  base: ["0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca"], // USDbC
  bsc: ["0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d"], // USDC
  optimism: [
    "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58", // USDT
    "0x7f5c764cbc14f9669b88837ca1490cca17c31607", // USDC.e
  ],
  polygon: [
    "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", // USDT
    "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", // USDC.e
  ],
};

export function compromisedSpendersOn(chainKey: EvmChainKey): CompromisedSpender[] {
  return COMPROMISED_SPENDERS.filter(
    (item) => item.exploitedOn.includes(chainKey) || item.alsoDeployedOn.includes(chainKey)
  );
}

/**
 * Matches a listed contract on any network. Wallet requests can arrive without a
 * network, or from one SolShield does not cover, and the address alone identifies it.
 */
export function findCompromisedContract(address?: string | null): CompromisedSpender | null {
  const target = address?.trim().toLowerCase();
  return COMPROMISED_SPENDERS.find((item) => item.address === target) ?? null;
}

/** True when the contract has the exploited flaw but no theft through it was reported. */
export function hasFlawOnly(item: { exploitedOn: readonly string[] }): boolean {
  return item.exploitedOn.length === 0;
}

/** "Butter Network Router V3.0 was exploited on Dec 24, 2026." */
export function describeCompromise(item: CompromisedSpender): string {
  const day = new Date(item.reportedOn).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  return hasFlawOnly(item)
    ? `${item.label} has a flaw that was exploited on ${day}, according to its team.`
    : `${item.label} was exploited on ${day}.`;
}

export function findCompromisedSpender(
  address: string,
  chainKey: EvmChainKey
): CompromisedSpender | null {
  const target = address.trim().toLowerCase();
  return compromisedSpendersOn(chainKey).find((item) => item.address === target) ?? null;
}
