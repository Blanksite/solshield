import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postChatHandler } from "../src/app/api/buildcheck/chat/route";
import { GET as getDeployersHandler } from "../src/app/api/buildcheck/deployers/route";
import { GET as getFeedHandler } from "../src/app/api/buildcheck/feed/route";
import { GET as getPulseHandler } from "../src/app/api/buildcheck/pulse/route";
import { GET as getShotHandler } from "../src/app/api/buildcheck/shot/[id]/route";
import { WarRoomDualAxisStrip } from "../src/components/buildcheck/WarRoomDualAxisStrip";
import { resetApiGuardState } from "../src/lib/api-guard";
import {
  archiveBuildCheckReport,
  closeBuildCheckArchive,
  getArchivedBuildCheckReport,
  getArchivedCoverScreenshot,
  queryArchivedDeployers,
  queryArchivedFeed,
  type ArchivePgClient,
} from "../src/lib/buildcheck/archive-store";
import {
  publicInteractiveProbes,
  selectSafeInteractiveCta,
} from "../src/lib/buildcheck/browser-receipts";
import {
  buildDeterministicChatFallback,
  buildReportChatContext,
  buildSuggestedQuestions,
} from "../src/lib/buildcheck/chat-context";
import {
  classifyLiquidityHealth,
  classifyPulseColumn,
  classifyPulseMomentum,
  fetchPulseRadarSnapshot,
} from "../src/lib/buildcheck/pulse-radar";
import {
  reportVerdictSlug,
  resolveDisplayVerdict,
} from "../src/lib/buildcheck/report-presentation";
import {
  getBuildCheckReportPermalink,
  saveBuildCheckReportPermalink,
} from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import {
  computeCombinedBuildHolderScore,
  computeOneClipDropPct,
  computeOneClipDumpImpact,
} from "../src/lib/buildcheck/war-room-metrics";
import { GUARD_COOKIE_NAME, signGuardToken } from "../src/lib/guard-token";
import { clearScanCache, getScanCacheDir } from "../src/lib/scan-cache";

