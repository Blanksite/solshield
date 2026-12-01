import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "../../../lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../lib/bounded-json";
import { corsJson, corsOptionsResponse } from "../../../lib/cors";
import {
  extractHolderWalletFromRequest,
  HOLDER_WALLET_COOKIE,
  SHIELD_TIERS,
  verifyShieldHolderTier,
} from "../../../lib/shield-tier";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

const HOLDER_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

function buildHolderCookieHeader(req: NextRequest, walletAddress: string | null): string {
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "");
  const secure = proto === "https" ? "; Secure" : "";
  if (!walletAddress) {
    return `${HOLDER_WALLET_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
  }
  return `${HOLDER_WALLET_COOKIE}=${encodeURIComponent(walletAddress)}; Path=/; Max-Age=${HOLDER_COOKIE_MAX_AGE_SEC}; HttpOnly; SameSite=Lax${secure}`;
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

async function handle(
  req: NextRequest,
  wallet: string | null,
  options?: { clearCookie?: boolean; syncCookie?: boolean }
) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  const effectiveWallet = options?.clearCookie
    ? null
    : wallet ?? extractHolderWalletFromRequest(req);

  try {
    const verification = await verifyShieldHolderTier(effectiveWallet);
    const extraHeaders: Record<string, string> = {
      ...guard.rateHeaders,
      "X-SolShield-Tier": verification.tier.id,
      "X-SolShield-Tier-Multiplier": String(verification.rateMultiplier),
      "Cache-Control": "private, no-store",
    };

    if (options?.clearCookie) {
      extraHeaders["Set-Cookie"] = buildHolderCookieHeader(req, null);
    } else if (options?.syncCookie && verification.walletAddress) {
      extraHeaders["Set-Cookie"] = buildHolderCookieHeader(
        req,
        verification.walletAddress
      );
    }

    return corsJson(
      {
        ...verification,
        enforced: true,
        cookieSynced: Boolean(
          options?.clearCookie || (options?.syncCookie && verification.walletAddress)
        ),
        tiers: SHIELD_TIERS,
      },
      {
        status: 200,
        req,
        policy: guard.corsPolicy,
        headers: extraHeaders,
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
  return handle(req, wallet, { syncCookie: Boolean(wallet?.trim()) });
}

export async function POST(req: NextRequest) {
  try {
    const body = await readBoundedJsonObject(req, 2048);
    if (body.clear === true || body.wallet === "") {
      return handle(req, null, { clearCookie: true });
    }
    const wallet =
      typeof body.wallet === "string"
        ? body.wallet
        : typeof body.address === "string"
          ? body.address
          : null;
    return handle(req, wallet, { syncCookie: Boolean(wallet?.trim()) });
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
