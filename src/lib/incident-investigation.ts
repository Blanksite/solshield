import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { validBase58 } from "./solana-incident";
import { finalizedMainnetRpc } from "./rings-receipt";
import type { IncidentNetwork } from "./wallet-incident";
import patt from "../app/wallet-incident/patt-case.json";
import { incidentPublicFetch } from "./incident-public-http";

export type Lead = { network: IncidentNetwork; signature: string; origin: "provided" | "history"; time?: number };
export type Investigation = { post: string | null; savedCase?: string; addresses: string[]; leads: Lead[]; notes: string[]; needsNetwork: boolean };
type HistoryItem = { network: IncidentNetwork; signature: string; time: number; other?: string };
export const historyChainIds: Record<EvmChainKey, string> = {
  ethereum: "eth", base: "base", arbitrum: "arb", optimism: "op", bsc: "bsc", polygon: "matic", robinhood: "hood",
};
const explorers = new Map(Object.values(EVM_CHAINS).map(chain => [new URL(chain.explorerUrl).hostname, chain.key]));
const postHosts = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const addressPattern = /^0x[0-9a-f]{40}$/i;
const hashPattern = /^0x[0-9a-f]{64}$/i;
const windowSeconds = 7 * 86400;
const maxLeads = 6;
function normal(value: string) { return value.startsWith("0x") ? value.toLowerCase() : value; }

function httpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}
function postId(url: URL | null) {
  return url && postHosts.has(url.hostname) && /^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status\/(\d{10,20})\/?$/.exec(url.pathname)?.[1] || null;
}
function explorerHint(raw: string): { value: string; network: IncidentNetwork } | null {
  const url = httpUrl(raw);
  if (!url) return null;
  const network = explorers.get(url.hostname) ?? (["explorer.solana.com", "solscan.io"].includes(url.hostname) ? "solana" : null);
  const value = /^\/(?:tx|address|account)\/([A-Za-z0-9]+)\/?$/.exec(url.pathname)?.[1];
  if (!network || !value || (url.searchParams.has("cluster") && url.searchParams.get("cluster") !== "mainnet-beta")) return null;
  if (network === "solana" ? !validBase58(value, 32) && !validBase58(value, 64) : !hashPattern.test(value) && !addressPattern.test(value)) return null;
  return { value: normal(value), network };
}
function identifiers(text: string) {
  const hints = new Map<string, IncidentNetwork>();
  const plain = text.replace(/https?:\/\/[^\s<>"']+/gi, raw => {
    const hint = explorerHint(raw.replace(/[.,;)\]]+$/, ""));
    if (!hint) return " ";
    hints.set(hint.value, hint.network);
    return " " + hint.value + " ";
  });
  const words = plain.match(/[A-Za-z0-9_]+/g) ?? [];
  const ids = [...new Set(words.filter(w => addressPattern.test(w) || hashPattern.test(w) || validBase58(w, 32) || validBase58(w, 64)).map(normal))];
  return { ids, hints };
}
async function publicJson(url: URL, token?: string) {
  const response = await incidentPublicFetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5500),
    ...(token ? { headers: { Authorization: "Bearer " + token } } : {}) });
  if (!response.ok) throw new Error("Public source unavailable.");
  return response.json();
}
async function readPost(id: string): Promise<string> {
  const token = process.env.X_BEARER_TOKEN?.trim();
  if (token) {
    try {
      const url = new URL("https://api.x.com/2/tweets/" + id);
      url.searchParams.set("tweet.fields", "text,note_tweet,entities");
      const { data } = await publicJson(url, token);
      const post = data?.note_tweet?.text ? data.note_tweet : data;
      if (data?.id === id && typeof post?.text === "string") {
        const urls = (post.entities?.urls ?? []).slice(0, 15).map((item: { expanded_url?: string }) => item.expanded_url ?? "");
        return [post.text, ...urls].join("\n").slice(0, 30000);
      }
    } catch { /* Try the public representation of the same status. */ }
  }
  try {
    const { tweet } = await publicJson(new URL("https://api.fxtwitter.com/status/" + id));
    if (String(tweet?.id) === id && typeof tweet?.text === "string") return tweet.text.slice(0, 30000);
  } catch { /* Try the X public embed for this same post ID. */ }
  const embedUrl = new URL("https://publish.twitter.com/oembed");
  embedUrl.searchParams.set("url", "https://twitter.com/i/web/status/" + id);
  embedUrl.searchParams.set("omit_script", "true");
  const embed = await publicJson(embedUrl);
  const paragraph = typeof embed?.html === "string" && /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(embed.html)?.[1];
  if (!paragraph) throw new Error("Post unavailable.");
  return paragraph.slice(0, 30000).replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&");
}

