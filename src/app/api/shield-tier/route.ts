import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { SHIELD_TIERS, verifyShieldHolderTier } from "@/lib/shield-tier";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

async function handle(req: NextRequest, wallet: string | null) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  try {
    const verification = await verifyShieldHolderTier(wallet);
    return corsJson(
      {
        ...verification,
        tiers: SHIELD_TIERS,
      },
      {
        status: 200,
        req,
        policy: guard.corsPolicy,
        headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to verify $SHIELD balance.";
    const isClientErr = /valid solana/i.test(msg);
    return corsJson(
      { error: msg },
      { status: isClientErr ? 400 : 503, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }
}

export async function GET(req: NextRequest) {
  const wallet =
    req.nextUrl.searchParams.get("wallet") ??
    req.nextUrl.searchParams.get("address");
  return handle(req, wallet);
}

export async function POST(req: NextRequest) {
  try {
    const body = await readBoundedJsonObject(req, 2048);
    const wallet =
      typeof body.wallet === "string"
        ? body.wallet
        : typeof body.address === "string"
          ? body.address
          : null;
    return handle(req, wallet);
  } catch (err) {
    return corsJson(
      {
        error:
          err instanceof JsonBodyTooLargeError
            ? "Request payload too large."
            : "Invalid JSON body.",
      },
      { status: err instanceof JsonBodyTooLargeError ? 413 : 400, req }
    );
  }
}
