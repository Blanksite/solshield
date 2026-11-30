import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import { isBlockedHostname, isPrivateOrReservedIp } from "./buildcheck/url-safety";
import { parseSafeBlinkActionUrl } from "./blink-inspector";

const MAX_JSON = 64 * 1024;
type JsonObject = Record<string, unknown>;

export function publicClaimUrl(raw: string): URL {
  const trimmed = raw.trim();
  const normalized = /^[\w-]+(?:\.[\w-]+)+(?:[/?#]|$)/i.test(trimmed) ? "https://" + trimmed : trimmed;
  let parsed: URL;
  try {
    parsed = parseSafeBlinkActionUrl(normalized);
  } catch { throw new Error("Enter a public HTTPS URL or a valid Solana Blink."); }
  if (parsed.port || isIP(parsed.hostname.replace(/^\[|\]$/g, "")) || !parsed.hostname.includes(".") || isBlockedHostname(parsed.hostname)) {
    throw new Error("Use a public HTTPS domain with the standard port.");
  }
  parsed.hash = "";
  return parsed;
}

// Pin TLS to a validated public IPv4 address. The original hostname still verifies the certificate.
async function actionJson(url: URL, account?: string): Promise<JsonObject | null> {
  try {
    const records = await lookup(url.hostname, { family: 4, all: true });
    if (!records.length || records.some(({address}) => isPrivateOrReservedIp(address) ||
      /^(?:192\.0\.(?:0|2)\.|198\.(?:18|19|51\.100)\.|203\.0\.113\.)/.test(address))) return null;
    const body = account ? JSON.stringify({ account }) : undefined;
    return await new Promise<JsonObject | null>((resolve) => {
      const req = https.request(url, {
        method: body ? "POST" : "GET", agent: false, family: 4,
        lookup: (_host, _opts, done) => done(null, records[0].address, 4),
        headers: body ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      }, (res) => {
        const mime = res.headers["content-type"]?.split(";")[0].trim() ?? "";
        if (res.statusCode !== 200 || !/^application\/(?:[\w.+-]+\+)?json$/i.test(mime)) { res.destroy(); resolve(null); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("error", () => resolve(null));
        res.on("aborted", () => resolve(null));
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_JSON) { res.destroy(); resolve(null); return; }
          chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            resolve(value && typeof value === "object" && !Array.isArray(value) ? value : null);
          } catch { resolve(null); }
        });
      });
      req.on("error", () => resolve(null));
      req.end(body);
    });
  } catch { return null; }
}

// Handle complete path-segment wildcards and same-origin mappings from Solana actions.json.
export function mappedAction(page: URL, rules: unknown): URL | null {
  if (!Array.isArray(rules)) return null;
  for (const rule of rules.slice(0, 64)) {
    if (typeof rule?.pathPattern !== "string" || typeof rule.apiPath !== "string") continue;
    try {
      const pattern = new URL(rule.pathPattern, page.origin);
      if (pattern.origin !== page.origin || pattern.search || pattern.hash) continue;
      const parts = pattern.pathname.split("/"), actual = page.pathname.split("/");
      const captures: string[] = [];
      const matches = parts.every((part, i) => {
        if (part === "**" && i === parts.length - 1) { captures.push(actual.slice(i).join("/")); return true; }
        if (part === "*" && actual[i]) { captures.push(actual[i]); return true; }
        return part === actual[i];
      });
      if (!matches || (parts.at(-1) !== "**" && parts.length !== actual.length)) continue;
      let index = 0;
      const mapped = new URL(rule.apiPath.replace(/\*\*|\*/g, () => captures[index++] ?? "*"), page.origin);
      if (mapped.origin !== page.origin || mapped.href.includes("*") || mapped.username || mapped.password) return null;
      page.searchParams.forEach((v, k) => mapped.searchParams.append(k, v));
      return mapped;
    } catch { continue; }
  }
  return null;
}

function isAction(meta: JsonObject | null): meta is JsonObject {
  return !!meta && (!meta.type || meta.type === "action") && typeof meta.title === "string" && typeof meta.label === "string";
}

export async function claimTransaction(page: URL, account: string, read = actionJson): Promise<{ tx?: string; note?: string }> {
  let endpoint = page;
  let meta = await read(endpoint);
  if (!isAction(meta)) {
    const manifest = await read(new URL("/actions.json", page.origin));
    const mapped = mappedAction(page, manifest?.rules);
    if (!mapped || mapped.href === page.href) return { note: "This link did not provide a supported transaction. For a more detailed check, paste unsigned transaction data from the claim provider." };
    endpoint = mapped;
    meta = await read(endpoint);
  }
  if (!isAction(meta) || meta.disabled || meta.error) return { note: "The provider did not return an active claim." };
  const links = meta.links as { actions?: { href?: string; type?: string; parameters?: unknown[] }[] } | undefined;
  if (links?.actions !== undefined) {
    const actions = links.actions;
    if (!Array.isArray(actions) || actions.length !== 1 || typeof actions[0]?.href !== "string" ||
        (actions[0].type && actions[0].type !== "transaction") || actions[0].parameters?.length || /[{}]/.test(actions[0].href)) {
      return { note: "This Action requires a choice or additional input. Paste the unsigned transaction for your chosen action." };
    }
    try { endpoint = new URL(actions[0].href, endpoint); } catch { return { note: "Invalid claim destination." }; }
  }
  if (endpoint.origin !== page.origin || endpoint.username || endpoint.password) return { note: "The claim points to another domain. Your wallet address was not forwarded." };
  const result = await read(endpoint, account);
  if (!result || (result.type && result.type !== "transaction") || typeof result.transaction !== "string") {
    return { note: "The provider did not return a transaction for this address. Try an eligible public address or paste the unsigned transaction." };
  }
  return { tx: result.transaction };
}

