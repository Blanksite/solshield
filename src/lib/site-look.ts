import { publicClaimUrl } from "./airdrop-action";
import { decodeHtmlEntities } from "./buildcheck/input-parser";
import { fetchPublicHttpUrl, readPublicBody } from "./buildcheck/url-safety";
import { lookupDomainAge, toRegistrableDomain } from "./domain-age";
import { evaluateDomainSafety, isDomainMatch } from "./domain-guard";
import { isReportedScam } from "./scam-lists";
import { cleanFacts, type LinkFacts, type SiteAsk } from "./wallet-terminal";

/** Places where anyone can put a page or post. The age of the address says nothing about who made it. */
const SHARED_HOSTS = ("vercel.app netlify.app pages.dev workers.dev github.io gitlab.io web.app firebaseapp.com herokuapp.com onrender.com surge.sh " +
  "framer.app framer.website webflow.io wixsite.com wixstudio.com carrd.co gitbook.io notion.site notion.so blogspot.com wordpress.com weebly.com square.site " +
  "replit.app repl.co lovable.app bolt.host fly.dev railway.app azurewebsites.net amazonaws.com cloudfront.net r2.dev ipfs.io dweb.link glitch.me myshopify.com " +
  "godaddysites.com mystrikingly.com sites.google.com docs.google.com drive.google.com storage.googleapis.com forms.gle x.com twitter.com t.me telegram.me discord.gg discord.com medium.com substack.com linktr.ee " +
  "youtube.com instagram.com facebook.com tiktok.com reddit.com github.com").split(" ");

/** Names that fake sites borrow most, with the addresses that really belong to them. */
const NAMES: [name: string, ...domains: string[]][] = [
  ["MetaMask", "metamask.io"], ["Uniswap", "uniswap.org"], ["PancakeSwap", "pancakeswap.finance"], ["OpenSea", "opensea.io"], ["Etherscan", "etherscan.io"],
  ["Binance", "binance.com", "binance.us", "binance.org", "binance.vision", "bnbchain.org"], ["Coinbase", "coinbase.com", "base.org"], ["Kraken", "kraken.com"],
  ["OKX", "okx.com"], ["Bybit", "bybit.com"], ["KuCoin", "kucoin.com"], ["Indodax", "indodax.com"], ["Tokocrypto", "tokocrypto.com"],
  ["Ledger", "ledger.com"], ["Trezor", "trezor.io"], ["Trust Wallet", "trustwallet.com"], ["Rabby", "rabby.io"], ["Exodus", "exodus.com", "exodus.io"],
  ["WalletConnect", "walletconnect.com", "walletconnect.org", "walletconnect.network"], ["CoinGecko", "coingecko.com"], ["CoinMarketCap", "coinmarketcap.com"],
  ["Aave", "aave.com"], ["Lido", "lido.fi"], ["Hyperliquid", "hyperliquid.xyz", "hyperfoundation.org"], ["Polymarket", "polymarket.com"], ["1inch", "1inch.io", "1inch.com"],
  ["Arbitrum", "arbitrum.io", "arbitrum.foundation"], ["LayerZero", "layerzero.network", "layerzero.foundation"], ["EigenLayer", "eigenlayer.xyz"], ["Revoke.cash", "revoke.cash"],
  ["PayPal", "paypal.com", "paypal.me"], ["WhatsApp", "whatsapp.com", "whatsapp.net"], ["Telegram", "telegram.org", "telegram.me", "t.me"], ["Netflix", "netflix.com"],
];

/** Pages that anyone can fill are left out, so a link to t.me is never "Telegram". */
export function officialName(hostname: string): string | null {
  if (SHARED_HOSTS.some(host => isDomainMatch(hostname, host)) || isDomainMatch(hostname, "paypal.me")) return null;
  return NAMES.find(([, ...domains]) => domains.some(domain => isDomainMatch(hostname, domain)))?.[0] ?? null;
}

/** Short names have to stand on their own, so that "lido" doesn't match "solidoffice". */
export function borrowedName(hostname: string): string | null {
  const labels = hostname.split("."), parts = labels.slice(0, -1).flatMap(part => [part, ...part.split("-")]);
  if (NAMES.some(([, ...domains]) => domains.some(domain => isDomainMatch(hostname, domain)))) return null;
  return NAMES.find(([name]) => {
    const word = name.toLowerCase().replace(/[^a-z0-9]/g, "");
    return word.length >= 7 ? parts.some(part => part.replace(/-/g, "").includes(word)) : parts.includes(word);
  })?.[0] ?? null;
}

