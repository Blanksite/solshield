import { NextResponse } from "next/server";
import { buildGuardErrorResponse, runGuardedCachedOperation } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { mainnetSignature } from "@/lib/rings-receipt-input";
import { lookupRingReceipt } from "@/lib/rings-receipt";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 1024);
  } catch (error) {
    return NextResponse.json({ error: "Expected one public transaction signature." }, { status: error instanceof JsonBodyTooLargeError ? 413 : 400 });
  }
  const signature = typeof body.signature === "string" ? mainnetSignature(body.signature) : null;
  if (!signature || Object.keys(body).length !== 1) {
    return NextResponse.json({ error: "Enter a valid Solana mainnet transaction signature." }, { status: 400 });
  }
  try {
    const result = await runGuardedCachedOperation(req, {
      profile: "web-tool", namespace: "rings-mainnet-receipt-v1", cacheKey: signature, ttlMs: 3600_000,
      resolveTtlMs: value => "receipt" in value ? 3600_000 : 0,
    }, () => lookupRingReceipt(signature));
    if (!result.ok) return buildGuardErrorResponse(result);
    const value = result.value;
    const headers = { ...result.headers, "Cache-Control": "no-store" };
    if ("error" in value) return NextResponse.json({ error: value.error }, { headers, status: value.status });
    return NextResponse.json(value.receipt, { headers });
  } catch {
    return NextResponse.json({ error: "Mainnet history is temporarily unavailable. Try again shortly." }, { status: 503 });
  }
}
