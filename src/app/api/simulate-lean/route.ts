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
} from "@/lib/leansol-simulator";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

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
  return corsJson(
    {
      available: Boolean(bin),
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
    body = await readBoundedJsonObject(req, 8192);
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
        : "";
  const cluster = body.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const compareWithRpc = body.compareWithRpc !== false;

  if (!txBase64.trim()) {
    return corsJson(
      { error: "Provide a Base64-encoded Solana transaction in `txBase64`." },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }

  try {
    const report = await shadowSimulateWithLeansol({
      txBase64,
      cluster,
      compareWithRpc,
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
