import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { inspectClaim } from "@/lib/airdrop-dispatch";

export const maxDuration = 40;

export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });
  try {
    let body: Record<string,unknown>;
    try {
      body = await readBoundedJsonObject(req, 32768);
    } catch (error) {
      return error instanceof JsonBodyTooLargeError
        ? json({ error: "Input is too long." }, 413)
        : json({ error: "Invalid input." }, 400);
    }
    const result = await inspectClaim(body);
    return json(result);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "The check failed. Please try again." }, 400);
  }
}