const PHRASE = /(?:enter|type|import|paste|input|submit|provide|write|fill in|restore (?:with|from|using)|masukkan|ketik|tempel|voer|plak|saisissez|entrez)\b[^.!?]{0,60}?\b(?:(?:seed|recovery|secret|mnemonic|backup)\s+(?:recovery\s+)?(?:phrase|words?)|private key|frasa (?:pemulihan|rahasia)|herstelzin|phrase (?:de récupération|secrète))\b/gi;
const REFUSAL = /\b(?:never|don['’]?t|do not|won['’]?t|will not|not ask|no one|nobody|without|jangan|tidak|nooit|niet|jamais)\b/i;
const WALLET = /\bconnect (?:your |a |my |to )?(?:crypto )?wallet\b|\bwallet ?connect\b|\b(?:hubungkan|sambungkan) (?:wallet|dompet)\b|\bverbind (?:je |uw )?wallet\b|\bconnecte[rz]? (?:votre |un )?(?:wallet|portefeuille)\b/i;
const CLAIM = /\bclaim (?:your|my|the|free|now|here|airdrop|rewards?|tokens?|bonus)\b[^.!?]{0,40}|\b(?:airdrop|presale) (?:is )?(?:now )?(?:live|open)\b|\bfree (?:mint|airdrop|tokens?|usdt|crypto)\b|\b(?:klaim|ambil) (?:airdrop|hadiah|bonus|token)\b/i;

/** What the page asks a visitor to do. Rules decide this, so a page can't talk its way out of it. */
export function findAsks(text: string, hasField: boolean): SiteAsk[] {
  const asks: SiteAsk[] = [];
  // "Never enter your recovery phrase" is advice. The same words next to a text field are a trap.
  if (hasField && [...text.matchAll(PHRASE)].some(match => !REFUSAL.test(text.slice(Math.max(0, match.index - 60), match.index) + match[0]))) asks.push("phrase");
  if (WALLET.test(text)) asks.push("wallet");
  if (CLAIM.test(text)) asks.push("claim");
  return asks;
}

interface PageCopy { url: string; title: string; about: string; text: string; asks: SiteAsk[] }

