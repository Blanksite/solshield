import { isSiteLanguage, languageNames } from "../../../../lib/site-language";
import { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "../../../../lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../../lib/bounded-json";
import {
  buildDeterministicChatFallback,
  buildReportChatContext,
  type BuildCheckChatMessage,
} from "../../../../lib/buildcheck/chat-context";
import {
  getBuildCheckReportPermalink,
  isValidBuildCheckReportId,
  projectPublicBuildCheckReport,
} from "../../../../lib/buildcheck/report-store";
import type { BuildCheckReport } from "../../../../lib/buildcheck/types";
import { buildCorsHeaders, corsJson, corsOptionsResponse } from "../../../../lib/cors";
import { DEFAULT_VENICE_MODEL, VENICE_API_BASE_URL } from "../../../../lib/venice-ai";
import { VENICE_ANSWER_ONLY } from "@/lib/venice-params";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_QUESTION_LEN = 800;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_ITEM_LEN = 600;
const MAX_BODY_BYTES = 180 * 1024;

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

function sanitizeHistory(raw: unknown): BuildCheckChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: BuildCheckChatMessage[] = [];
  for (const item of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") continue;
    const trimmed = content.trim();
    if (!trimmed) continue;
    out.push({ role, content: trimmed.slice(0, MAX_HISTORY_ITEM_LEN) });
  }
  return out;
}

function validateFallbackInlineReport(raw: unknown): BuildCheckReport | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<BuildCheckReport>;
  if (
    typeof candidate.id !== "string" ||
    !isValidBuildCheckReportId(candidate.id) ||
    !candidate.target ||
    typeof candidate.authenticityScore !== "number" ||
    typeof candidate.verdict !== "string"
  ) {
    return null;
  }
  try {
    return projectPublicBuildCheckReport(candidate as BuildCheckReport);
  } catch {
    return null;
  }
}

/**
 * Streaming NDJSON Q&A endpoint ("Ask BuildCheck") grounded strictly in a
 * completed BuildCheckReport. Uses Venice AI Zero-Retention inference (with
 * BYOK support) and deterministic fallback when no API key is present.
 */
export async function POST(req: NextRequest) {
  let body: {
    reportId?: unknown;
    report?: unknown;
    question?: unknown;
    history?: unknown;
    lang?: unknown;
    veniceApiKey?: unknown;
    veniceModel?: unknown;
  };

  try {
    body = await readBoundedJsonObject(req, MAX_BODY_BYTES);
  } catch (error) {
    const tooLarge = error instanceof JsonBodyTooLargeError;
    return corsJson(
      { ok: false, error: tooLarge ? "Request body too large." : "Invalid JSON body." },
      { req, policy: "web", status: tooLarge ? 413 : 400 }
    );
  }

  const byokKey =
    typeof body.veniceApiKey === "string" ? body.veniceApiKey.trim() : undefined;

  const guarded = await guardApiRoute(req, {
    profile: "web-ai",
    kind: "fresh",
    byokKey,
    consumeDailyBudget: false,
  });
  if (!guarded.ok) {
    return buildGuardErrorResponse(guarded);
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return corsJson(
      { ok: false, error: "Enter a question about this BuildCheck report." },
      { req, policy: "web", status: 400, headers: guarded.rateHeaders }
    );
  }
  if (question.length > MAX_QUESTION_LEN) {
    return corsJson(
      { ok: false, error: `Question exceeds ${MAX_QUESTION_LEN} characters.` },
      { req, policy: "web", status: 400, headers: guarded.rateHeaders }
    );
  }

  const reportId = typeof body.reportId === "string" ? body.reportId.trim() : "";
  let report: BuildCheckReport | null = null;
  if (reportId && isValidBuildCheckReportId(reportId)) {
    report = await getBuildCheckReportPermalink(reportId);
  }
  if (!report && body.report) {
    report = validateFallbackInlineReport(body.report);
  }

  if (!report) {
    return corsJson(
      {
        ok: false,
        error: "BuildCheck report could not be loaded for Q&A. Re-run or re-open a valid report.",
      },
      { req, policy: "web", status: 404, headers: guarded.rateHeaders }
    );
  }

  const history = sanitizeHistory(body.history);
  const lang = isSiteLanguage(body.lang) ? body.lang : "en";
  const apiKey = byokKey || process.env.VENICE_API_KEY?.trim() || "";
  const model =
    typeof body.veniceModel === "string" && body.veniceModel.trim()
      ? body.veniceModel.trim().slice(0, 80)
      : DEFAULT_VENICE_MODEL;

  const contextDossier = buildReportChatContext(report);
  const systemPrompt = [
    "You are SolShield BuildCheck Analyst, a strictly evidence-grounded forensic assistant.",
    "Answer the user's question ONLY using facts present in the BuildCheck Report Dossier below.",
    "Cite concrete figures, scores, addresses, statuses, and evidence fields directly from the dossier.",
    "If a detail is absent or unverified in the dossier, state explicitly that it was not observed in this scan — never invent or guess.",
    `Respond clearly and concisely in ${languageNames[lang]}. Keep addresses, tickers, and verdict codes unchanged.`,
    "",
    "--- BUILDCHECK REPORT DOSSIER ---",
    contextDossier,
    "--- END DOSSIER ---",
  ].join("\n");

  const encoder = new TextEncoder();
  const responseHeaders = {
    ...buildCorsHeaders(req, "web"),
    ...guarded.rateHeaders,
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  };

  const stream = new ReadableStream({
    async start(controller) {
      const writeLine = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      };

      const sendFallback = () => {
        const fallback = buildDeterministicChatFallback(report!, question, lang);
        writeLine({ d: fallback });
        writeLine({
          done: true,
          mode: "deterministic-fallback",
          model: "deterministic",
        });
      };

      try {
        if (!apiKey) {
          sendFallback();
          return;
        }

        const upstream = await fetch(`${VENICE_API_BASE_URL}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            stream: true,
            temperature: 0.2,
            max_tokens: 1200,
            venice_parameters: VENICE_ANSWER_ONLY,
            messages: [
              { role: "system", content: systemPrompt },
              ...history,
              { role: "user", content: question },
            ],
          }),
          signal: req.signal,
        });

        if (!upstream.ok || !upstream.body) {
          sendFallback();
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let emittedChars = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (typeof delta === "string" && delta.length > 0) {
                emittedChars += delta.length;
                writeLine({ d: delta });
              }
            } catch {
              // Ignore malformed SSE fragment
            }
          }
        }

        if (emittedChars === 0) {
          sendFallback();
          return;
        }

        writeLine({
          done: true,
          mode: "venice-live-api",
          model,
        });
      } catch (err) {
        if (req.signal.aborted) return;
        try {
          sendFallback();
        } catch {
          writeLine({
            error: err instanceof Error ? err.message : "Ask BuildCheck stream failed.",
          });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, { status: 200, headers: responseHeaders });
}
