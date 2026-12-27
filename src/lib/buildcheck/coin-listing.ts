import { EVM_CHAINS, type EvmChainKey } from "../evm-security";
import type { CoinListing } from "./types";

/**
 * CoinGecko reviews a coin before it lists the exact address next to the project's website.
 * Most small coins are not listed, so a missing listing says nothing against a coin.
 */
const GECKO = "https://api.geckoterminal.com/api/v2/networks/";
const MAX_BYTES = 120_000;

export async function fetchCoinListing(chainKey: string, address: string, fetcher: typeof fetch = fetch): Promise<CoinListing | null> {
  const network = chainKey === "solana" ? "solana" : EVM_CHAINS[chainKey as EvmChainKey]?.geckoNetwork;
  if (!network || !/^(?:0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(address)) return null;
  try {
    const response = await fetcher(GECKO + network + "/tokens/" + address + "/info", {
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(4_000), redirect: "error",
    });
    if (!response.ok) return null;
    const body = await response.text();
    if (body.length > MAX_BYTES) return null;
    return readCoinListing(JSON.parse(body), address);
  } catch {
    return null;
  }
}

export function readCoinListing(value: unknown, address: string): CoinListing | null {
  const row = (value as { data?: { attributes?: Record<string, unknown> } } | null)?.data?.attributes;
  const same = typeof row?.address === "string" && (address.startsWith("0x") ? row.address.toLowerCase() === address.toLowerCase() : row.address === address);
  if (!row || !same || typeof row.coingecko_coin_id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,99}$/.test(row.coingecko_coin_id)) return null;
  let site: string | null = null;
  try {
    const first = Array.isArray(row.websites) ? row.websites[0] : null;
    if (typeof first === "string" && /^https?:\/\//i.test(first)) site = new URL(first).hostname.toLowerCase().replace(/^www\./, "");
  } catch { /* A listing without a readable website still names the coin. */ }
  return {
    name: typeof row.name === "string" ? row.name.replace(/[^\p{L}\p{N}\s.$&()-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "",
    site,
    url: "https://www.coingecko.com/en/coins/" + row.coingecko_coin_id,
  };
}
