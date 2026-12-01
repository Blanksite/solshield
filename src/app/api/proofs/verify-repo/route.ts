import { NextResponse } from "next/server";
import { checkRouteRateLimit, getClientIp } from "@/lib/api-guard";
import { collectGitHubForensics } from "@/lib/buildcheck/collectors";
import {
  normalizeGithubOwnerRepoInput,
  type LeanProofAuditReport,
  type VerifyLeanRepoPayload,
} from "@/lib/buildcheck/lean-audit";

export const runtime = "nodejs";
export const maxDuration = 30;

const CACHE_TTL_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 120;
const verifyCache = new Map<string, { expiresAt: number; payload: VerifyLeanRepoPayload }>();

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawRepo = url.searchParams.get("repo") || "";
  const ownerRepo = normalizeGithubOwnerRepoInput(rawRepo);

  if (!ownerRepo) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Enter a valid public GitHub repository (e.g. Blanksite/solshield or https://github.com/aeyakovenko/lean-svm).",
      },
      { status: 400 }
    );
  }

  const cacheKey = ownerRepo.toLowerCase();
  const now = Date.now();
  const cached = verifyCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { ...cached.payload, cached: true },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  }

  const clientIp = getClientIp(req);
  const rl = checkRouteRateLimit("web-tool", "fresh", clientIp, "web-session", now);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      { status: 429, headers: rl.headers }
    );
  }

  try {
    const gh = await collectGitHubForensics(ownerRepo);
    if (!gh.exists) {
      return NextResponse.json(
        {
          ok: false,
          error: gh.error || `Repository "${ownerRepo}" was not found or is private on GitHub.`,
        },
        { status: 404, headers: rl.headers }
      );
    }

    const leanAudit: LeanProofAuditReport = gh.leanAudit ?? {
      detected: false,
      status: "NOT_APPLICABLE",
      toolchain: null,
      lakefilePath: null,
      leanFileCount: 0,
      inspectedFileCount: 0,
      theoremCount: 0,
      lemmaCount: 0,
      sorryCount: 0,
      admitCount: 0,
      customAxiomCount: 0,
      unsafeCount: 0,
      hasLeanCiWorkflow: false,
      solanaLinkage: [],
      files: [],
      summary: "No Lean 4 toolchain, lakefile, or .lean modules were detected in this repository.",
    };

    const payload: VerifyLeanRepoPayload = {
      ok: true,
      cached: false,
      checkedAt: new Date().toISOString(),
      repo: {
        fullName: gh.fullName || ownerRepo,
        url: gh.url || `https://github.com/${ownerRepo}`,
        description: gh.description,
        stars: gh.stars,
        recentCommitCount: gh.recentCommitCount,
        topLanguages: gh.topLanguages,
        hasTestsOrCi: gh.hasTestsOrCi,
      },
      leanAudit,
    };

    if (verifyCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = verifyCache.keys().next().value;
      if (oldest) verifyCache.delete(oldest);
    }
    verifyCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, payload });

    return NextResponse.json(payload, {
      headers: {
        ...rl.headers,
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to inspect GitHub repository.",
      },
      { status: 500 }
    );
  }
}
