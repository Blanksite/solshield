import { NextRequest } from "next/server";
import {
  buildGuardErrorResponse,
  runGuardedCachedOperation,
} from "@/lib/api-guard";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import {
  ALLOWED_PHISHING_IMAGE_MIMES,
  MAX_PHISHING_IMAGE_BYTES,
  inspectPhishingScreenshotWithVenice,
  validatePhishingImageDataUrl,
  type PhishingIntelligenceMode,
} from "@/lib/phishing-vision";
import { isSiteLanguage } from "@/lib/site-language";
import { getPublicVeniceRouterSpec } from "@/lib/venice-router";

// Leaves room for a second model when the first cannot read the image.
export const maxDuration = 60;

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  return corsJson(
    {
      ok: true,
      module: "SolShield Module #9 — Venice Vision Phishing Scanner",
      zeroRetention: true,
      storagePersisted: false,
      limits: {
        maxImageBytes: MAX_PHISHING_IMAGE_BYTES,
        allowedMimeTypes: ALLOWED_PHISHING_IMAGE_MIMES,
      },
      router: getPublicVeniceRouterSpec(),
    },
    {
      req,
      policy: "web",
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const lang = isSiteLanguage(body?.lang) ? body.lang : "en";

    const imageDataUrl =
      typeof body?.imageDataUrl === "string" ? body.imageDataUrl.trim() : "";
    const claimedUrl =
      typeof body?.claimedUrl === "string"
        ? body.claimedUrl.trim().slice(0, 500)
        : "";
    const contextText =
      typeof body?.contextText === "string"
        ? body.contextText.trim().slice(0, 4000)
        : "";
    const veniceApiKey =
      typeof body?.veniceApiKey === "string"
        ? body.veniceApiKey.trim()
        : undefined;
    const model =
      typeof body?.model === "string" && body.model.trim().length > 0
        ? body.model.trim().slice(0, 120)
        : undefined;
    const intelligenceMode: PhishingIntelligenceMode =
      body?.intelligenceMode === "flagship" ||
      body?.intelligenceMode === "multi-agent"
        ? body.intelligenceMode
        : "standard";
    const enableWebSearch =
      typeof body?.enableWebSearch === "boolean"
        ? body.enableWebSearch
        : undefined;

    if (!imageDataUrl && !claimedUrl && !contextText) {
      return corsJson(
        {
          ok: false,
          error:
            "Provide a screenshot image (PNG/JPEG/WebP/GIF), a suspicious URL, or pasted message text to inspect.",
        },
        {
          status: 400,
          req,
          policy: "web",
          headers: { "Cache-Control": "no-store, max-age=0" },
        }
      );
    }

    // Fail fast on invalid MIME, SVG, oversized payload, or mismatched magic bytes
    // before spending shared rate-limit or daily budget.
    if (imageDataUrl) {
      const check = validatePhishingImageDataUrl(imageDataUrl);
      if (!check.ok) {
        return corsJson(
          { ok: false, error: check.error },
          {
            status: 400,
            req,
            policy: "web",
            headers: { "Cache-Control": "no-store, max-age=0" },
          }
        );
      }
    }

    const guarded = await runGuardedCachedOperation(
      req,
      {
        profile: "web-ai",
        byokKey: veniceApiKey,
        namespace: "phishing-vision-v1",
        // CRITICAL: Never cache or persist user-uploaded screenshots anywhere.
        cacheKey: null,
        ttlMs: 0,
      },
      async () =>
        inspectPhishingScreenshotWithVenice({
          imageDataUrl: imageDataUrl || undefined,
          claimedUrl: claimedUrl || undefined,
          contextText: contextText || undefined,
          lang,
          intelligenceMode,
          enableWebSearch,
          apiKey: veniceApiKey,
          model,
        })
    );

    if (!guarded.ok) {
      return buildGuardErrorResponse(guarded);
    }

    return corsJson(
      {
        ok: true,
        cached: false,
        report: guarded.value,
        router: getPublicVeniceRouterSpec(),
      },
      {
        req,
        policy: "web",
        headers: {
          ...guarded.headers,
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to inspect screenshot for phishing signals.";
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
