import type { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "../../../../lib/api-guard";
import { getBuildCheckReportPermalink, isValidBuildCheckReportId } from "../../../../lib/buildcheck/report-store";
import { checkStakingLifecycle } from "../../../../lib/buildcheck/staking-deep-check";
import { corsJson, corsOptionsResponse } from "../../../../lib/cors";
import { mainnetSignature } from "../../../../lib/rings-receipt-input";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_CONCURRENT_CHECKS = 3;
let activeChecks = 0;

export function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function POST(req: NextRequest) {
  const guarded = await guardApiRoute(req, { profile: "buildcheck", kind: "fresh", consumeDailyBudget: false });
  if (!guarded.ok) return buildGuardErrorResponse(guarded);

  const headers = { ...guarded.rateHeaders, "Cache-Control": "no-store" };
  const error = (status: number, message: string) => corsJson({ ok: false, error: message }, { req, policy: "web", status, headers });
  const body: { reportId?: unknown; claim?: unknown; signature?: unknown } | null = await req.json().catch(() => null);
  if (!body || typeof body.reportId !== "string" || !isValidBuildCheckReportId(body.reportId) || body.claim !== "staking") {
    return error(400, "A valid BuildCheck report ID and the staking claim are required.");
  }

  let signature: string | undefined;
  if (body.signature !== undefined) {
    const parsed = typeof body.signature === "string" ? mainnetSignature(body.signature) : null;
    if (!parsed) return error(400, "Enter a Solana mainnet transaction signature or explorer transaction link.");
    signature = parsed;
  }

  const report = await getBuildCheckReportPermalink(body.reportId);
  if (!report || report.shareable === false) return error(404, "This shared BuildCheck report is unavailable or has expired.");
  if (activeChecks >= MAX_CONCURRENT_CHECKS) return error(429, "Deep Check is busy. Try again shortly.");

  activeChecks++;
  try {
    const check = await checkStakingLifecycle(report, signature);
    if (!check) return error(409, "This report has no Solana staking claim to check.");
    return corsJson({ ok: true, check }, { req, policy: "web", headers });
  } finally {
    activeChecks--;
  }
}
