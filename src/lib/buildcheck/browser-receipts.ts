import type {
  BrowserInteractiveProbe,
  BrowserNavigationReceipt,
  BrowserResponseReceipt,
} from "./types";

const productRoutes = ["/app", "/dashboard", "/terminal", "/stake", "/staking", "/markets", "/swap", "/explore"];
// Keep common route names and mask path parameters, even in already public URLs.
const routeWords = new Set(["api", "v1", "v2", "v3", "app", "dashboard", "terminal", "stake", "staking",
  "markets", "swap", "explore", "docs", "graphql", "rpc", "status", "health", "config", "stats", "tokens",
  "pools", "positions", "trade", "trades", "pairs", "price", "prices", "balance", "balances", "info", "activity", "feed"]);
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
const requestMethod = (value: string): BrowserResponseReceipt["method"] => methods.find(method => value === method) ?? "OTHER";

export function browserReceiptUrl(input: unknown): string | undefined {
  if (typeof input !== "string" || input.length > 2048) return;
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol)) return;
    const path = url.pathname.split("/").filter(Boolean).slice(0, 12)
      .map(segment => routeWords.has(segment.toLowerCase()) ? segment.toLowerCase() : ":value");
    return url.origin + (path.length ? "/" + path.join("/") : "/");
  } catch { return; }
}

export function selectPublicProductLink(pageUrl: string, observedLinks: string[]) {
  try {
    const page = new URL(pageUrl);
    if (!["https:", "http:"].includes(page.protocol) || page.pathname !== "/" || page.search || page.hash) return;
    const host = page.hostname.toLowerCase().replace(/^www\./, "");
    if (["x.com", "twitter.com", "github.com", "dexscreener.com", "geckoterminal.com", "solscan.io"].includes(host)) return;
    const candidates = new Map<string, string>();
    for (const href of observedLinks.slice(0, 80)) {
      try {
        const url = new URL(href, page);
        if (url.origin !== page.origin || url.username || url.password || url.search || url.hash) continue;
        const route = url.pathname.replace(/\/$/, "");
        if (productRoutes.includes(route)) candidates.set(route, url.href);
      } catch { continue; }
    }
    return productRoutes.map(route => candidates.get(route)).find(Boolean);
  } catch { return; }
}

export function browserResponseReceipt(request: { url: string; method: string; status: number; contentType: string },
  pageUrl: string): BrowserResponseReceipt | undefined {
  const endpoint = browserReceiptUrl(request.url);
  if (!endpoint || !Number.isInteger(request.status) || request.status < 100 || request.status > 599) return;
  const url = new URL(endpoint);
  const page = new URL(pageUrl);
  const origin = url.origin === page.origin ? "same-origin"
    : url.hostname.endsWith("." + page.hostname.replace(/^www\./, "")) ? "subdomain" : "other";
  const method = requestMethod(request.method);
  return { endpoint, method, status: request.status, json: /(?:application\/json|\+json)(?:[\s;]|$)/i.test(request.contentType), origin };
}

export function publicBrowserNavigationLog(log: BrowserNavigationReceipt[] | undefined): BrowserNavigationReceipt[] | undefined {
  if (!Array.isArray(log)) return;
  return log.slice(0, 8).flatMap(row => {
    const target = browserReceiptUrl(row?.target);
    if (!target || !["input", "linked-product", "repository", "linked-site"].includes(row.source) ||
        !["opened", "access-limited", "failed"].includes(row.outcome) ||
        !["chromium", "http"].includes(row.transport)) return [];
    const responses = Array.isArray(row.responses) ? row.responses.slice(0, 8).flatMap(response => {
      const endpoint = browserReceiptUrl(response?.endpoint);
      if (!endpoint || !Number.isInteger(response.status) || response.status < 100 || response.status > 599 ||
          !["same-origin", "subdomain", "other"].includes(response.origin)) return [];
      return [{ endpoint, status: response.status,
        method: requestMethod(response.method), json: response.json === true, origin: response.origin }];
    }) : [];
    return [{ target, destination: browserReceiptUrl(row.destination), source: row.source,
      transport: row.transport, outcome: row.outcome,
      status: typeof row.status === "number" && Number.isInteger(row.status) && row.status >= 100 && row.status <= 599 ? row.status : undefined,
      durationMs: Number.isFinite(row.durationMs) ? Math.max(0, Math.min(60_000, Math.round(row.durationMs))) : 0,
      responses }];
  });
}

