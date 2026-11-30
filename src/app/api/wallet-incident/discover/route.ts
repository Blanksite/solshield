import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { findEvmChainKey } from "@/lib/evm-security";
import { discoverIncident } from "@/lib/incident-investigation";

export const runtime = "nodejs";
export const maxDuration = 45;

export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: unknown, status = 200) => NextResponse.json(body, {
    status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
  });
  let body;
  try { body = await readBoundedJsonObject(req, 4096); }
  catch (error) { return json({ error: "Enter a public post, wallet or transaction." }, error instanceof JsonBodyTooLargeError ? 413 : 400); }
  const input = typeof body.input === "string" ? body.input.trim() : "";
  const extra = typeof body.extra === "string" ? body.extra.trim() : "";
  const network = typeof body.network === "string" ? findEvmChainKey(body.network) : null;
  if (!input || input.length > 1024 || extra.length > 1024 || (body.network && !network)) return json({ error: "Check the public input and network." }, 400);
  try { return json(await discoverIncident(input, network ?? null, extra)); }
  catch (error) { return error instanceof TypeError ? json({ error: error.message }, 400) : json({ error: "The investigation could not start. Try again shortly." }, 503); }
}
