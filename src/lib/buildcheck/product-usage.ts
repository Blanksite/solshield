import { finalizedMainnetRpc } from "../rings-receipt";
import type { BrowserRunSummary, GitHubForensicReport, ProductUsage } from "./types";

/**
 * Public signs that people really use what a project made: package downloads, app downloads
 * and transactions on its Solana program. Only things that name this exact repository count,
 * because anyone can mention a popular package or somebody else's program.
 */

type Json = Record<string, unknown>;
type Read = (url: string) => Promise<{ json: () => unknown; text: string } | null>;
type Rpc = (method: string, params: unknown[], signal?: AbortSignal) => Promise<{ result?: unknown; error?: unknown }>;

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isObject) : [];
const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

/** Programs that thousands of projects call. Their traffic says nothing about one project. */
const SHARED_PROGRAMS = /^(?:1{32}|Token|AToken|Compute|Memo|Sysvar|Stake1|Vote1|BPFLoader|metaqbx|JUP|675k|whir|CAMM|LBUZ|cpamd|6EF8|pAMMB|Ed255|KeccakS|Secp256)/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function repositoryOf(value: unknown): string | null {
  const text = typeof value === "string" ? value : isObject(value) && typeof value.url === "string" ? value.url : "";
  const match = text.match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/i);
  return match ? (match[1] + "/" + match[2]).toLowerCase() : null;
}

/** Program addresses that the repository's own Anchor settings give for mainnet. */
export function anchorPrograms(toml: string): string[] {
  const section = toml.split(/^\s*\[/m).find(part => /^programs\.mainnet(?:-beta)?\]/.test(part));
  if (!section) return [];
  return [...section.matchAll(/^\s*[\w-]+\s*=\s*(?:"([^"]+)"|\{[^}]*address\s*=\s*"([^"]+)")/gm)]
    .map(match => match[1] ?? match[2]).filter(address => SOLANA_ADDRESS.test(address) && !SHARED_PROGRAMS.test(address)).slice(0, 3);
}

async function readPublic(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    headers: { "User-Agent": "SolShield-BuildCheck/1.0 (+https://sol-shield.xyz)" },
    signal, cache: "no-store", redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const text = (await response.text()).slice(0, 2_000_000);
  return { text, json: () => JSON.parse(text) as unknown };
}

const largest = <T extends { downloads: number }>(rows: T[]) => rows.filter(row => row.downloads > 0).sort((left, right) => right.downloads - left.downloads)[0];

async function npmDownloads(repo: string, read: Read): Promise<ProductUsage["package"]> {
  const [owner, name] = repo.split("/");
  const pages = await Promise.all([...new Set([owner, name])].map(term => read("https://registry.npmjs.org/-/v1/search?size=40&text=" + encodeURIComponent(term)).catch(() => null)));
  const rows = pages.flatMap(page => page ? list((page.json() as Json).objects) : []).flatMap(row => {
    const info = isObject(row.package) ? row.package : {};
    const links = isObject(info.links) ? info.links : {};
    if (typeof info.name !== "string" || repositoryOf(links.repository) !== repo) return [];
    return [{ registry: "npm" as const, name: info.name, downloads: count(isObject(row.downloads) ? row.downloads.weekly : 0), period: "week" as const, url: "https://www.npmjs.com/package/" + info.name }];
  });
  return largest(rows);
}

async function crateDownloads(repo: string, read: Read): Promise<ProductUsage["package"]> {
  const page = await read("https://crates.io/api/v1/crates?per_page=30&q=" + encodeURIComponent(repo.split("/")[1]));
  const rows = page ? list((page.json() as Json).crates).flatMap(row => typeof row.id === "string" && repositoryOf(row.repository) === repo
    ? [{ registry: "crates.io" as const, name: row.id, downloads: count(row.recent_downloads), period: "90 days" as const, url: "https://crates.io/crates/" + row.id }] : []) : [];
  return largest(rows);
}

async function pythonDownloads(repo: string, read: Read): Promise<ProductUsage["package"]> {
  const name = repo.split("/")[1].replace(/[^\w.-]/g, "");
  const page = await read("https://pypi.org/pypi/" + encodeURIComponent(name) + "/json");
  const info = page ? (page.json() as Json).info : null;
  if (!isObject(info) || typeof info.name !== "string") return;
  const links = [info.home_page, info.package_url, ...(isObject(info.project_urls) ? Object.values(info.project_urls) : [])];
  if (!links.some(link => repositoryOf(link) === repo)) return;
  const stats = await read("https://pypistats.org/api/packages/" + encodeURIComponent(info.name.toLowerCase()) + "/recent");
  const data = stats ? (stats.json() as Json).data : null;
  const downloads = count(isObject(data) ? data.last_week : 0);
  return downloads ? { registry: "PyPI", name: info.name, downloads, period: "week", url: "https://pypi.org/project/" + info.name + "/" } : undefined;
}

