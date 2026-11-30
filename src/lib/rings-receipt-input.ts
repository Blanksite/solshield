import bs58 from "bs58";

export function mainnetSignature(input: string): string | null {
  let value = input.trim();
  if (value.length > 512) return null;
  if (value.startsWith("https://")) {
    try {
      const url = new URL(value);
      if (!["explorer.solana.com", "solscan.io", "orbmarkets.io"].includes(url.host) ||
          url.username || url.password || url.searchParams.has("customUrl") ||
          url.searchParams.getAll("cluster").some(cluster => cluster !== "mainnet-beta" && cluster !== "mainnet")) return null;
      const path = /^\/tx\/([^/]+)\/?$/.exec(url.pathname);
      if (!path) return null;
      value = path[1];
    } catch { return null; }
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value)) return null;
  return bs58.decode(value).length === 64 ? value : null;
}