function makeFixtureReport(
  id = "bc_phase_test1",
  overrides: Partial<BuildCheckReport> = {}
): BuildCheckReport {
  return {
    id,
    createdAt: "2026-11-30T00:00:00.000Z",
    elapsedMs: 3100,
    target: {
      rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      kind: "token_ca",
      mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      chainFamily: "solana",
    },
    evidenceVersion: 3,
    projectLink: { website: "confirmed", repository: "confirmed", evidence: "The README names this token address." },
    evidenceCoverage: {
      observed: 4,
      browserLabel: "Chromium",
      missing: [],
      tokenRiskLabel: "Low detected risk",
    },
    authenticityScore: 80,
    verdict: "VERIFIED_BUILD",
    headline: "Verified GitHub build aligned with domain and clean holder posture.",
    executiveSummary: "Active repo, revoked authorities, and clean distribution.",
    inferenceMode: "venice-live-api",
    modelsUsed: ["llama-3.3-70b"],
    visionSummary: "Live interactive dashboard observed.",
    privacyAttestation: "Zero Data Retention",
    componentScores: {
      codeProof: 84,
      chainProof: 86,
      domainProof: 76,
      holdersProof: 78,
      claimAlignment: 80,
    },
    claimsVsProof: [
      {
        claim: "Active codebase (Blanksite/solshield)",
        status: "VERIFIED",
        evidence: "Recent commits with CI tests and build manifest.",
        source: { label: "GitHub" },
      },
    ],
    verifiedSignals: ["Mint authority revoked", "Active TypeScript repository"],
    keyRedFlags: [],
    browser: {
      mode: "local-chromium",
      executableLabel: "Chromium",
      stops: [
        {
          url: "https://sol-shield.xyz",
          title: "SolShield",
          stepLabel: "Site · sol-shield.xyz",
          screenshotBase64: Buffer.from("fake-jpeg-bytes-for-test-1234567890-abcdef").toString(
            "base64"
          ),
          textExcerpt: "SolShield non-custodial security suite",
          outboundGithub: ["Blanksite/solshield"],
          outboundX: ["https://x.com/usesolshield"],
          outboundSolanaAddresses: ["CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx"],
          networkHosts: ["sol-shield.xyz"],
          xhrCount: 3,
          loadTimeMs: 800,
          hasPlaceholderCopy: false,
          statusCode: 200,
        },
      ],
      discoveredGithubRepos: ["Blanksite/solshield"],
      discoveredXUrls: [],
      discoveredSolanaAddresses: ["CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx"],
      discoveredWebsiteUrls: ["https://sol-shield.xyz"],
      totalXhrObserved: 3,
      notes: [],
    },
    github: {
      queried: true,
      exists: true,
      fullName: "Blanksite/solshield",
      url: "https://github.com/Blanksite/solshield",
      description: "SolShield",
      stars: 42,
      forks: 5,
      openIssues: 2,
      isFork: false,
      forkParent: null,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-11-30T00:00:00.000Z",
      ageDays: 180,
      ownerAccountAgeDays: 400,
      recentCommitCount: 25,
      uniqueAuthorCount: 2,
      burstCommitRatio: 0.2,
      topLanguages: ["TypeScript"],
      topLevelFiles: ["package.json", "src", "tests"],
      hasTestsOrCi: true,
      hasPackageManifest: true,
      signals: [],
    },
    domain: null,
    xPost: null,
    chain: {
      chainFamily: "solana",
      mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      tokenReport: null,
      dexPair: null,
      accountRecentTxCount: 25,
      deep: {
        metadata: {
          name: "SolShield",
          symbol: "SHIELD",
          description: "SolShield token",
          imageUrl: null,
          websites: ["https://sol-shield.xyz"],
          twitterUrl: "https://x.com/usesolshield",
          telegramUrl: null,
          launchpad: "pump.fun",
          createdAt: "2026-11-01T00:00:00.000Z",
        },
        market: {
          poolAddress: "Pool111111111111111111111111111111111111111",
          dexId: "raydium",
          priceUsd: 0.001,
          marketCapUsd: 1_000_000,
          fdvUsd: 1_000_000,
          liquidityUsd: 100_000,
          volume24hUsd: 250_000,
          priceChange5m: 6.2,
          priceChange1h: 14.5,
          priceChange6h: 22.0,
          priceChange24h: 45.0,
          buys1h: 60,
          sells1h: 30,
          buys24h: 300,
          sells24h: 150,
          lpLockedPct: 100,
          lpLockedUsd: 100_000,
        },
        holders: {
          score: 78,
          verdict: "OK",
          totalHolders: 1200,
          distribution: {
            insidersPct: 8,
            snipersPct: 4,
            burnedOrLockedPct: 50,
            devPct: 2,
            retailPct: 36,
          },
          clusters: [
            {
              clusterId: "cl_1",
              kind: "co_funded",
              label: "Co-funded wallets",
              funder: "Funder11111111111111111111111111111111111111",
              slot: 340_000_000,
              combinedPct: 12,
              wallets: [],
            },
          ],
          nodes: [],
          checks: [],
          flagsCount: 0,
          watchCount: 1,
          clearCount: 6,
          notes: [],
        },
        devHistory: {
          devAddress: "DevAddr111111111111111111111111111111111111",
          solBalance: 5.5,
          tokenHoldingPct: 2,
          coinsLaunchedCount: 3,
          flaggedCoinsCount: 0,
          launchedTokens: [],
          recentTxs: [],
        },
      },
    },
    ...overrides,
  };
}

