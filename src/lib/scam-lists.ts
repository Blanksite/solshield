/**
 * Reported scam sites, from two independent lists: GoPlus Security, and MetaMask's eth-phishing-detect
 * (https://github.com/MetaMask/eth-phishing-detect). Neither gets anything about the person who asks.
 */
const METAMASK_LIST = "https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json";
const KEEP_MS = 6 * 60 * 60_000, RETRY_MS = 5 * 60_000;

let list: { until: number; entries: Promise<Set<string> | null> } | null = null;

function metamaskList(): Promise<Set<string> | null> {
  if (list && list.until > Date.now()) return list.entries;
  const entries = fetch(METAMASK_LIST, { signal: AbortSignal.timeout(8000), cache: "no-store" })
    .then(async response => {
      const blocked = response.ok ? (await response.json() as { blacklist?: unknown }).blacklist : null;
      return Array.isArray(blocked) && blocked.length ? new Set(blocked.filter((item): item is string => typeof item === "string")) : null;
    })
    .catch(() => null);
  const current = { until: Date.now() + KEEP_MS, entries };
  list = current;
  void entries.then(found => { if (!found) current.until = Date.now() + RETRY_MS; });
  return entries;
}

export function resetScamListForTests(): void { list = null; }

/** Entries are a hostname, or a hostname with a path for places like sites.google.com. */
export function listedIn(entries: ReadonlySet<string>, url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, ""), labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) if (entries.has(labels.slice(i).join("."))) return true;
  let path = host;
  for (const part of url.pathname.split("/").filter(Boolean).slice(0, 8)) if (entries.has(path += "/" + part)) return true;
  return false;
}

async function goPlus(url: URL): Promise<boolean | null> {
  try {
    // The part after "?" can hold something private, so it stays here.
    const response = await fetch("https://api.gopluslabs.io/api/v1/phishing_site?url=" + encodeURIComponent(url.origin + url.pathname),
      { signal: AbortSignal.timeout(5000), cache: "no-store" });
    const data = response.ok ? await response.json() as { code?: unknown; result?: { phishing_site?: unknown } } : null;
    const answer = data?.code === 1 ? data.result?.phishing_site : undefined;
    return answer === 1 || answer === "1" ? true : answer === 0 || answer === "0" ? false : null;
  } catch {
    return null;
  }
}

/** True when a list has this link, false when at least one list could be read and doesn't, null when none could be read. */
export async function isReportedScam(url: URL): Promise<boolean | null> {
  const [first, second] = await Promise.all([goPlus(url), metamaskList().then(entries => entries && listedIn(entries, url))]);
  return first || second ? true : first === null && second === null ? null : false;
}
