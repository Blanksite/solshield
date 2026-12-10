import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import {
  inspectMintAndOwnerBurnBalance,
  prepareSafeShieldBurnTransaction,
} from "@/lib/shield-burn";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const guard = await guardApiRoute(req, {
    profile: "web-tool",
    kind: "fresh",
    consumeDailyBudget: false,
  });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  const owner = req.nextUrl.searchParams.get("owner") ?? "";
  try {
    const snapshot = await inspectMintAndOwnerBurnBalance({ owner });
    return corsJson(
      { ok: true, ...snapshot },
      {
        status: 200,
        req,
        policy: "web",
        headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to inspect Token-2022 balance.";
    return corsJson(
      { ok: false, error: message },
      {
        status: 400,
        req,
        policy: "web",
        headers: { ...guard.rateHeaders, "Cache-Control": "no-store" },
      }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardApiRoute(req, {
    profile: "web-tool",
    kind: "fresh",
    consumeDailyBudget: false,
  });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 2048);
  } catch (err) {
    if (err instanceof JsonBodyTooLargeError) {
      return corsJson(
        { ok: false, error: "Request body exceeds maximum size." },
        { status: 413, req, policy: "web", headers: guard.rateHeaders }
      );
    }
    return corsJson(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400, req, policy: "web", headers: guard.rateHeaders }
    );
  }

  const owner = typeof body.owner === "string" ? body.owner : "";
  const amountUi = typeof body.amountUi === "string" ? body.amountUi : undefined;
  const amountRaw = typeof body.amountRaw === "string" ? body.amountRaw : undefined;

  try {
    const prepared = await prepareSafeShieldBurnTransaction({
      owner,
      amountUi,
      amountRaw,
    });
    return corsJson(
      { ok: true, ...prepared },
      {
        status: 200,
        req,
        policy: "web",
        headers: { ...guard.rateHeaders, "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to construct Token-2022 burn transaction.";
    const rpcDown = /unable to (?:reach|fetch)/i.test(message);
    return corsJson(
      { ok: false, error: message },
      {
        status: rpcDown ? 503 : 400,
        req,
        policy: "web",
        headers: { ...guard.rateHeaders, "Cache-Control": "no-store" },
      }
    );
  }
}