describe("BuildCheck Phases 1–4 upgrades", () => {
  const prevEnv = { ...process.env };

  beforeEach(async () => {
    process.env.SOLSHIELD_API_SECRET = "test-phases-secret-1234567890";
    process.env.SOLSHIELD_CACHE_DIR = path.join(
      os.tmpdir(),
      `solshield-vitest-phases-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
    delete process.env.BUILDCHECK_ARCHIVE_DB;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.SOLSHIELD_DISABLE_DISK_CACHE;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.VENICE_API_KEY;
    resetApiGuardState();
    await clearScanCache();
  });

  afterEach(async () => {
    closeBuildCheckArchive();
    await clearScanCache();
    process.env = { ...prevEnv };
    resetApiGuardState();
  });

  // --- PHASE 1 ---
  it("resolves granular 6-level display verdicts without breaking BuildCheckVerdict", () => {
    expect(resolveDisplayVerdict(makeFixtureReport()).code).toBe("VERIFIED_BUILD");
    expect(reportVerdictSlug(makeFixtureReport())).toBe("verified-build");

    const critical = makeFixtureReport("bc_crit", {
      evidenceCoverage: {
        observed: 2,
        browserLabel: "Chromium",
        missing: [],
        tokenRiskLabel: "Critical",
      },
    });
    expect(resolveDisplayVerdict(critical).code).toBe("CRITICAL_RISK");

    const contradicted = makeFixtureReport("bc_contra", {
      verdict: "UNPROVEN_HYPE",
      authenticityScore: 48,
      claimsVsProof: [
        {
          claim: "Endpoint state",
          status: "CONTRADICTED",
          evidence: 'API returns cluster="devnet" vs Mainnet claim.',
          source: { label: "Browser JSON response" },
        },
      ],
    });
    expect(resolveDisplayVerdict(contradicted).code).toBe("CLAIM_CONTRADICTED");

    const partial = makeFixtureReport("bc_part", {
      verdict: "UNPROVEN_HYPE",
      authenticityScore: 60,
    });
    expect(resolveDisplayVerdict(partial).code).toBe("PARTIAL_PROOF");

    const unproven = makeFixtureReport("bc_hype", {
      verdict: "UNPROVEN_HYPE",
      authenticityScore: 44,
      github: null,
      claimsVsProof: [],
      componentScores: {
        codeProof: null,
        chainProof: 50,
        domainProof: null,
        holdersProof: 45,
        claimAlignment: 44,
      },
    });
    expect(resolveDisplayVerdict(unproven).code).toBe("UNPROVEN_HYPE");
  });

  it("computes constant-product 1-clip dump impact, combined score, and renders 3-second summary strip", () => {
    // 10% of $1M = $100K sold into $100K pool => (1 - (100/200)^2)*100 = 75%
    expect(computeOneClipDropPct(10, 1_000_000, 100_000)).toBe(75);
    expect(computeOneClipDropPct(0, 1_000_000, 100_000)).toBeNull();
    expect(computeOneClipDropPct(10, 1_000_000, 0)).toBeNull();

    const report = makeFixtureReport();
    const impact = computeOneClipDumpImpact(report);
    expect(impact).not.toBeNull();
    // Top cluster is 12% ($120k into $100k liq => 79.3%)
    expect(impact?.worstLabel).toBe("Top cluster");
    expect(impact?.worstStatus).toBe("flag");
    expect(impact?.worstDropPct).toBeCloseTo(79.3, 1);

    const combined = computeCombinedBuildHolderScore(report);
    expect(combined).toBeGreaterThanOrEqual(75);

    const html = renderToStaticMarkup(createElement(WarRoomDualAxisStrip, { report }));
    expect(html).toContain('data-testid="three-second-summary"');
    expect(html).toContain('data-testid="one-clip-dump-impact"');
    expect(html).toContain("/dev-lineage?wallet=DevAddr111111111111111111111111111111111111");
  });

  // --- PHASE 2 ---
  it("builds grounded Ask BuildCheck context and streams NDJSON deterministic fallback", async () => {
    const report = makeFixtureReport("bc_chat_01");
    await saveBuildCheckReportPermalink(report);

    const dossier = buildReportChatContext(report);
    expect(dossier).toContain("REPORT_ID: bc_chat_01");
    expect(dossier).toContain("ONE_CLIP_DUMP_IMPACT");
    expect(dossier).toContain("Blanksite/solshield");

    const suggestions = buildSuggestedQuestions(report);
    expect(suggestions.length).toBeGreaterThanOrEqual(3);

    const fallback = buildDeterministicChatFallback(report, "How risky are the holders and dump impact?");
    expect(fallback).toContain("1-clip dump impact");

    const cookie = await signGuardToken(Math.floor(Date.now() / 1000), "Vitest/1.0");
    const req = new NextRequest("http://localhost:3000/api/buildcheck/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "user-agent": "Vitest/1.0",
        cookie: `${GUARD_COOKIE_NAME}=${cookie}`,
      },
      body: JSON.stringify({
        reportId: "bc_chat_01",
        question: "Does the GitHub repo look legit?",
      }),
    });
    const res = await postChatHandler(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const rawText = await res.text();
    const frames = rawText
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { d?: string; done?: boolean; mode?: string });
    const fullAnswer = frames.map((f) => f.d || "").join("");
    expect(fullAnswer).toContain("Blanksite/solshield");
    expect(frames[frames.length - 1]).toMatchObject({
      done: true,
      mode: "deterministic-fallback",
    });
  });

  it.each([
    ["en", "stars", "1-clip dump impact"],
    ["id", "bintang", "satu penjualan besar"],
    ["nl", "sterren", "één grote verkoop"],
    ["fr", "étoiles", "vente massive"],
  ] as const)("answers the suggested questions in %s using the original evidence", (lang, stars, impact) => {
    const report = makeFixtureReport("bc_languages");
    const questions = buildSuggestedQuestions(report, lang);
    const githubQuestion = questions.find((question) => question.includes("GitHub"));
    expect(githubQuestion).toBeDefined();
    const repoAnswer = buildDeterministicChatFallback(report, githubQuestion!, lang);
    expect(repoAnswer.toLowerCase()).toContain(stars);
    expect(repoAnswer).toContain(report.github!.fullName);
    const holdersAnswer = buildDeterministicChatFallback(report, questions[0], lang);
    expect(holdersAnswer).toContain(impact);
  });

  // --- PHASE 3 ---
  it("permanently archives reports + cover screenshots and powers /feed, /deployers, and /shot/[id]", async () => {
    const report = makeFixtureReport("bc_arch_001");
    const saved = await saveBuildCheckReportPermalink(report);
    expect(saved.archived).toBe(true);
    expect(saved.seoPath).toBe("/buildcheck/c/bc_arch_001/verified-build");

    // Verify cover screenshot is stored & served while public JSON keeps screenshotBase64 empty
    const loaded = await getBuildCheckReportPermalink("bc_arch_001");
    expect(loaded?.coverScreenshotPath).toBe("/api/buildcheck/shot/bc_arch_001");
    expect(loaded?.browser.stops[0].screenshotBase64).toBe("");

    const shotRes = await getShotHandler(
      new NextRequest("http://localhost:3000/api/buildcheck/shot/bc_arch_001"),
      { params: Promise.resolve({ id: "bc_arch_001" }) }
    );
    expect(shotRes.status).toBe(200);
    expect(shotRes.headers.get("content-type")).toBe("image/jpeg");
    const shotBytes = Buffer.from(await shotRes.arrayBuffer());
    expect(shotBytes.toString("utf8")).toContain("fake-jpeg-bytes");

    // Verify Public Feed API
    const feedRes = await getFeedHandler(
      new NextRequest("http://localhost:3000/api/buildcheck/feed?chain=solana&preset=verified")
    );
    expect(feedRes.status).toBe(200);
    const feedJson = (await feedRes.json()) as {
      ok: boolean;
      items: Array<{ id: string; seoPath: string; displayVerdict: string }>;
      tally: { totalReports: number };
    };
    expect(feedJson.ok).toBe(true);
    expect(feedJson.items.some((i) => i.id === "bc_arch_001" && i.displayVerdict === "VERIFIED_BUILD")).toBe(
      true
    );
    expect(feedJson.tally.totalReports).toBeGreaterThanOrEqual(1);

    // A report saved before the token link check stays listed but loses its verified label and score.
    await saveBuildCheckReportPermalink(makeFixtureReport("bc_arch_old", { projectLink: undefined, verdict: "UNPROVEN_HYPE", authenticityScore: 69 }));
    const archive = new DatabaseSync(path.join(getScanCacheDir(), "buildcheck-archive.sqlite"));
    archive.prepare("UPDATE reports SET verdict='VERIFIED_BUILD', display_verdict='VERIFIED_BUILD', display_label='VERIFIED BUILD', build_score=92 WHERE id='bc_arch_old'").run();
    archive.close();
    const listed = async (query: string) => ((await (await getFeedHandler(
      new NextRequest("http://localhost:3000/api/buildcheck/feed?" + query))).json()) as { items: Array<Record<string, unknown>> }).items;
    expect((await listed("sort=highest")).find((item) => item.id === "bc_arch_old"))
      .toMatchObject({ verdict: "UNPROVEN_HYPE", displayVerdict: "PARTIAL_PROOF", displayLabel: "NEEDS NEW SCAN", buildScore: null });
    expect((await listed("verdict=VERIFIED_BUILD")).map((item) => item.id)).toEqual(["bc_arch_001"]);
    expect((await listed("sort=highest"))[0].id).toBe("bc_arch_001");

    // Regression: client default params with verdict=all / kind=all / chain=all must return archived rows
    const feedAllRes = await getFeedHandler(
      new NextRequest(
        "http://localhost:3000/api/buildcheck/feed?sort=latest&kind=all&chain=all&verdict=all&preset=any&limit=30"
      )
    );
    expect(feedAllRes.status).toBe(200);
    const feedAllJson = (await feedAllRes.json()) as {
      ok: boolean;
      items: Array<{ id: string }>;
      total: number;
    };
    expect(feedAllJson.ok).toBe(true);
    expect(feedAllJson.items.some((i) => i.id === "bc_arch_001")).toBe(true);
    expect(feedAllJson.total).toBeGreaterThanOrEqual(1);

    // Verify Deployers Leaderboard API
    const devRes = await getDeployersHandler(
      new NextRequest("http://localhost:3000/api/buildcheck/deployers?sort=verified")
    );
    expect(devRes.status).toBe(200);
    const devJson = (await devRes.json()) as {
      ok: boolean;
      items: Array<{ address: string; verifiedCount: number; checkedCount: number }>;
    };
    expect(devJson.ok).toBe(true);
    expect(devJson.items[0]).toMatchObject({
      address: "DevAddr111111111111111111111111111111111111",
      verifiedCount: 1,
      checkedCount: 2,
    });
  });

  // --- PHASE 4 ---
  it("classifies Pulse radar pools, attaches archived audits, and serves /api/buildcheck/pulse", async () => {
    expect(classifyPulseMomentum(6.5, 2)).toBe("PUMPING");
    expect(classifyPulseMomentum(-5.2, 1)).toBe("FALLING");
    expect(classifyPulseMomentum(1, 2)).toBe("FLAT");
    expect(classifyLiquidityHealth(3_000, 100_000)).toBe("LOW_LIQ");
    expect(classifyLiquidityHealth(10_000, 500_000)).toBe("THIN_LIQ");
    expect(classifyLiquidityHealth(80_000, 400_000)).toBe("DEEP_LIQ");
    expect(
      classifyPulseColumn({
        liquidityUsd: 70_000,
        volume1hUsd: 20_000,
        ageMinutes: 120,
        dexId: "raydium",
        priceChange1h: 5,
      })
    ).toBe("migrated");

    // Archive a report so Pulse enriches matching token with existingAudit badge
    await saveBuildCheckReportPermalink(makeFixtureReport("bc_pulse_link"));

    const mockGecko = vi.fn(async () =>
      Response.json({
        data: [
          {
            id: "solana_pool_1",
            attributes: {
              address: "Pool111111111111111111111111111111111111111",
              name: "SHIELD / SOL",
              base_token_price_usd: "0.001",
              fdv_usd: "1000000",
              reserve_in_usd: "120000",
              pool_created_at: new Date().toISOString(),
              price_change_percentage: { m5: "8.2", h1: "18.0", h24: "40.0" },
              volume_usd: { h1: "35000", h24: "180000" },
              transactions: { h1: { buys: 40, sells: 10 } },
            },
            relationships: {
              base_token: {
                data: { id: "solana_CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx" },
              },
              dex: { data: { id: "raydium" } },
            },
          },
        ],
        included: [
          {
            id: "solana_CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
            type: "token",
            attributes: {
              address: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
              name: "SolShield",
              symbol: "SHIELD",
              image_url: null,
            },
          },
        ],
      })
    );

    const snapshot = await fetchPulseRadarSnapshot("solana", {
      bypassCache: true,
      fetchImpl: mockGecko as typeof fetch,
    });
    expect(snapshot.counts.migrated).toBe(1);
    expect(snapshot.columns.migrated[0].existingAudit).toMatchObject({
      id: "bc_pulse_link",
      displayVerdict: "VERIFIED_BUILD",
    });

    // Cached snapshot should serve cleanly via GET /api/buildcheck/pulse without hitting network
    const pulseRes = await getPulseHandler(
      new NextRequest("http://localhost:3000/api/buildcheck/pulse?chain=solana")
    );
    expect(pulseRes.status).toBe(200);
    const pulseJson = (await pulseRes.json()) as { ok: boolean; counts: { migrated: number } };
    expect(pulseJson.ok).toBe(true);
    expect(pulseJson.counts.migrated).toBe(1);
  });

  it("strictly filters bounded interactive CTA probes against wallet, auth, financial, and cross-origin targets", () => {
    const origin = "https://example-dapp.test/";
    const picked = selectSafeInteractiveCta(origin, [
      { index: 0, label: "Connect Wallet", kind: "button" },
      { index: 1, label: "Buy Now", kind: "button" },
      { index: 2, label: "Sign In", kind: "button" },
      { index: 3, label: "Launch App", kind: "link", href: "https://evil.test/app" },
      { index: 4, label: "Launch App", kind: "link", href: "https://example-dapp.test/app?token=secret" },
      { index: 5, label: "Launch App", kind: "button" },
    ]);
    expect(picked).toEqual({ index: 5, label: "Launch App", kind: "button" });

    // Excluded social/code hosts never run interactive CTA probes
    expect(
      selectSafeInteractiveCta("https://github.com/org/repo", [
        { index: 0, label: "Explore", kind: "link", href: "https://github.com/explore" },
      ])
    ).toBeUndefined();

    // Sanitized probe receipts strip query strings and mask dynamic path values
    const sanitized = publicInteractiveProbes([
      {
        label: "Launch App",
        kind: "button",
        beforeUrl: "https://example-dapp.test/?ref=secret",
        afterUrl: "https://example-dapp.test/dashboard/private-id-99?token=abc",
        urlChanged: true,
        newXhrCount: 2,
        domDeltaChars: 420,
        outcome: "navigated",
      },
    ]);
    expect(sanitized?.[0]).toMatchObject({
      beforeUrl: "https://example-dapp.test/",
      afterUrl: "https://example-dapp.test/dashboard/:value",
      outcome: "navigated",
    });
    expect(JSON.stringify(sanitized)).not.toMatch(/secret|private-id-99|token=abc/);
  });

  it("persists to Neon Postgres + Vercel Blob (Option A) when configured and serves Blob CDN redirect", async () => {
    const report = makeFixtureReport("bc_neon_01");
    const rawCover = report.browser.stops[0].screenshotBase64;
    const executedSql: Array<{ text: string; params: unknown[] }> = [];
    const blobUploads: Array<{ pathname: string; contentType: string; bytes: number }> = [];

    let savedReportJson: string | null = null;
    let savedCoverUrl: string | null = null;

    const mockPg: ArchivePgClient = {
      query: async (text: string, params: unknown[] = []) => {
        executedSql.push({ text: text.trim(), params });
        if (text.startsWith("SELECT asks_count, cover_url FROM buildcheck_reports")) {
          return [];
        }
        if (text.startsWith("INSERT INTO buildcheck_reports")) {
          savedCoverUrl = (params[17] as string) || null;
          savedReportJson = String(params[20] || "");
          return [];
        }
        if (text.startsWith("SELECT report_json FROM buildcheck_reports")) {
          return savedReportJson ? [{ report_json: JSON.parse(savedReportJson) }] : [];
        }
        if (text.startsWith("SELECT cover_url FROM buildcheck_reports")) {
          return savedCoverUrl ? [{ cover_url: savedCoverUrl }] : [];
        }
        if (text.startsWith("SELECT COUNT(*)::int AS n FROM buildcheck_reports")) {
          return [{ n: 1 }];
        }
        if (text.includes("FROM buildcheck_reports") && text.includes("LIMIT")) {
          return [
            {
              id: "bc_neon_01",
              slug: "verified-build",
              target_kind: "token_ca",
              chain: "solana",
              address: report.target.mintAddress,
              symbol: "SHIELD",
              name: "SolShield",
              headline: report.headline,
              verdict: "VERIFIED_BUILD",
              display_verdict: "VERIFIED_BUILD",
              display_label: "VERIFIED BUILD",
              build_score: 80,
              holder_score: 78,
              combined_score: 79,
              one_clip_drop: 79.3,
              deployer_address: "DevAddr111111111111111111111111111111111111",
              asks_count: 1,
              cover_url: savedCoverUrl,
              created_at: report.createdAt,
            },
          ];
        }
        if (text.includes("total_reports")) {
          return [{ total_reports: 1, unique_targets: 1, last_24h: 1 }];
        }
        if (text.includes("FROM buildcheck_deployers")) {
          return [
            {
              address: "DevAddr111111111111111111111111111111111111",
              chain: "solana",
              checked_count: 1,
              verified_count: 1,
              flagged_count: 0,
              latest_symbol: "SHIELD",
              latest_mint: report.target.mintAddress,
              latest_report_id: "bc_neon_01",
              last_seen_at: report.createdAt,
            },
          ];
        }
        return [];
      },
    };

    const mockBlobPut = async (
      pathname: string,
      body: Buffer,
      options: { contentType: string }
    ) => {
      blobUploads.push({ pathname, contentType: options.contentType, bytes: body.length });
      return { url: `https://abc123.public.blob.vercel-storage.com/${pathname}` };
    };

    const archived = await archiveBuildCheckReport(report, rawCover, {
      pgClient: mockPg,
      blobPut: mockBlobPut,
    });
    expect(archived).toMatchObject({
      archived: true,
      backend: "neon",
      hasCover: true,
      coverUrl: "https://abc123.public.blob.vercel-storage.com/buildcheck/shots/bc_neon_01.jpg",
      slug: "verified-build",
    });
    expect(blobUploads).toHaveLength(1);
    expect(blobUploads[0].pathname).toBe("buildcheck/shots/bc_neon_01.jpg");
    expect(executedSql.some((q) => q.text.startsWith("CREATE TABLE IF NOT EXISTS buildcheck_reports"))).toBe(true);
    expect(executedSql.some((q) => q.text.startsWith("INSERT INTO buildcheck_deployers"))).toBe(true);

    const loaded = await getArchivedBuildCheckReport("bc_neon_01", { pgClient: mockPg });
    expect(loaded?.id).toBe("bc_neon_01");
    expect(loaded?.coverScreenshotPath).toBe(
      "https://abc123.public.blob.vercel-storage.com/buildcheck/shots/bc_neon_01.jpg"
    );

    const shot = await getArchivedCoverScreenshot("bc_neon_01", { pgClient: mockPg });
    expect(shot).toEqual({
      kind: "redirect",
      url: "https://abc123.public.blob.vercel-storage.com/buildcheck/shots/bc_neon_01.jpg",
    });

    const feed = await queryArchivedFeed({ chain: "solana" }, { pgClient: mockPg });
    expect(feed.backend).toBe("neon");
    expect(feed.items[0].coverScreenshotPath).toBe(
      "https://abc123.public.blob.vercel-storage.com/buildcheck/shots/bc_neon_01.jpg"
    );

    const deployers = await queryArchivedDeployers({ sort: "verified" }, { pgClient: mockPg });
    expect(deployers[0].verifiedCount).toBe(1);
  });
});
