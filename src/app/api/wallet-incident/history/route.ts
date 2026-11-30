import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { loadNeighbors, parseWindow } from "@/lib/incident-neighbors";

export const runtime = "nodejs";
export const maxDuration = 45;

export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });
  let body;
  try { body = await readBoundedJsonObject(req, 2048); }
  catch (err) { return json({ error: "Invalid history request." }, err instanceof JsonBodyTooLargeError ? 413 : 400); }
  const now = Math.floor(Date.now()/1000);
  const window = parseWindow(body, now);
  if (!window) return json({ error: "Select a wallet and dated transaction window." }, 400);
  return json(await loadNeighbors(window, now));
}
