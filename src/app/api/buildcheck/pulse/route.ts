import { NextRequest } from "next/server";
import {
  fetchPulseRadarSnapshot,
  normalizePulseChain,
} from "../../../../lib/buildcheck/pulse-radar";
import { corsJson, corsOptionsResponse } from "../../../../lib/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const chain = normalizePulseChain(req.nextUrl.searchParams.get("chain"));
  const snapshot = await fetchPulseRadarSnapshot(chain);
  return corsJson(
    {
      ok: true,
      ...snapshot,
    },
    {
      req,
      policy: "web",
      headers: { "Cache-Control": "public, max-age=10" },
    }
  );
}
