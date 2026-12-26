import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { lookAtLink } from "@/lib/site-look";

export const maxDuration = 45;

/** Opens a link for someone, so they don't have to. Nothing is stored. */
export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-ai", kind: "fresh", consumeDailyBudget: false });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });
  try {
    const { url } = await readBoundedJsonObject(req, 8192);
    if (typeof url !== "string" || !url.trim() || url.length > 2048) return json({ error: "Enter a link." }, 400);
    return json({ facts: await lookAtLink(url) });
  } catch (error) {
    return error instanceof JsonBodyTooLargeError ? json({ error: "Your message is too long." }, 413) : json({ error: "Enter a public web address." }, 400);
  }
}
