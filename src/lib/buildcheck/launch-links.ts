import bs58 from "bs58";
import type { ContractOrigin } from "./types";

// Accept only the field identifying the token on the launcher's own token page.
export function launchPageMint(url: URL): string | undefined {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!["pump.fun", "raydium.io", "ponsfamily.com"].includes(host)) return undefined;
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
  if (url.pathname === "/" && !url.search) return undefined;
  if (host === "ponsfamily.com") return url.pathname.match(/^\/launchpad\/(0x[\da-f]{40})\/?$/i)?.[1].toLowerCase() || "";
  const mint = host === "pump.fun" ? url.pathname.match(/^\/coin\/([a-z\d]+)\/?$/i)?.[1]
    : /^\/launchpad\/token\/?$/.test(url.pathname) && url.searchParams.getAll("mint").length === 1
      ? url.searchParams.get("mint") : null;
  return mint && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) && bs58.decode(mint).length === 32 ? mint : "";
}

export function venueForInput(input: string, address: string): ContractOrigin["venue"] {
  for (const link of input.match(/(?:https?:\/\/|\b(?:www\.)?(?:pump\.fun|raydium\.io|ponsfamily\.com)\/)[^\s<>"']+/gi) ?? []) {
    try {
      const url = new URL(/^https?:/i.test(link) ? link : "https://" + link);
      const found = launchPageMint(url);
      if (found && found === (found.startsWith("0x") ? address.toLowerCase() : address)) {
        const host = url.hostname.toLowerCase().replace(/^www\./, "");
        return host === "raydium.io" ? "Raydium" : host === "pump.fun" ? "Pump.fun" : "Pons";
      }
    } catch { /* Incomplete link in post text. */ }
  }
}
