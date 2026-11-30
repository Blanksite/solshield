import { type NextRequest } from "next/server";
import { buildGuardErrorResponse, runGuardedCachedOperation } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { corsJson } from "@/lib/cors";
import { parseAgentRequest } from "@/lib/report-agent";
import { planReview } from "@/lib/report-agent-plan";

export async function POST(req: NextRequest) {
  let body;
  try { body = await readBoundedJsonObject(req, 1024); }
  catch (error) { return corsJson({ error: "Invalid review request." }, { req, policy: "web", status: error instanceof JsonBodyTooLargeError ? 413 : 400 }); }
  const input = parseAgentRequest(body);
  if (!input) return corsJson({ error: "Unknown review options." }, { req, policy: "web", status: 400 });
  const result = await runGuardedCachedOperation(req, {
    profile: "web-ai", namespace: "report-agent-v1", cacheKey: JSON.stringify(input),
    ttlMs: 3600_000, resolveTtlMs: value => value.source === "venice" ? 3600_000 : 0,
  }, () => planReview(input));
  if (!result.ok) return buildGuardErrorResponse(result);
  return corsJson(result.value, { req, policy: "web", headers: result.headers });
}
