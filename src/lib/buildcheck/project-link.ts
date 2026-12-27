import type {
  BrowserRunSummary,
  BrowserStopCapture,
  DomainIntelReport,
  GitHubForensicReport,
  ProjectTokenLink,
  XPostIntelReport,
} from "./types";
import { parseXUrl } from "./input-parser";

/**
 * Anyone can attach a website or repository to a token they launch. These helpers
 * look for the reverse reference: the project's own page, README or official post
 * naming the token address.
 */

const MAX_ADDRESSES = 60;
/** A page naming more tokens than this is a directory, not one project's site. */
const DIRECTORY_ADDRESS_LIMIT = 25;

/** Hosts where each subdomain or path belongs to a different customer. */
const SHARED_HOSTS = [
  "vercel.app", "netlify.app", "github.io", "gitlab.io", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
  "framer.app", "framer.website", "framer.ai", "webflow.io", "wixsite.com", "carrd.co", "notion.site", "replit.app",
  "lovable.app", "surge.sh", "render.com", "onrender.com", "fly.dev", "railway.app", "herokuapp.com", "gitbook.io",
  "medium.com", "substack.com", "linktr.ee", "blogspot.com", "wordpress.com",
];

export function extractMentionedAddresses(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?<![A-Za-z0-9])0x[a-fA-F0-9]{40}(?![A-Za-z0-9])/g)) found.add(match[0].toLowerCase());
  for (const match of text.matchAll(/(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g)) {
    // Real addresses mix digits with both letter cases. Identifiers and hashes rarely do.
    if (/\d/.test(match[0]) && /[a-z]/.test(match[0]) && /[A-Z]/.test(match[0]) && new Set(match[0]).size >= 10) found.add(match[0]);
  }
  return [...found].slice(0, MAX_ADDRESSES);
}

