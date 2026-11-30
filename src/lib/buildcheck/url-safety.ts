import dns from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import { pipeline, Readable, type Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
]);
const DECODERS = new Map<string, () => Transform>([
  ["br", createBrotliDecompress], ["gzip", createGunzip], ["deflate", createInflate],
]);

// getaddrinfo cannot be cancelled. Release its concurrency slot only when the
// native lookup finishes, even when its caller has already left.
let pendingDnsLookups = 0;
async function lookupPublicHost(host: string, signal?: AbortSignal | null): Promise<LookupAddress[]> {
  const timeout = AbortSignal.timeout(3500);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  stop.throwIfAborted();
  if (pendingDnsLookups >= 64) throw new Error("Public DNS resolver is busy.");
  pendingDnsLookups++;
  const lookup = Promise.resolve().then(() => {
    stop.throwIfAborted();
    return dns.lookup(host, { all: true, verbatim: true });
  })
    .finally(() => { pendingDnsLookups--; });
  let onAbort: (() => void) | undefined;
  try {
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(stop.reason);
      stop.addEventListener("abort", onAbort, {once: true});
    });
    return await Promise.race([lookup, aborted]);
  } finally {
    if (onAbort) stop.removeEventListener("abort", onAbort);
  }
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, link-local,
 * carrier-grade NAT, multicast, or private RFC1918/ULA ranges.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const cleanIp = ipRaw.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!net.isIP(cleanIp)) return false;

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (cleanIp === "168.63.129.16") return true; // Azure platform virtual IP
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 192 && ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return true;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6 loopback, unspecified, link-local, unique-local, multicast
  const ipv6 = new URL(`http://[${cleanIp}]/`).hostname.slice(1, -1);
  if (ipv6.startsWith("::ffff:")) {
    const [high, low] = ipv6.slice("::ffff:".length).split(":").map((part) => parseInt(part, 16));
    const ipv4 = [high >>> 8, high & 0xff, low >>> 8, low & 0xff].join(".");
    return isPrivateOrReservedIp(ipv4);
  }

  // Accept globally routed unicast only. Exclude transition, protocol and documentation ranges.
  const [first, second = "0"] = ipv6.split(":");
  const network = parseInt(first, 16);
  const subnet = parseInt(second || "0", 16);
  return !(network >= 0x2000 && network <= 0x3fff) || network === 0x2002 ||
    (network === 0x2001 && (subnet < 0x200 || subnet === 0xdb8)) ||
    (network === 0x3fff && subnet < 0x1000);
}

/**
 * Validates hostname lexically before DNS lookup.
 */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  if (isPrivateOrReservedIp(host)) return true;
  return false;
}

/**
 * Strictly validates that an arbitrary user URL targets public HTTP/HTTPS hosts
 * and does not resolve to local, loopback, cloud-metadata, or private networks.
 */
export async function resolvePublicDestination(rawUrl: string, signal?: AbortSignal | null): Promise<{url: URL; address: string; family: number}> {
  signal?.throwIfAborted();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Blocked unsupported URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) throw new Error("Embedded URL credentials are not supported.");

  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    throw new Error(`Blocked internal/private host: ${host}`);
  }

  // If raw IP literal passed, already checked above
  const literal = host.replace(/^\[|\]$/g, "");
  if (net.isIP(literal)) {
    return { url: parsed, address: literal, family: net.isIP(literal) };
  }

  try {
    const records = await lookupPublicHost(host, signal);
    if (!records || records.length === 0) {
      throw new Error(`Unable to resolve DNS for host: ${host}`);
    }
    for (const rec of records) {
      if (!net.isIP(rec.address) || isPrivateOrReservedIp(rec.address)) {
        throw new Error(`Blocked destination: ${host} resolves to a non-public address.`);
      }
    }
    const selected = records.find(record => record.family === 4) ?? records[0];
    return { url: parsed, address: selected.address, family: selected.family };
  } catch (err) {
    signal?.throwIfAborted();
    if (err instanceof Error && err.message.startsWith("Blocked")) {
      throw err;
    }
    throw new Error(`DNS resolution failed for ${host}.`);
  }
}