async function history(address: string, chain: EvmChainKey | null, cutoff: number | null) {
  const items: HistoryItem[] = [];
  let unsupported = false;
  if (!addressPattern.test(address)) {
    const data = await finalizedMainnetRpc("getSignaturesForAddress", [address, { commitment: "finalized", limit: 20 }]);
    if (data.error || !Array.isArray(data.result)) throw new Error("History unavailable.");
    for (const row of data.result.slice(0, 20)) {
      if (row && row.err === null && typeof row.signature === "string" && validBase58(row.signature, 64) && typeof row.blockTime === "number") {
        items.push({ network: "solana", signature: row.signature, time: row.blockTime });
      }
    }
  } else {
    const url = new URL("https://api.rabby.io/v1/user/history_list");
    url.searchParams.set("id", address);
    url.searchParams.set("page_count", "20");
    if (chain) url.searchParams.set("chain_id", historyChainIds[chain]);
    if (cutoff) url.searchParams.set("start_time", String(cutoff + 1));
    const body = await publicJson(url);
    if (!Array.isArray(body?.history_list)) throw new Error("History unavailable.");
    for (const row of body.history_list.slice(0, 20)) {
      if (row?.is_scam || row?.tx?.status === 0 || typeof row?.id !== "string" || !hashPattern.test(row.id) || typeof row.time_at !== "number") continue;
      if (cutoff && (row.time_at > cutoff || row.time_at < cutoff - windowSeconds)) continue;
      const network = (Object.keys(historyChainIds) as EvmChainKey[]).find(key => historyChainIds[key] === row.chain);
      if (!network) { unsupported = true; continue; }
      if (!chain || chain === network) items.push({ network, signature: normal(row.id), time: row.time_at, other: typeof row.other_addr === "string" ? normal(row.other_addr) : undefined });
    }
  }
  return { items, unsupported };
}

