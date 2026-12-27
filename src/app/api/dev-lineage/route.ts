import { isSiteLanguage } from "@/lib/site-language";
import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { analyzeDevLineage, LineageInputError } from "@/lib/dev-lineage";

export const maxDuration = 60; // lineage tracing can be slow with recursive RPC calls

async function handleLineageAnalysis(
  req: NextRequest,
  rawAddress: string,
  options: { veniceApiKey?: string }
) {
  const requested = new URL(req.url).searchParams.get("lang");
  const language = isSiteLanguage(requested) ? requested : "en";
  const address = rawAddress.trim();
  if (!address) {
    return corsJson(
      { ok: false, error: "Paste a Solana token or wallet address." },
      { status: 400, req, policy: "web" }
    );
  }
  if (address.length > 64) {
    return corsJson(
      { ok: false, error: "That isn’t a Solana address. Copy it again and paste the whole thing." },
      { status: 400, req, policy: "web" }
    );
  }

  const guard = await guardApiRoute(req, {
    profile: "web-ai",
    kind: "fresh",
    byokKey: options.veniceApiKey,
    consumeDailyBudget: false,
  });
  if (!guard.ok) {
    return buildGuardErrorResponse(guard);
  }

  try {
    const report = await analyzeDevLineage(address, {
      apiKey: options.veniceApiKey,
      language,
    });

    return corsJson(
      {
        ok: true,
        zeroDataRetention: true,
        report,
      },
      {
        req,
        policy: "web",
        headers: {
          ...guard.rateHeaders,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err: unknown) {
    const mistake = err instanceof LineageInputError;
    if (!mistake) console.warn("dev lineage failed", err instanceof Error ? err.name : "unknown");
    return corsJson(
      { ok: false, error: mistake ? err.message : "We couldn’t look this up right now. Try again in a minute." },
      {
        status: mistake ? 400 : 502,
        req,
        policy: "web",
        headers: {
          ...guard.rateHeaders,
          "Cache-Control": "no-store",
        },
      }
    );
  }
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const address =
    url.searchParams.get("address") || url.searchParams.get("wallet") || "";
  return handleLineageAnalysis(req, address, {});
}

export async function POST(req: NextRequest) {
  let body: {
    address?: unknown;
    walletAddress?: unknown;
    veniceApiKey?: unknown;
    apiKey?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return corsJson(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400, req, policy: "web" }
    );
  }

  const address =
    typeof body?.address === "string"
      ? body.address
      : typeof body?.walletAddress === "string"
        ? body.walletAddress
        : "";
  const veniceApiKey =
    typeof body?.veniceApiKey === "string"
      ? body.veniceApiKey
      : typeof body?.apiKey === "string"
        ? body.apiKey
        : undefined;

  return handleLineageAnalysis(req, address, { veniceApiKey });
}
