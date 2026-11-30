import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { parseTraceAnchor, runIncidentTrace } from "@/lib/incident-trace";
import { mamahramonuTrace } from "@/lib/incident-trace-mamahramonu";

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(request: Request) {
  const guard = await guardApiRoute(request, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });
  let input;
  try { input = await readBoundedJsonObject(request, 2048); }
  catch (error) { return json({ error: "Invalid trace request." }, error instanceof JsonBodyTooLargeError ? 413 : 400); }
  try {
    if (Object.keys(input).length === 1 && input.example === "mamahramonu") return json(mamahramonuTrace());
    const anchor = parseTraceAnchor(input);
    if (!anchor) return json({ error: "Choose a transfer on Base, BNB Chain, or Ethereum." }, 400);
    const result = await runIncidentTrace(anchor);
    return result ? json(result) : json({ error: "The starting transfer could not be verified." }, 404);
  } catch {
    return json({ error: "Evidence is temporarily unavailable. Try again in a moment." }, 503);
  }
}
