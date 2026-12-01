import { NextRequest } from "next/server";
import {
  buildGuardErrorResponse,
  checkRouteRateLimit,
  getClientIp,
  guardApiRoute,
} from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import {
  LEANSOL_PINNED_SHA256,
  LEANSOL_PINNED_VERSION,
  resolveLeansolBinaryPath,
  shadowSimulateWithLeansol,
  type LeansolShadowSimReport,
} from "@/lib/leansol-simulator";
import type { LeansolSandboxAccount } from "@/lib/leansol-presets";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

const DEFAULT_RAILWAY_LEANSOL_ORIGIN =
  "https://solshield-web-production.up.railway.app";
const PROXY_HOP_HEADER = "x-solshield-leansol-proxy";

function resolveRemoteLeansolBaseUrl(req: NextRequest): string | null {
  if (req.headers.get(PROXY_HOP_HEADER) === "1") return null;
  const configured = process.env.LEANSOL_REMOTE_URL?.trim();
  const base =
    configured ||
    (process.env.VERCEL === "1" ? DEFAULT_RAILWAY_LEANSOL_ORIGIN : "");
  if (!base) return null;
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname === req.nextUrl.hostname) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const rl = checkRouteRateLimit(
    "web-tool",
    "read",
    getClientIp(req),
    "web-session",
    Date.now()
  );
  if (!rl.allowed) {
    return corsJson(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      { status: 429, req, headers: rl.headers }
    );
  }

  const bin = resolveLeansolBinaryPath();
  if (bin) {
    return corsJson(
      {
        available: true,
        executionOrigin: "local-linux-x86_64",
        engine: "MidTermDev/lean-Solana-client (leansol tx)",
        pinnedVersion: LEANSOL_PINNED_VERSION,
        pinnedSha256: LEANSOL_PINNED_SHA256,
        platform: process.platform,
        arch: process.arch,
      },
      { status: 200, req, headers: rl.headers }
    );
  }

  const remoteBase = resolveRemoteLeansolBaseUrl(req);
  const apiSecret = process.env.SOLSHIELD_API_SECRET?.trim();
  if (remoteBase && apiSecret) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const upstream = await fetch(`${remoteBase}/api/simulate-lean`, {
        headers: { [PROXY_HOP_HEADER]: "1" },
        cache: "no-store",
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (upstream.ok) {
        const data = (await upstream.json()) as { available?: boolean };
        if (data.available) {
          return corsJson(
            {
              available: true,
              executionOrigin: "railway-linux-x86_64",
              engine: "MidTermDev/lean-Solana-client (leansol tx)",
              pinnedVersion: LEANSOL_PINNED_VERSION,
              pinnedSha256: LEANSOL_PINNED_SHA256,
              platform: process.platform,
              arch: process.arch,
            },
            { status: 200, req, headers: rl.headers }
          );
        }
      }
    } catch {
      // Fall through to unavailable response
    }
  }

  return corsJson(
    {
      available: false,
      executionOrigin: "unavailable",
      engine: "MidTermDev/lean-Solana-client (leansol tx)",
      pinnedVersion: LEANSOL_PINNED_VERSION,
      pinnedSha256: LEANSOL_PINNED_SHA256,
      platform: process.platform,
      arch: process.arch,
    },
    { status: 200, req, headers: rl.headers }
  );
}

export async function POST(req: NextRequest) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 16_384);
  } catch (err) {
    return corsJson(
      {
        error:
          err instanceof JsonBodyTooLargeError
            ? "Transaction payload too large."
            : "Invalid JSON body.",
      },
      {
        status: err instanceof JsonBodyTooLargeError ? 413 : 400,
        req,
        policy: guard.corsPolicy,
        headers: guard.rateHeaders,
      }
    );
  }

  const txBase64 =
    typeof body.txBase64 === "string"
      ? body.txBase64
      : typeof body.transaction === "string"
        ? body.transaction
        : typeof body.signature === "string"
          ? body.signature
          : "";
  const cluster = body.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const compareWithRpc = body.compareWithRpc !== false;
  const sandboxAccounts = Array.isArray(body.sandboxAccounts)
    ? (body.sandboxAccounts as LeansolSandboxAccount[])
    : undefined;

  if (!txBase64.trim()) {
    return corsJson(
      {
        error:
          "Provide a Base64-encoded Solana transaction or a Base58 transaction signature.",
      },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }

  // Seamless Vercel -> Railway Linux x86-64 worker forwarding when local binary is absent
  const localBin = resolveLeansolBinaryPath();
  if (!localBin) {
    const remoteBase = resolveRemoteLeansolBaseUrl(req);
    const apiSecret = process.env.SOLSHIELD_API_SECRET?.trim();
    if (remoteBase && apiSecret) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      try {
        const upstream = await fetch(`${remoteBase}/api/simulate-lean`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiSecret}`,
            [PROXY_HOP_HEADER]: "1",
          },
          body: JSON.stringify({
            txBase64: txBase64.trim(),
            cluster,
            compareWithRpc,
            ...(sandboxAccounts ? { sandboxAccounts } : {}),
          }),
          cache: "no-store",
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        const upstreamData = (await upstream.json().catch(() => null)) as
          | (LeansolShadowSimReport & { error?: string })
          | null;

        if (upstream.ok && upstreamData) {
          return corsJson(
            {
              ...upstreamData,
              executionOrigin: "railway-linux-x86_64",
            },
            {
              status: 200,
              req,
              policy: guard.corsPolicy,
              headers: {
                ...guard.rateHeaders,
                "Cache-Control": "private, no-store",
              },
            }
          );
        }

        if (upstreamData?.error) {
          return corsJson(
            { error: upstreamData.error },
            {
              status: upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
              req,
              policy: guard.corsPolicy,
              headers: guard.rateHeaders,
            }
          );
        }
      } catch {
        // Fall through to graceful local unavailable report
      }
    }
  }

  try {
    const report = await shadowSimulateWithLeansol({
      txBase64,
      cluster,
      compareWithRpc,
      sandboxAccounts,
    });
    return corsJson(report, {
      status: 200,
      req,
      policy: guard.corsPolicy,
      headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return corsJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Lean shadow simulation failed.",
      },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }
}