export async function assertSafePublicHttpUrl(rawUrl: string, signal?: AbortSignal | null): Promise<URL> {
  return (await resolvePublicDestination(rawUrl, signal)).url;
}

/** One socket, one validated destination. The URL still supplies the HTTP Host and TLS identity. */
export async function requestPublicHttp(rawUrl: string, init: RequestInit = {}): Promise<Response> {
  init.signal?.throwIfAborted();
  const { url, address, family } = await resolvePublicDestination(rawUrl, init.signal);
  init.signal?.throwIfAborted();
  if (init.body != null && typeof init.body !== "string") throw new Error("Unsupported public request body.");
  const headers = new Headers(init.headers);
  headers.set("host", url.host);
  headers.set("accept-encoding", "identity");
  return new Promise<Response>((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.request(url, {
      method: init.method ?? "GET", agent: false, family,
      lookup: (_hostname, _options, done) => done(null, address, family),
      signal: init.signal ?? undefined, headers: Object.fromEntries(headers),
    }, incoming => {
      try {
        const status = incoming.statusCode ?? 502;
        const responseHeaders = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          responseHeaders.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
        }
        const encoding = (incoming.headers["content-encoding"] ?? "identity").toLowerCase();
        const decode = DECODERS.get(encoding);
        if (status < 200 || status > 599 || (encoding !== "identity" && !decode)) {
          throw new Error("Unsupported public response encoding or status.");
        }
        const empty = init.method === "HEAD" || [204, 205, 304].includes(status);
        let stream: ReadableStream<Uint8Array> | null = null;
        if (empty) incoming.resume();
        else {
          let data: Readable = incoming;
          if (decode) {
            data = pipeline(incoming, decode(), () => {});
            responseHeaders.delete("content-encoding");
            responseHeaders.delete("content-length");
          }
          stream = Readable.toWeb(data, { strategy: { highWaterMark: 64 * 1024, size: chunk => chunk.byteLength } }) as ReadableStream<Uint8Array>;
        }
        resolve(new Response(stream, {status, headers: responseHeaders}));
      } catch (error) {
        incoming.destroy();
        reject(error);
      }
    });
    req.on("error", reject);
    req.end(typeof init.body === "string" ? init.body : undefined);
  });
}

/** Consume at most maxBytes; prefix mode is for HTML previews, never structured JSON. */
export async function readPublicBody(response: Response, maxBytes: number, prefix = false): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    if (!prefix && Number(response.headers.get("content-length")) > maxBytes) {
      throw new Error("Public response exceeded byte limit.");
    }
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (!value.byteLength) continue;
      const remaining = maxBytes - total;
      if (!prefix && value.byteLength > remaining) throw new Error("Public response exceeded byte limit.");
      const accepted = value.subarray(0, remaining);
      chunks.push(Buffer.from(accepted));
      total += accepted.byteLength;
      if (prefix && total === maxBytes) break;
    }
    return Buffer.concat(chunks, total);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const HTTP_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_PUBLIC_HTTP_REDIRECTS = 3;

export async function fetchPublicHttpUrl(
  rawUrl: string,
  init: Pick<RequestInit, "headers" | "signal" | "cache">,
  fetchImpl?: typeof fetch
): Promise<{ response: Response; url: string }> {
  let nextUrl = rawUrl;
  for (let hop = 0; ; hop += 1) {
    init.signal?.throwIfAborted();
    const url = new URL(nextUrl).toString();
    const request = { ...init, method: "GET", redirect: "manual" as const };
    const response = fetchImpl
      ? await fetchImpl((await assertSafePublicHttpUrl(url, init.signal)).toString(), request)
      : await requestPublicHttp(url, request);
    if (!HTTP_REDIRECT_STATUSES.has(response.status)) {
      return { response, url };
    }

    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location) {
      throw new Error(`HTTP ${response.status} redirect without Location header`);
    }
    if (hop === MAX_PUBLIC_HTTP_REDIRECTS) {
      throw new Error("Too many public HTTP redirects.");
    }
    nextUrl = new URL(location, url).toString();
  }
}