export interface SafeInteractiveCtaCandidate {
  index: number;
  label: string;
  kind: "button" | "link";
  href?: string | null;
}

const SAFE_CTA_ALLOW_RE =
  /^(?:launch(?:\s+app)?|open\s+app|enter\s+app|try\s+(?:demo|now|app)|live\s+demo|view\s+demo|explore(?:\s+\w+)?|dashboard|terminal|docs|documentation|whitepaper|markets|pools|stats|analytics|overview|features|how\s+it\s+works)$/i;

const UNSAFE_CTA_DENY_RE =
  /\b(connect|wallet|phantom|solflare|metamask|sign|login|log\s*in|sign\s*in|sign\s*up|register|buy|sell|swap|claim|airdrop|approve|mint|stake|unstake|deposit|withdraw|download|install|authorize|confirm|submit|delete|logout|log\s*out|pay|checkout|transfer|bridge|send|trade)\b/i;

const EXCLUDED_PROBE_HOSTS = new Set([
  "x.com",
  "twitter.com",
  "github.com",
  "dexscreener.com",
  "geckoterminal.com",
  "solscan.io",
]);

/**
 * Selects at most one strictly read-only, same-origin interactive CTA candidate
 * (e.g., "Launch App", "Live Demo", "Dashboard") while unconditionally rejecting
 * any wallet, signing, auth, financial, or download trigger.
 */
export function selectSafeInteractiveCta(
  pageUrl: string,
  candidates: SafeInteractiveCtaCandidate[]
): SafeInteractiveCtaCandidate | undefined {
  let page: URL;
  try {
    page = new URL(pageUrl);
    if (!["https:", "http:"].includes(page.protocol)) return undefined;
    const host = page.hostname.toLowerCase().replace(/^www\./, "");
    if (EXCLUDED_PROBE_HOSTS.has(host)) return undefined;
  } catch {
    return undefined;
  }

  for (const cand of candidates.slice(0, 40)) {
    const cleanLabel = (cand.label || "").replace(/\s+/g, " ").trim();
    if (!cleanLabel || cleanLabel.length > 40) continue;
    if (UNSAFE_CTA_DENY_RE.test(cleanLabel)) continue;
    if (!SAFE_CTA_ALLOW_RE.test(cleanLabel)) continue;

    if (cand.href) {
      try {
        const resolved = new URL(cand.href, page);
        if (
          resolved.origin !== page.origin ||
          resolved.username ||
          resolved.password ||
          resolved.search ||
          resolved.hash ||
          UNSAFE_CTA_DENY_RE.test(resolved.pathname)
        ) {
          continue;
        }
      } catch {
        continue;
      }
    }

    return {
      ...cand,
      label: cleanLabel,
    };
  }
  return undefined;
}

export function publicInteractiveProbes(
  probes: BrowserInteractiveProbe[] | undefined
): BrowserInteractiveProbe[] | undefined {
  if (!Array.isArray(probes) || probes.length === 0) return undefined;
  const cleaned = probes.slice(0, 3).flatMap((probe) => {
    const beforeUrl = browserReceiptUrl(probe?.beforeUrl);
    const afterUrl = browserReceiptUrl(probe?.afterUrl);
    if (
      !beforeUrl ||
      !afterUrl ||
      !["button", "link"].includes(probe.kind) ||
      !["navigated", "ui-updated", "no-effect", "blocked"].includes(probe.outcome)
    ) {
      return [];
    }
    return [
      {
        label: String(probe.label || "").replace(/\s+/g, " ").trim().slice(0, 48),
        kind: probe.kind,
        beforeUrl,
        afterUrl,
        urlChanged: Boolean(probe.urlChanged),
        newXhrCount: Math.max(0, Math.min(500, Math.round(Number(probe.newXhrCount) || 0))),
        domDeltaChars: Math.max(-50_000, Math.min(50_000, Math.round(Number(probe.domDeltaChars) || 0))),
        outcome: probe.outcome,
      },
    ];
  });
  return cleaned.length > 0 ? cleaned : undefined;
}
