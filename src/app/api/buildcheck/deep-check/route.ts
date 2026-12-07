import type { NextRequest } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "../../../../lib/api-guard";
import { getBuildCheckReportPermalink, isValidBuildCheckReportId } from "../../../../lib/buildcheck/report-store";
import { checkStakingLifecycle } from "../../../../lib/buildcheck/staking-deep-check";
import { corsJson, corsOptionsResponse } from "../../../../lib/cors";
import { mainnetSignature } from "../../../../lib/rings-receipt-input";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../../lib/bounded-json";
import { investigableBuildClaims } from "../../../../lib/buildcheck/claim-investigation";
import { runClaimInvestigation } from "../../../../lib/buildcheck/run-claim-investigation";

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
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 64 * 1024);
  } catch (err) {
    return err instanceof JsonBodyTooLargeError ? error(413, "Deep Check request is too large.") : error(400, "Enter a JSON object.");
  }
  const { claim, reportId } = body;
  if (typeof reportId !== "string" || !isValidBuildCheckReportId(reportId) ||
      (claim !== "staking" && claim !== "scanner" && claim !== "fee-flow")) {
    return error(400, "Choose a supported claim and a valid BuildCheck report ID.");
  }

  let signature: string | undefined;
  if (body.signature !== undefined) {
    if (claim !== "staking") return error(400, "A transaction signature is only supported for staking checks.");
    const parsed = typeof body.signature === "string" ? mainnetSignature(body.signature) : null;
    if (!parsed) return error(400, "Enter a Solana mainnet transaction signature or explorer transaction link.");
    signature = parsed;
  }

  const report = await getBuildCheckReportPermalink(reportId);
  if (!report || report.shareable === false) return error(404, "This shared BuildCheck report is unavailable or has expired.");
  if (activeChecks >= MAX_CONCURRENT_CHECKS) return error(429, "Deep Check is busy. Try again shortly.");

  activeChecks++;
  try {
    if (claim !== "staking") {
      if (!investigableBuildClaims(report).some(subject => subject.kind === claim)) {
        return error(409, "No matching project claim was recorded in this report.");
      }
      const investigation = await runClaimInvestigation(report, claim, 30_000, req.signal);
      return corsJson({ ok: true, investigation }, { req, policy: "web", headers });
    }
    const check = await checkStakingLifecycle(report, signature);
    if (!check) return error(409, "This report has no Solana staking claim to check.");
    return corsJson({ ok: true, check }, { req, policy: "web", headers });
  } finally {
    activeChecks--;
  }
}