const attribute = (tag: string, name: string) => decodeHtmlEntities(tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find(value => value !== undefined) ?? "").trim();
const plainText = (html: string) => decodeHtmlEntities(html.replace(/<[^<>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Cuts out the parts nobody sees. Every step moves forward, so a page can't be built to make this slow. */
function visibleParts(html: string): { body: string; title: string } {
  const open = /<!--|<(script|style|noscript|svg|template|title)\b/gi;
  let body = "", title = "", at = 0;
  for (let match; (match = open.exec(html));) {
    body += html.slice(at, match.index) + " ";
    const close = match[1] ? new RegExp(`</${match[1]}`, "gi") : /-->/g;
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) return { body, title };
    if (!title && match[1]?.toLowerCase() === "title") title = plainText(html.slice(match.index, end.index));
    at = open.lastIndex = close.lastIndex;
  }
  return { body: body + html.slice(at), title };
}

export function readHtml(html: string, url: string): PageCopy {
  const { body, title } = visibleParts(html);
  const tags = (names: string) => [...body.matchAll(new RegExp(`<(?:${names})\\b[^<>]*>`, "gi"))].slice(0, 400).map(match => match[0]);
  const meta = tags("meta");
  const content = (...names: string[]) => meta.filter(tag => names.includes((attribute(tag, "name") || attribute(tag, "property")).toLowerCase()))
    .map(tag => attribute(tag, "content")).find(Boolean) ?? "";
  const text = plainText(body);
  const fields = tags("input|textarea").filter(tag => !/\btype\s*=\s*["']?(?:hidden|submit|checkbox|radio)/i.test(tag));
  const labels = [...fields, ...tags("button|a")].flatMap(tag => [attribute(tag, "placeholder"), attribute(tag, "aria-label")]).filter(Boolean);
  return {
    url, text, about: content("description", "og:description", "twitter:description"), title: title || content("og:title", "og:site_name"),
    asks: findAsks([text, ...labels].join(". "), fields.length > 0),
  };
}

async function readPage(url: string): Promise<PageCopy | null> {
  try {
    const { response, url: finalUrl } = await fetchPublicHttpUrl(url, {
      // Scam pages often show something harmless to visitors that don't look like a browser.
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.8",
      },
      signal: AbortSignal.timeout(8000), cache: "no-store",
    });
    const type = response.headers.get("content-type")?.toLowerCase() ?? "";
    const readable = response.ok && (!type || /text\/html|application\/xhtml\+xml/.test(type));
    if (!readable) await response.body?.cancel().catch(() => {});
    return readHtml(readable ? (await readPublicBody(response, 400_000, true)).toString("utf8") : "", finalUrl);
  } catch {
    return null;
  }
}

/** Many crypto sites are empty until their script runs. The BuildCheck browser can open those. */
let browsersOpen = 0;
async function readWithBrowser(url: string): Promise<PageCopy | null> {
  if (browsersOpen >= 2) return null;
  browsersOpen++;
  const work = (async () => {
    const { isBrowserConfigured, runLiveBrowserObservation } = await import("./buildcheck/browser-agent");
    if (!isBrowserConfigured()) return null;
    const stop = (await runLiveBrowserObservation({ initialUrls: [{ url, label: "Link" }], maxStops: 1 })).stops[0];
    if (!stop || (stop.statusCode ?? 200) >= 400) return null;
    return { url: stop.url, title: stop.title, about: "", text: stop.textExcerpt, asks: findAsks(stop.textExcerpt, true) };
  })().catch(() => null).finally(() => { browsersOpen--; });
  return Promise.race([work, new Promise<null>(resolve => setTimeout(resolve, 22_000, null))]);
}

/** Enough words to say what a page is about. A page with less is still loading, blocked or empty. */
const ENOUGH_TEXT = 200;
/** Scam sites rarely live this long. An older site with a similar name is its own site: tenor.com is no copy of Tensor. */
const ESTABLISHED_DAYS = 3 * 365;

export async function lookAtLink(raw: string, deps = { readPage, readWithBrowser, lookupDomainAge, isReportedScam }): Promise<LinkFacts> {
  /** What the address itself says: the name, the age, and whether anyone reported it. */
  const judge = async (url: URL) => {
    const { hostname, status, closestVerifiedBrand: brand, isPunycode } = evaluateDomainSafety(url.hostname), official = officialName(hostname);
    if (status === "VERIFIED" || official) return { host: hostname, status: "VERIFIED", brand: official ?? brand, reported: null, ageDays: null, sharedHost: null, usesName: null };
    const sharedHost = SHARED_HOSTS.find(host => isDomainMatch(hostname, host)) ?? null;
    const [reported, age] = await Promise.all([deps.isReportedScam(url), sharedHost ? null : deps.lookupDomainAge(toRegistrableDomain(hostname), 8000)]);
    const ageDays = age?.ageDays ?? null;
    const established = !reported && !isPunycode && ageDays !== null && ageDays >= ESTABLISHED_DAYS;
    return { host: hostname, reported, ageDays, sharedHost, usesName: borrowedName(hostname), ...(established ? { status: "UNVERIFIED", brand: null } : { status, brand }) };
  };

  const url = publicClaimUrl(raw);
  // A copy of a known project is never opened. Everything else is read while the other checks run, because nobody likes to wait.
  const early = ["TYPOSQUAT_CRITICAL", "VERIFIED"].includes(evaluateDomainSafety(url.hostname).status) || officialName(url.hostname) ? null : deps.readPage(url.href);
  early?.catch(() => {});
  const first = await judge(url);
  // A copy or a reported scam speaks for itself, and a project we know needs no introduction.
  if (first.reported || first.status === "TYPOSQUAT_CRITICAL" || first.status === "VERIFIED") return cleanFacts({ kind: "link", ...first }) as LinkFacts;

  let copy = await (early ?? deps.readPage(url.href));
  if (!copy || copy.text.length < ENOUGH_TEXT) {
    const live = await deps.readWithBrowser(url.href);
    if (live && live.text.length > (copy?.text.length ?? 0)) copy = { ...live, about: copy?.about ?? "", asks: [...new Set([...live.asks, ...copy?.asks ?? []])] };
  }
  const end = new URL(copy?.url ?? url.href);
  const moved = toRegistrableDomain(end.hostname) !== toRegistrableDomain(url.hostname);
  return cleanFacts({
    kind: "link", ...(moved ? await judge(end) : first), host: first.host, movedTo: moved ? end.hostname : null,
    asks: copy?.asks ?? [], page: copy && { title: copy.title, about: copy.about, text: copy.text },
    read: !copy?.text ? "none" : copy.text.length < ENOUGH_TEXT ? "some" : "page",
  }) as LinkFacts;
}
