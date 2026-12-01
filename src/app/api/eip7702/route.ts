import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { inspectEip7702AcrossChains } from "@/lib/eip7702-inspector";
import { isValidEvmAddress } from "@/lib/evm-security";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

async function handle(req: NextRequest, address: string, chains?: string[]) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  if (!isValidEvmAddress(address)) {
    return corsJson(
      { error: "Provide a valid EVM wallet address (0x + 40 hex chars)." },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }

  try {
    const report = await inspectEip7702AcrossChains(address, {
      chainKeys: chains,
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
            : "EIP-7702 inspection failed temporarily.",
      },
      { status: 500, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address")?.trim() ?? "";
  const chainsParam = req.nextUrl.searchParams.get("chains")?.trim();
  const chains = chainsParam
    ? chainsParam.split(",").map((c) => c.trim()).filter(Boolean)
    : undefined;
  return handle(req, address, chains);
}

export async function POST(req: NextRequest) {
  try {
    const body = await readBoundedJsonObject(req, 2048);
    const address = typeof body.address === "string" ? body.address.trim() : "";
    const chains = Array.isArray(body.chains)
      ? body.chains.filter((c): c is string => typeof c === "string")
      : undefined;
    return handle(req, address, chains);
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