export function extractLinkedHosts(text: string): string[] {
  const hosts = new Set<string>();
  for (const match of text.matchAll(/https?:\/\/[^\s"'<>)\]]+/gi)) {
    const host = hostOf(match[0]);
    if (host) hosts.add(host);
  }
  return [...hosts].slice(0, MAX_ADDRESSES);
}

export function hostOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : "https://" + value).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

const isSharedHost = (host: string) => SHARED_HOSTS.some(shared => host === shared || host.endsWith("." + shared));

export function sameProjectHost(left: string | null, right: string | null): boolean {
  if (!left || !right) return false;
  if (left === right) return !SHARED_HOSTS.includes(left);
  const [parent, child] = left.length < right.length ? [left, right] : [right, left];
  return child.endsWith("." + parent) && !isSharedHost(parent);
}

function sameAddress(left: string, right: string): boolean {
  return left.startsWith("0x") || right.startsWith("0x") ? left.toLowerCase() === right.toLowerCase() : left === right;
}

export function stopNamesToken(stop: BrowserStopCapture, address: string): boolean {
  // A URL such as /token/<address> makes any explorer or launchpad echo the address back.
  if (stop.url.toLowerCase().includes(address.toLowerCase())) return false;
  if ((stop.statusCode ?? 200) >= 400) return false;
  const all = stop.mentionedAddresses ?? [];
  if (all.length > DIRECTORY_ADDRESS_LIMIT) return false;
  return [...all, ...stop.outboundSolanaAddresses, ...(stop.outboundEvmAddresses ?? [])].some(found => sameAddress(found, address));
}

export function resolveProjectTokenLink(input: {
  address: string;
  browser: BrowserRunSummary;
  github: GitHubForensicReport | null;
  domain: DomainIntelReport | null;
  xPost: XPostIntelReport | null;
}): ProjectTokenLink | null {
  const { address, github } = input;
  const repo = github?.exists ? github : null;
  const siteHost = hostOf(input.domain?.hostname);
  if (!repo && !siteHost) return null;

  const stops = input.browser.stops;
  const siteStops = siteHost ? stops.filter(stop => sameProjectHost(hostOf(stop.url), siteHost) || hostOf(stop.url) === siteHost) : [];
  const repoPath = repo ? "/" + repo.fullName.toLowerCase() : null;
  const repoStops = repoPath ? stops.filter(stop => {
    if (hostOf(stop.url) !== "github.com") return false;
    return new URL(stop.url).pathname.toLowerCase().replace(/\/$/, "") === repoPath;
  }) : [];

  const siteNames = siteStops.find(stop => stopNamesToken(stop, address));
  const repoAddresses = repo?.mentionedAddresses ?? [];
  const repoNames = Boolean(repo) && (
    (repoAddresses.length <= DIRECTORY_ADDRESS_LIMIT && repoAddresses.some(found => sameAddress(found, address))) ||
    repoStops.some(stop => stopNamesToken(stop, address)));

  // A post counts only when the project's own site or repository links to that account.
  const handle = input.xPost?.handle?.toLowerCase();
  const postNames = Boolean(handle) && [...(input.xPost?.extractedSolanaAddresses ?? []), ...(input.xPost?.extractedEvmAddresses ?? [])]
    .some(found => sameAddress(found, address));
  const linksToHandle = (list: BrowserStopCapture[]) =>
    list.some(stop => stop.outboundX.some(url => parseXUrl(url)?.handle?.toLowerCase() === handle));

  const repoPointsToSite = Boolean(repo && siteHost) && (
    sameProjectHost(hostOf(repo?.homepage), siteHost) || (repo?.linkedHosts ?? []).some(host => sameProjectHost(host, siteHost)));

  let website = Boolean(siteNames) || (postNames && linksToHandle(siteStops));
  let repository = repoNames || (postNames && linksToHandle(repoStops));
  // The repository vouches for its own homepage, and a repository naming a confirmed site belongs to it.
  // A site linking to a repository proves nothing: anyone can link to a popular one.
  if (repository && repoPointsToSite) website = true;
  if (website && repoPointsToSite) repository = true;

  const link: ProjectTokenLink = {
    website: siteHost ? (website ? "confirmed" : "unconfirmed") : null,
    repository: repo ? (repository ? "confirmed" : "unconfirmed") : null,
    evidence: "",
  };
  const confirmed = [
    link.website === "confirmed" ? siteHost : null,
    link.repository === "confirmed" ? repo!.fullName : null,
  ].filter((name): name is string => Boolean(name));
  const open = [
    link.website === "unconfirmed" ? siteHost : null,
    link.repository === "unconfirmed" ? repo!.fullName : null,
  ].filter((name): name is string => Boolean(name));
  const names = (list: string[]) => list.join(" and ");
  link.evidence = !open.length
    ? `This token address appears in the project's own sources: ${names(confirmed)}.`
    : confirmed.length
      ? `${names(confirmed)} names this token address. ${names(open)} does not.`
      : `This scan did not find the token address on ${names(open)}. Anyone can attach these links to a token.`;
  const source = link.repository === "confirmed" && repo ? repo.url : siteNames?.url;
  if (source) link.sourceUrl = source;
  return link;
}

export const isLinkOpen = (link: ProjectTokenLink | null | undefined) =>
  Boolean(link) && link!.website !== "confirmed" && link!.repository !== "confirmed";

/**
 * Coins often list several pages. The front page says most about the project, so it goes
 * before documentation, manifestos and shops. Equal pages keep the order they were listed in.
 */
export function rankProjectSites(urls: string[]): string[] {
  const cost = (value: string) => {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      return (/^(?:docs?|help|blog|wiki|shop|store|status|forum|gitbook)\./.test(host) || /(?:gitbook\.io|medium\.com|notion\.site|linktr\.ee|farcaster\.xyz|warpcast\.com)$/.test(host) ? 2 : 0) +
        (url.pathname.replace(/\/$/, "") ? 1 : 0);
    } catch {
      return 9;
    }
  };
  return [...new Set(urls)].map((url, index) => ({ url, index, cost: cost(url) }))
    .sort((left, right) => left.cost - right.cost || left.index - right.index).map(row => row.url);
}

