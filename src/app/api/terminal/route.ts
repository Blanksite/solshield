import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { isSiteLanguage } from "@/lib/site-language";
import { answerQuestion, EXPLAIN_RESULT, type TerminalTurn } from "@/lib/terminal-answer";
import { warnVeniceFallback } from "@/lib/venice-params";
import { cleanFacts, looksLikeSecret } from "@/lib/wallet-terminal";

export const maxDuration = 30;

const MAX_QUESTION = 500;
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

function cleanHistory(value: unknown): TerminalTurn[] {
  return (Array.isArray(value) ? value : []).slice(-3).flatMap(item => {
    const question = text(item?.question, MAX_QUESTION), answer = text(item?.answer, 900);
    return question && answer && !looksLikeSecret(question) ? [{ question, answer }] : [];
  });
}

/** Answers one question about a check that the browser already ran. Nothing is stored. */
export async function POST(req: Request) {
  const apiKey = process.env.VENICE_API_KEY?.trim() ?? "";
  const guard = await guardApiRoute(req, { profile: "web-ai", kind: "fresh", consumeDailyBudget: Boolean(apiKey) });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 16_384);
  } catch (error) {
    return error instanceof JsonBodyTooLargeError ? json({ error: "Your message is too long." }, 413) : json({ error: "Invalid input." }, 400);
  }
  const facts = cleanFacts(body.facts);
  const explain = body.explain === true && facts !== null;
  const question = explain ? EXPLAIN_RESULT : text(body.question, MAX_QUESTION);
  if (!question) return json({ error: "Type a question first." }, 400);
  // The page already stops these. Check again so a recovery phrase can never reach the AI.
  if (looksLikeSecret(question)) return json({ error: "Never share a recovery phrase or private key." }, 400);
  if (!apiKey) return json({ answer: null });

  try {
    const lang = isSiteLanguage(body.lang) ? body.lang : "en";
    return json({ answer: await answerQuestion({ question, explain, facts, history: cleanHistory(body.history), lang, apiKey }) });
  } catch (error) {
    warnVeniceFallback("wallet terminal", error);
    return json({ answer: null });
  }
}
