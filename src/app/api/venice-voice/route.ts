import { NextRequest, NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { buildCorsHeaders, corsJson, corsOptionsResponse } from "@/lib/cors";
import { synthesizePrivateVeniceVoice } from "@/lib/venice-voice";

export const maxDuration = 30;

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const voice =
      typeof body?.voice === "string" && body.voice.trim().length > 0
        ? body.voice.trim().slice(0, 48)
        : undefined;
    const speed =
      typeof body?.speed === "number" && Number.isFinite(body.speed)
        ? body.speed
        : 1.0;
    const veniceApiKey =
      typeof body?.veniceApiKey === "string"
        ? body.veniceApiKey.trim()
        : undefined;

    if (!text || text.length < 8) {
      return corsJson(
        { ok: false, error: "Provide at least 8 characters of briefing text." },
        {
          status: 400,
          req,
          policy: "web",
          headers: { "Cache-Control": "no-store, max-age=0" },
        }
      );
    }

    const guard = await guardApiRoute(req, {
      profile: "web-ai",
      kind: "fresh",
      byokKey: veniceApiKey,
    });
    if (!guard.ok) {
      return buildGuardErrorResponse(guard);
    }

    const synth = await synthesizePrivateVeniceVoice({
      text,
      voice,
      speed,
      apiKey: veniceApiKey,
    });

    if (!synth.ok) {
      return corsJson(
        { ok: false, error: synth.error },
        {
          status: synth.status,
          req,
          policy: "web",
          headers: {
            ...guard.rateHeaders,
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const corsHeaders = buildCorsHeaders(req, guard.corsPolicy);
    return new NextResponse(Buffer.from(synth.audioBytes), {
      status: 200,
      headers: {
        ...corsHeaders,
        ...guard.rateHeaders,
        "Content-Type": synth.contentType,
        "Content-Length": String(synth.audioBytes.byteLength),
        "Cache-Control": "no-store, max-age=0",
        "X-SolShield-Venice-Model": synth.modelUsed,
        "X-SolShield-Venice-Voice": synth.voiceUsed,
        "X-SolShield-Venice-Fallback": synth.fallbackUsed ? "true" : "false",
        "X-SolShield-Venice-Privacy": "zero-data-retention",
      },
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to synthesize audio briefing.";
    return corsJson(
      { ok: false, error: message },
      {
        status: 400,
        req,
        policy: "web",
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  }
}