export interface CoinPageHint {
  address: string;
  symbol?: string | null;
  /** The project's own website. */
  site: string;
  /** Pages that the coin's own profile lists. */
  listed?: string[];
}

const COIN_PAGE_WORDS: RegExp[] = [
  /^(?:tokens?|tokenomics)$/,
  /^(?:coin|ca|contracts?|contract-address(?:es)?|addresses)$/,
  /^(?:buy|how-to-buy)$/,
  /^faqs?$/,
];
/** News pages mention many coins, and an account page needs a login. */
const NOT_A_COIN_PAGE = /^(?:blog|news|articles?|posts?|press|jobs|careers|login|sign-?in|auth|account|dashboard|api|cdn-cgi)$/;

/** Front pages rarely print the coin's address. The project's own page about the coin does, so it is worth one or two extra visits. */
export function coinPages(links: string[], coin: CoinPageHint, opened: string[]): string[] {
  const site = hostOf(coin.site);
  const symbol = coin.symbol?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const plain = (url: URL) => (url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/$/, "")).toLowerCase();
  const seen = new Set<string>();
  for (const value of opened) try { seen.add(plain(new URL(value))); } catch { /* Not a page. */ }
  const found: Array<{ url: string; rank: number }> = [];
  for (const value of [...(coin.listed ?? []), ...links]) {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
      if (!/^https?:$/.test(url.protocol) || url.username || !sameProjectHost(hostOf(url.href), site)) continue;
      const parts = url.pathname.toLowerCase().split("/").filter(Boolean).map(part => part.replace(/\.html?$/, ""));
      // The address in the link itself proves nothing: any explorer repeats it.
      if (!parts.length || parts.length > 4 || url.href.toLowerCase().includes(coin.address.toLowerCase()) || parts.some(part => NOT_A_COIN_PAGE.test(part))) continue;
      const word = COIN_PAGE_WORDS.findIndex(rule => parts.some(part => rule.test(part)));
      const rank = symbol.length >= 2 && parts.some(part => part.split(/[-_]/).includes(symbol)) ? 0 : word < 0 ? -1 : word + 1;
      if (rank < 0 || seen.has(plain(url))) continue;
      seen.add(plain(url));
      url.search = "";
      url.hash = "";
      found.push({ url: url.href, rank });
    } catch { /* Not a link. */ }
  }
  return found.map((row, index) => ({ ...row, index })).sort((left, right) => left.rank - right.rank || left.index - right.index).slice(0, 2).map(row => row.url);
}

/** Places that sell a coin. Their pages run fine whether the project behind it exists or not. Their front pages can be a project of their own. */
const COIN_VENUES =
  /(?:^|\.)(?:pump\.fun|daos\.fun|bonk\.fun|letsbonk\.fun|bags\.fm|believe\.app|moonshot\.(?:money|com|cc)|boop\.fun|four\.meme|clanker\.world|virtuals\.io|raydium\.io|jup\.ag|orca\.so|meteora\.ag)$/;
/** Charts, listings and social pages that anyone gets. */
const LISTING_SITES =
  /(?:^|\.)(?:dexscreener\.com|dextools\.io|geckoterminal\.com|birdeye\.so|solscan\.io|etherscan\.io|basescan\.org|coingecko\.com|coinmarketcap\.com|farcaster\.xyz|warpcast\.com|linktr\.ee|discord\.(?:gg|com)|t\.me|telegram\.me|tiktok\.com|instagram\.com|youtube\.com|reddit\.com|medium\.com)$/;

/** A page is the project's own only when it is no coin venue and its address does not carry the coin. */
export function isProjectOwnPage(value: string, coinAddress?: string | null): boolean {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    const host = url.hostname.toLowerCase();
    if (LISTING_SITES.test(host) || (COIN_VENUES.test(host) && url.pathname !== "/")) return false;
    return !coinAddress || !url.href.toLowerCase().includes(coinAddress.toLowerCase());
  } catch {
    return false;
  }
}