async function appDownloads(repo: string, read: Read): Promise<ProductUsage["app"]> {
  const page = await read("https://api.github.com/repos/" + repo + "/releases?per_page=10");
  if (!page) return;
  const downloads = list(page.json()).flatMap(release => list(release.assets))
    // Checksums and update files are fetched by machines.
    .filter(asset => typeof asset.name === "string" && /\.(?:exe|msi|dmg|pkg|deb|rpm|appimage|apk|zip|tgz|tar\.gz|whl|vsix|crx)$/i.test(asset.name))
    .reduce((sum, asset) => sum + count(asset.download_count), 0);
  return downloads ? { downloads, url: "https://github.com/" + repo + "/releases" } : undefined;
}

async function programUse(addresses: string[], rpc: Rpc, now: number, signal: AbortSignal): Promise<ProductUsage["program"]> {
  if (!addresses.length) return;
  const accounts = (await rpc("getMultipleAccounts", [addresses, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }], signal)).result;
  const rows = isObject(accounts) && Array.isArray(accounts.value) ? accounts.value : [];
  const programs = addresses.filter((_, index) => isObject(rows[index]) && rows[index].executable === true);
  const used = await Promise.all(programs.map(async address => {
    const history = list((await rpc("getSignaturesForAddress", [address, { limit: 1_000 }], signal)).result).filter(row => row.err === null && typeof row.blockTime === "number");
    if (!history.length) return null;
    const dayAgo = now / 1000 - 86_400;
    const today = history.filter(row => (row.blockTime as number) >= dayAgo).length;
    return { address, lastUsedAt: new Date((history[0].blockTime as number) * 1000).toISOString(), dayCount: today, capped: today === history.length && history.length >= 900, url: "https://solscan.io/account/" + address };
  }));
  return used.filter(row => row !== null).sort((left, right) => right.dayCount - left.dayCount || right.lastUsedAt.localeCompare(left.lastUsedAt))[0];
}

export async function collectProductUsage(
  github: GitHubForensicReport | null | undefined,
  browser: Pick<BrowserRunSummary, "stops"> | undefined,
  options: { timeoutMs?: number; read?: Read; rpc?: Rpc; now?: number } = {},
): Promise<ProductUsage | undefined> {
  const repo = github?.exists && !github.isFork ? github.fullName.toLowerCase() : null;
  const signal = AbortSignal.timeout(Math.max(500, options.timeoutMs ?? 7_000));
  const read: Read = options.read ?? (url => readPublic(url, signal));
  const rpc = options.rpc ?? finalizedMainnetRpc;
  const files = new Set((github?.topLevelFiles ?? []).map(file => file.toLowerCase()));
  // An empty list means GitHub did not tell us, not that the files are missing.
  const has = (...names: string[]) => !files.size || names.some(name => files.has(name));
  const attempt = async <T>(when: boolean, work: () => Promise<T | undefined>) => when ? work().catch(() => undefined) : undefined;

  const [npm, crate, python, app, program] = await Promise.all([
    attempt(Boolean(repo) && has("package.json"), () => npmDownloads(repo!, read)),
    attempt(Boolean(repo) && has("cargo.toml"), () => crateDownloads(repo!, read)),
    attempt(Boolean(repo) && has("pyproject.toml", "setup.py"), () => pythonDownloads(repo!, read)),
    attempt(Boolean(repo), () => appDownloads(repo!, read)),
    attempt(true, async () => {
      const named = (browser?.stops ?? []).flatMap(stop => stop.stakingProgramIds ?? []).filter(address => !SHARED_PROGRAMS.test(address));
      const settings = repo && has("anchor.toml") ? await read("https://raw.githubusercontent.com/" + github!.fullName + "/HEAD/Anchor.toml").catch(() => null) : null;
      return programUse([...new Set([...named, ...anchorPrograms(settings?.text ?? "")])].slice(0, 3), rpc, options.now ?? Date.now(), signal);
    }),
  ]);
  const weekly = (row: NonNullable<ProductUsage["package"]>) => row.period === "week" ? row.downloads : row.downloads / 13;
  const best = [npm, crate, python].filter(row => row !== undefined).sort((left, right) => weekly(right) - weekly(left))[0];
  if (!best && !app && !program) return;
  return { checkedAt: new Date(options.now ?? Date.now()).toISOString(), ...(best ? { package: best } : {}), ...(app ? { app } : {}), ...(program ? { program } : {}) };
}