export async function discoverIncident(
  input: string, network: EvmChainKey | null, extra = "",
  sources = { post: readPost, history },
): Promise<Investigation> {
  const result: Investigation = { post: null, addresses: [], leads: [], notes: [], needsNetwork: false };
  const addNote = (note: string) => { if (!result.notes.includes(note)) result.notes.push(note); };
  const id = postId(httpUrl(input));
  let corpus = input;
  let cutoff: number | null = null;
  if (id) {
    result.post = "https://x.com/i/web/status/" + id;
    if (id === postId(httpUrl(patt.source))) result.savedCase = "/wallet-incident?example=patt";
    if (id === "2126714566562513263" || id === "2126625492183007344") result.savedCase = "/wallet-incident?example=mamahramonu";
    cutoff = Math.floor((Number(BigInt(id) >> 22n) + 1288834974657) / 1000);
    try { corpus = await sources.post(id); }
    catch { corpus = ""; }
    if (!identifiers(corpus).ids.length && id === postId(httpUrl(patt.source))) {
      corpus = [patt.wallet1, patt.wallet2, patt.recipient].join("\n");
      addNote("The live post returned no readable leads. These three addresses come from SolShield’s saved Patt case. Wallet history and receipts are checked again.");
    } else if (!corpus) {
      addNote(extra ? "The public post text could not be read. The investigation used the lead you supplied." : "The public post text could not be read. Add a public address or transaction hash below.");
    }
  } else if (!explorerHint(input) && ![addressPattern, hashPattern].some(r => r.test(input)) && !validBase58(input, 32) && !validBase58(input, 64)) {
    throw new TypeError("Enter a public X post link, wallet address, transaction hash or supported explorer link.");
  }
  if (extra && !explorerHint(extra) && !addressPattern.test(extra) && !hashPattern.test(extra) && !validBase58(extra, 32) && !validBase58(extra, 64)) {
    throw new TypeError("The extra lead must be a full public address, hash or supported explorer link.");
  }
  const { ids, hints } = identifiers(extra + "\n" + corpus);
  const addresses = ids.filter(value => addressPattern.test(value) || validBase58(value, 32));
  result.addresses = addresses.slice(0, 3);
  if (addresses.length > 3) addNote("Only the first three public addresses were checked.");
  for (const value of ids.filter(v => hashPattern.test(v) || validBase58(v, 64))) {
    const chain = hashPattern.test(value) ? hints.get(value) ?? network : "solana";
    if (chain) result.leads.push({ network: chain, signature: value, origin: "provided" });
    else result.needsNetwork = true;
  }
  if (result.needsNetwork) addNote("Choose the EVM network below to verify a hash that has no explorer link.");
  if (!ids.length) addNote("No full wallet address or transaction hash was found in the text. If the details are in an image or reply, add a public address or transaction hash below.");
  if (!result.leads.length && result.addresses.length) {
    const ranked = new Map<string, HistoryItem>();
    const outcomes = await Promise.allSettled(result.addresses.map(address => {
      const known = hints.get(address);
      return sources.history(address, known && known !== "solana" && known !== "tron" ? known : network, cutoff);
    }));
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") { addNote("A wallet history provider was unavailable. You can add a transaction hash directly."); continue; }
      if (outcome.value.unsupported) addNote("The history includes networks outside this agent’s receipt coverage.");
      for (const item of outcome.value.items) {
        if (cutoff && (item.time > cutoff || item.time < cutoff - windowSeconds)) continue;
        const key = item.network + "/" + item.signature;
        if (!ranked.has(key) || result.addresses.includes(item.other ?? "")) ranked.set(key, item);
      }
    }
    const score = (row: HistoryItem) => Number(result.addresses.includes(row.other ?? ""));
    const ordered = [...ranked.values()].sort((a, b) => score(b) - score(a) || b.time - a.time);
    const nowSeconds = Math.floor(Date.now() / 1000);
    result.leads = ordered.map(row => ({
      signature: row.signature, network: row.network, origin: "history",
      ...(Number.isSafeInteger(row.time) && row.time > 0 && row.time <= nowSeconds ? { time: row.time } : {}),
    }));
    addNote("History samples up to 20 entries per address. " + (cutoff ? "This search covers the seven days leading up to the post." : "This search starts with the latest activity."));
    if (!ordered.length && result.savedCase && !extra) {
      for (const row of patt.transfers) {
        const chain = (Object.keys(historyChainIds) as EvmChainKey[]).find(key => historyChainIds[key] === row.chain);
        if (chain && (!network || network === chain)) result.leads.push({ network: chain, signature: row.hash, origin: "history" });
      }
      if (result.leads.length) addNote("Live history returned no candidates. Candidate hashes came from the saved case and are submitted for a fresh receipt check.");
    }
    if (!result.leads.length) addNote(outcomes.every(o => o.status === "rejected")
      ? "Wallet history could not be checked. A transaction hash can be verified directly."
      : "No supported transaction was found in the available sample. Add a hash to check a specific receipt.");
  }
  if (result.leads.length > maxLeads) addNote("This search returns the first six transaction candidates.");
  result.leads = result.leads.slice(0, maxLeads);
  return result;
}
