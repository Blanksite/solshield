import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { isEvmTxHash } from "@/lib/evm-incident";
import { validBase58 } from "@/lib/solana-incident";
import { runUniversalTxAutopsy } from "@/lib/tx-autopsy";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

async function handle(
  req: NextRequest,
  params: {
    tx: string;
    chain?: string | null;
    wallet?: string | null;
    requestId?: string | null;
  }
) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  const tx = params.tx.trim();
  if (!isEvmTxHash(tx) && !validBase58(tx, 64)) {
    return corsJson(
      {
        error:
          "Enter a valid EVM transaction hash (0x + 64 hex) or Solana transaction signature.",
      },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }

  try {
    const report = await runUniversalTxAutopsy(tx, {
      chain: params.chain,
      wallet: params.wallet,
      requestIdHint: params.requestId,
    });
    if (!report) {
      return corsJson(
        {
          error:
            "Transaction was not found on supported EVM chains or finalized Solana mainnet history.",
        },
        { status: 404, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
      );
    }
    return corsJson(report, {
      status: 200,
      req,
      policy: guard.corsPolicy,
      headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
    });
  } catch {
    return corsJson(
      { error: "Transaction autopsy RPC temporarily unavailable. Try again shortly." },
      { status: 503, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }
}

export async function GET(req: NextRequest) {
  return handle(req, {
    tx: req.nextUrl.searchParams.get("tx") ?? req.nextUrl.searchParams.get("hash") ?? "",
    chain: req.nextUrl.searchParams.get("chain") ?? req.nextUrl.searchParams.get("network"),
    wallet: req.nextUrl.searchParams.get("wallet"),
    requestId: req.nextUrl.searchParams.get("requestId"),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await readBoundedJsonObject(req, 4096);
    const tx =
      typeof body.tx === "string"
        ? body.tx
        : typeof body.hash === "string"
          ? body.hash
          : typeof body.signature === "string"
            ? body.signature
            : "";
    return handle(req, {
      tx,
      chain:
        typeof body.chain === "string"
          ? body.chain
          : typeof body.network === "string"
            ? body.network
            : null,
      wallet: typeof body.wallet === "string" ? body.wallet : null,
      requestId: typeof body.requestId === "string" ? body.requestId : null,
    });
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
