export interface ChartNetwork {
  gecko: string;
  dex: string;
}

const networks: [ChartNetwork, string[]][] = [
  [{ gecko: "eth", dex: "ethereum" }, ["eth", "ethereum", "ethereum mainnet", "erc20", "1"]],
  [{ gecko: "base", dex: "base" }, ["base", "base mainnet", "base l2", "8453"]],
  [{ gecko: "bsc", dex: "bsc" }, ["bsc", "bnb", "bnb chain", "bnb smart chain", "binance", "binance smart chain", "56"]],
  [{ gecko: "robinhood", dex: "robinhood" }, ["robinhood", "robinhood l2", "robinhood chain", "robinhood chain l2", "hood", "4663"]],
  [{ gecko: "arbitrum", dex: "arbitrum" }, ["arb", "arbitrum", "arbitrum one", "42161"]],
  [{ gecko: "polygon_pos", dex: "polygon" }, ["polygon", "polygon pos", "matic", "pol", "137"]],
  [{ gecko: "avax", dex: "avalanche" }, ["avax", "avalanche", "avalanche c chain", "43114"]],
  [{ gecko: "optimism", dex: "optimism" }, ["optimism", "op", "op mainnet", "10"]],
];

const byAlias = new Map(networks.flatMap(([network, aliases]) =>
  aliases.map(alias => [alias, network] as const)
));

export function getChartNetwork(network: string | null | undefined, chain: "solana" | "evm"): ChartNetwork | null {
  // Solana reports sometimes use a launchpad or exchange name as their network label.
  if (chain === "solana") return { gecko: "solana", dex: "solana" };
  const label = (network ?? "").trim().toLowerCase().replace(/[-_\s]+/g, " ")
    .replace(/ (?:network|mainnet)$/, "");
  return byAlias.get(label) ?? null;
}
