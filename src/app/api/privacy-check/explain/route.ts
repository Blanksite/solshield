import { type NextRequest } from "next/server";
import { buildGuardErrorResponse, runGuardedCachedOperation } from "@/lib/api-guard";
import { corsJson } from "@/lib/cors";
import { explainRingVisibility, parsePrivacyQuestion } from "@/lib/rings-explanation";

export async function POST(req: NextRequest) {
  const input = parsePrivacyQuestion(await req.json().catch(() => null));
  if (!input) return corsJson({ error: "Expected a supported operation and question." }, { req, policy: "web", status: 400 });
  const result = await runGuardedCachedOperation(req, {
    profile: "web-ai", namespace: "rings-visibility-v1", cacheKey: input.operation + "-" + input.question,
    ttlMs: 3600_000, resolveTtlMs: value => value.source === "venice" ? 3600_000 : 0,
  }, () => explainRingVisibility(input.operation, input.question));
  if (!result.ok) return buildGuardErrorResponse(result);
  return corsJson(result.value, { req, policy: "web", headers: result.headers });
}
