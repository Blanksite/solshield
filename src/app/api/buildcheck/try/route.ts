import type { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute, tryAcquireBrowserConcurrencySlot, tryConsumeDailyBuildCheckWorkBudget } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { isBrowserConfigured } from "@/lib/buildcheck/browser-agent";
import { buildPlainAnswer } from "@/lib/buildcheck/plain-answer";
import { runProductTry } from "@/lib/buildcheck/product-try";
import { getBuildCheckReportPermalink, isValidBuildCheckReportId, saveBuildCheckReportPermalink } from "@/lib/buildcheck/report-store";
import { PRODUCT_TRY_VERSION, productTryUrl } from "@/lib/buildcheck/site-state";
import { toScannedTokenExtraFromReport } from "@/lib/buildcheck/war-room-metrics";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { updateScannedTokenAnswer } from "@/lib/scanned-tokens";
import { getUpstashConfig, runUpstashCommand } from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A result this fresh is shown again instead of visiting the project's site once more. */
const FRESH_MS = 6 * 60 * 60_000;

export function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

/**
 * Tries a project's product in a real browser and streams what the browser sees. The caller only
 * names a saved report. The address to visit comes from that report, never from the request.
 */
export async function POST(req: NextRequest) {
  const guarded = await guardApiRoute(req, { profile: "buildcheck", kind: "fresh" });
  if (!guarded.ok) return buildGuardErrorResponse(guarded);

  const headers = { ...guarded.rateHeaders, "Cache-Control": "no-store" };
  const refuse = (status: number, message: string) => corsJson({ ok: false, error: message }, { req, policy: "web", status, headers });
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 4 * 1024);
  } catch (error) {
    return error instanceof JsonBodyTooLargeError ? refuse(413, "The request is too large.") : refuse(400, "Enter a JSON object.");
  }
  const { reportId } = body;
  if (typeof reportId !== "string" || !isValidBuildCheckReportId(reportId)) return refuse(400, "Enter a valid BuildCheck report ID.");
  const report = await getBuildCheckReportPermalink(reportId);
  if (!report) return refuse(404, "This report is unavailable or has expired.");

  const saved = report.productTry;
  if (saved?.version === PRODUCT_TRY_VERSION && Date.now() - Date.parse(saved.checkedAt) < FRESH_MS) {
    return new Response("data: " + JSON.stringify({ type: "done", result: saved, plain: buildPlainAnswer(report) }) + "\n\n", {
      headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8" },
    });
  }
  const startUrl = productTryUrl(report);
  if (!startUrl) return refuse(409, "This report has no website that we can try.");
  if (!isBrowserConfigured()) return refuse(503, "Our browser is offline right now.");

  const release = tryAcquireBrowserConcurrencySlot();
  if (!release) return refuse(503, "Our browser is busy. Try again in a minute.");
  // Two visitors watching the same report must not send two browsers to the same site.
  const lock = "solshield:buildcheck:try:" + reportId.trim().toLowerCase();
  if (getUpstashConfig() && await runUpstashCommand<string>(["SET", lock, "1", "NX", "EX", 70]) !== "OK") {
    release();
    return refuse(503, "Our browser is already trying this product. Try again in a minute.");
  }
  if (!(await tryConsumeDailyBuildCheckWorkBudget())) {
    release();
    return refuse(429, "Our browser reached its limit for today. Try again tomorrow.");
  }

  const encoder = new TextEncoder();
  const stop = new AbortController();
  req.signal.addEventListener("abort", () => stop.abort(), { once: true });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode("data: " + JSON.stringify(payload) + "\n\n"));
        } catch {
          stop.abort();
        }
      };
      try {
        const result = await runProductTry(startUrl, send, stop.signal);
        const tried = { ...report, productTry: result };
        tried.plain = buildPlainAnswer(tried);
        // A visit that never reached the product says nothing, so the saved report stays as it was.
        if (result.verdict !== "failed") {
          await saveBuildCheckReportPermalink(tried).catch(() => undefined);
          const mint = tried.chain?.tokenReport?.mintAddress;
          const answer = toScannedTokenExtraFromReport(tried).plain;
          if (mint && answer) await updateScannedTokenAnswer(mint, tried.id, answer).catch(() => undefined);
        }
        send({ type: "done", result, plain: result.verdict === "failed" ? undefined : tried.plain });
      } catch (error) {
        console.warn("[buildcheck] Product try stopped: " + (error instanceof Error ? error.message : "unknown error"));
        send({ type: "error", message: "Our browser could not finish this visit. Try again in a minute." });
      } finally {
        release();
        if (getUpstashConfig()) await runUpstashCommand(["DEL", lock]).catch(() => undefined);
        try {
          controller.close();
        } catch { /* The visitor left. */ }
      }
    },
    cancel() {
      stop.abort();
    },
  });

  return new Response(stream, {
    headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
