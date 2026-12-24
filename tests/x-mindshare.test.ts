import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildProofDispatch, formatSolShieldDispatchText } from "../src/lib/buildcheck/proof-dispatch";
import {
  MAX_REDIS_REPORT_BYTES,
  compactBuildCheckReportWithinBudget,
} from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport, XMindsharePost } from "../src/lib/buildcheck/types";
import {
  buildMindshareArchitectureTiles,
  computeSquarifiedTreemap,
} from "../src/lib/buildcheck/mindshare-architecture";
import {
  buildXMindshareQueries,
  classifyKolTier,
  collectSocialMindshare,
  computeMindshareBuildAlignment,
  detectShillSignals,
  extractProjectSocialAnchors,
} from "../src/lib/buildcheck/x-mindshare";

const SAMPLE_CHAIN: BuildCheckReport["chain"] = {
  mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
  tokenReport: {
    mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
    tokenProgram: "SPL Token",
    programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    isToken2022: false,
    isPumpFunSuffix: false,
    verifiedAsset: null,
    name: "SolShield",
    symbol: "SHIELD",
    decimals: 6,
    rawSupply: "1000000000000000",
    supplyUi: 1_000_000_000,
    mintAuthority: null,
    freezeAuthority: null,
    extensions: [],
    transferFeeBps: null,
    permanentDelegate: null,
    transferHookProgramId: null,
    defaultAccountState: null,
    topHolders: [],
    top5Pct: 12,
    top10Pct: 18,
    riskScore: 18,
    classification: "SAFE",
    recommendedAction: "VERIFIED_SAFE",
    executiveSummary: "Authorities revoked; spread healthy.",
    flags: [],
    slot: 300_000_000,
    latencyMs: 250,
    inferenceMode: "venice-live-api",
    privacyAttestation: "Venice Zero-Retention",
  },
  dexPair: {
    dexId: "pump",
    pairAddress: "pair1",
    pairUrl: "https://dexscreener.com/solana/pair1",
    liquidityUsd: 40_000,
    fdv: 200_000,
    volume24hUsd: 80_000,
    pairCreatedAt: null,
    pairAgeHours: 12,
    websites: ["https://sol-shield.xyz"],
    socials: [
      { type: "twitter", url: "https://x.com/pumpdotfun" },
      { type: "twitter", url: "https://x.com/usesolshield" },
    ],
  },
  accountRecentTxCount: 20,
};

function makeBaseReport(social: BuildCheckReport["social"] = null): BuildCheckReport {
  return {
    id: "bc_mind_01",
    createdAt: "2026-11-16T00:00:00.000Z",
    elapsedMs: 4100,
    target: {
      rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      kind: "token_ca",
      mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
    },
    authenticityScore: 78,
    verdict: "VERIFIED_BUILD",
    headline: "Open-source build verified with revoked authorities.",
    executiveSummary: "Public repo and live XHR verified alongside clean supply distribution.",
    inferenceMode: "venice-live-api",
    modelsUsed: ["llama-3.3-70b"],
    visionSummary: null,
    privacyAttestation: "Venice Zero-Retention",
    componentScores: {
      codeProof: 82,
      chainProof: 84,
      holdersProof: 76,
      domainProof: 75,
      claimAlignment: 74,
    },
    claimsVsProof: [],
    verifiedSignals: ["Public codebase active"],
    keyRedFlags: [],
    browser: {
      mode: "local-chromium",
      executableLabel: "Chromium",
      stops: [],
      discoveredGithubRepos: ["Blanksite/solshield"],
      discoveredXUrls: ["https://x.com/usesolshield"],
      discoveredSolanaAddresses: [],
      discoveredWebsiteUrls: ["https://sol-shield.xyz"],
      totalXhrObserved: 4,
      notes: [],
    },
    github: null,
    chain: null,
    domain: null,
    xPost: null,
    social,
  };
}

describe("X Mindshare & KOL Discourse Pulse", () => {
  const originalXBearer = process.env.X_BEARER_TOKEN;
  const originalVeniceKey = process.env.VENICE_API_KEY;

  beforeEach(() => {
    delete process.env.X_BEARER_TOKEN;
    delete process.env.VENICE_API_KEY;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalXBearer === undefined) delete process.env.X_BEARER_TOKEN;
    else process.env.X_BEARER_TOKEN = originalXBearer;
    if (originalVeniceKey === undefined) delete process.env.VENICE_API_KEY;
    else process.env.VENICE_API_KEY = originalVeniceKey;
  });

  it("classifies KOL tiers accurately by follower thresholds", () => {
    expect(classifyKolTier(120_000)).toBe("MEGA");
    expect(classifyKolTier(50_000)).toBe("MEGA");
    expect(classifyKolTier(24_500)).toBe("ALPHA");
    expect(classifyKolTier(2_500)).toBe("MID");
    expect(classifyKolTier(1_999)).toBe("MICRO");
    expect(classifyKolTier(0)).toBe("MICRO");
  });

  it("flags promo farms, cashtag spam, and duplicates while leaving clean commentary unflagged", () => {
    expect(
      detectShillSignals("Claim your free airdrop now! $AAA $BBB $CCC $DDD next 100x gem")
    ).toEqual(
      expect.arrayContaining(["MULTI_CASHTAG_SPAM", "AIRDROP_BAIT", "SHILL_CLICHE"])
    );

    expect(detectShillSignals("DM for promo / listing", 3)).toEqual(
      expect.arrayContaining(["PROMO_SOLICITATION", "COORDINATED_DUPLICATE"])
    );

    expect(
      detectShillSignals(
        "Tested SolShield on CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx — GitHub commits and Chromium XHR actually work."
      )
    ).toEqual([]);
  });

  it("builds unambiguous and cashtag-scoped X queries without generic platform handles", () => {
    const anchors = extractProjectSocialAnchors({
      target: {
        rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        kind: "token_ca",
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      },
      chain: SAMPLE_CHAIN,
      github: {
        queried: true,
        exists: true,
        fullName: "Blanksite/solshield",
        url: "https://github.com/Blanksite/solshield",
        description: null,
        stars: 12,
        forks: 2,
        openIssues: 0,
        isFork: false,
        forkParent: null,
        createdAt: null,
        updatedAt: null,
        ageDays: 40,
        ownerAccountAgeDays: 400,
        recentCommitCount: 20,
        uniqueAuthorCount: 2,
        burstCommitRatio: 0.2,
        topLanguages: ["TypeScript"],
        topLevelFiles: ["package.json"],
        hasTestsOrCi: true,
        hasPackageManifest: true,
        signals: [],
      },
      domain: {
        hostname: "sol-shield.xyz",
        registrableDomain: "sol-shield.xyz",
        rdapCreatedAt: null,
        domainAgeDays: 30,
        pageTitle: "SolShield",
        generatorHints: [],
        domainEval: {
          hostname: "sol-shield.xyz",
          status: "VERIFIED",
          riskScore: 0,
          riskLevel: "LOW",
          isAllowlisted: true,
          isPunycode: false,
          closestVerifiedBrand: null,
          matchedVerifiedDomain: "sol-shield.xyz",
          reasons: [],
        },
      },
    });

    expect(anchors.officialHandle).toBe("usesolshield");

    const queries = buildXMindshareQueries(anchors);
    expect(queries.length).toBe(2);
    expect(queries[0]).toContain("CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx");
    expect(queries[0]).toContain("@usesolshield");
    expect(queries[0]).toContain('"Blanksite/solshield"');
    expect(queries[0]).toContain("-is:retweet");
    // Ambiguous $SHIELD ticker must be scoped with crypto/Solana context
    expect(queries[1]).toContain("$SHIELD (");
    expect(queries[1]).toContain("solana");
  });

  it("classifies all Hype-vs-Build divergence quadrants deterministically", () => {
    expect(
      computeMindshareBuildAlignment({
        mindshareScore: 72,
        organicSignalPct: 85,
        skepticalPct: 10,
        shillNoisePct: 5,
        totalPostsSampled: 14,
        buildIntegrityScore: 80,
      }).quadrant
    ).toBe("CONVICTION_RUNNER");

    expect(
      computeMindshareBuildAlignment({
        mindshareScore: 34,
        organicSignalPct: 90,
        skepticalPct: 0,
        shillNoisePct: 0,
        totalPostsSampled: 4,
        buildIntegrityScore: 76,
      }).quadrant
    ).toBe("UNDERVALUED_BUILDER");

    expect(
      computeMindshareBuildAlignment({
        mindshareScore: 75,
        organicSignalPct: 60,
        skepticalPct: 10,
        shillNoisePct: 30,
        totalPostsSampled: 18,
        buildIntegrityScore: 30,
      }).quadrant
    ).toBe("NARRATIVE_OVERHEAT");

    expect(
      computeMindshareBuildAlignment({
        mindshareScore: 55,
        organicSignalPct: 80,
        skepticalPct: 48,
        shillNoisePct: 10,
        totalPostsSampled: 10,
        buildIntegrityScore: 70,
      }).quadrant
    ).toBe("CONTESTED_DISCOURSE");

    expect(
      computeMindshareBuildAlignment({
        mindshareScore: 8,
        organicSignalPct: 0,
        skepticalPct: 0,
        shillNoisePct: 0,
        totalPostsSampled: 0,
        buildIntegrityScore: 82,
      }).quadrant
    ).toBe("PRE_DISCOVERY");
  });

  it("collects real X API v2 + Venice AI synthesis while rejecting unrelated EVM noise", async () => {
    process.env.X_BEARER_TOKEN = "test-x-bearer";
    process.env.VENICE_API_KEY = "test-venice-key";

    const nowIso = new Date().toISOString();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("/2/users/by/username/")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "u_off",
              username: "usesolshield",
              name: "SolShield",
              verified: true,
              verified_type: "blue",
              created_at: "2025-01-01T00:00:00.000Z",
              description: "Solana firewall & BuildCheck",
              public_metrics: {
                followers_count: 4200,
                following_count: 110,
                tweet_count: 340,
                listed_count: 18,
              },
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/2/tweets/search/recent")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "1001",
                author_id: "u_kol1",
                created_at: nowIso,
                text: "$SHIELD @usesolshield actually executes live headless Chromium checks against GitHub code. Clean solana tooling.",
                public_metrics: {
                  like_count: 85,
                  retweet_count: 22,
                  reply_count: 14,
                  quote_count: 6,
                  bookmark_count: 31,
                  impression_count: 9500,
                },
              },
              {
                id: "1002",
                author_id: "u_skep",
                created_at: nowIso,
                text: "$SHIELD solana vault is devnet-only so far, waiting to see mainnet verification before sizing.",
                public_metrics: {
                  like_count: 19,
                  retweet_count: 2,
                  reply_count: 5,
                  quote_count: 1,
                  bookmark_count: 4,
                  impression_count: 1400,
                },
              },
              {
                id: "1003",
                author_id: "u_spam",
                created_at: nowIso,
                text: "$SHIELD $PEPE $BONK $WIF Claim your free airdrop now! Next 100x gem DM for promo",
                public_metrics: {
                  like_count: 1,
                  retweet_count: 0,
                  reply_count: 0,
                  quote_count: 0,
                  bookmark_count: 0,
                  impression_count: 50,
                },
              },
              {
                // EVM-only unrelated token sharing $SHIELD cashtag must be discarded
                id: "1004",
                author_id: "u_evm",
                created_at: nowIso,
                text: "$SHIELD on Ethereum Base CA 0x1234567890abcdef1234567890abcdef12345678 pumping!",
                public_metrics: {
                  like_count: 40,
                  retweet_count: 10,
                  reply_count: 2,
                  quote_count: 0,
                  bookmark_count: 0,
                  impression_count: 2000,
                },
              },
            ],
            includes: {
              users: [
                {
                  id: "u_kol1",
                  username: "sol_researcher",
                  name: "Sol Researcher",
                  verified: true,
                  public_metrics: { followers_count: 28_400 },
                },
                {
                  id: "u_skep",
                  username: "chain_skeptic",
                  name: "Chain Skeptic",
                  verified: false,
                  public_metrics: { followers_count: 3_100 },
                },
                {
                  id: "u_spam",
                  username: "promo_bot_99",
                  name: "Gem Caller",
                  verified: false,
                  public_metrics: { followers_count: 210 },
                },
                {
                  id: "u_evm",
                  username: "eth_alpha",
                  name: "ETH Alpha",
                  verified: false,
                  public_metrics: { followers_count: 5_000 },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("api.venice.ai")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    consensusSummary:
                      "KOLs praise SolShield's live browser XHR + GitHub auditing, while cautious traders note the policy vault remains devnet-scoped.",
                    bullThemes: ["Live Chromium XHR + GitHub commit verification works end-to-end"],
                    skepticQuestions: ["Policy vault still pending Solana Mainnet migration"],
                    topics: [
                      { n: "Live XHR & Build Proof", d: "Checking GitHub + Chromium execution", g: ["Builders", "XHR"] },
                      { n: "Mainnet Vault Readiness", d: "Debating devnet policy vault scope", g: ["Security", "Devnet"] },
                    ],
                    meta: {
                      "0": { t: 0, c: "DEV" },
                      "1": { t: 1, c: "SEC" },
                    },
                    postStances: [
                      { id: "1001", stance: "BULLISH", reason: "Validates live Chromium XHR architecture" },
                      { id: "1002", stance: "SKEPTICAL", reason: "Questions devnet-only vault scope" },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response("Not found", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const social = await collectSocialMindshare({
      target: {
        rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        kind: "token_ca",
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      },
      chain: SAMPLE_CHAIN,
      xPost: {
        url: "https://x.com/usesolshield/status/999",
        handle: "usesolshield",
        tweetId: "999",
        authorName: "SolShield",
        textContent: "SolShield live",
        extractedUrls: [],
        extractedSolanaAddresses: [],
        extractedGithubRepos: [],
        methodUsed: "oembed",
      },
      buildIntegrityScore: 78,
    });

    expect(social.source).toBe("hybrid");
    expect(social.officialProfile?.username).toBe("usesolshield");
    expect(social.officialProfile?.followersCount).toBe(4200);
    // EVM tweet 1004 should be filtered out -> 3 relevant posts remain
    expect(social.totalPostsSampled).toBe(3);
    expect(social.kolCount).toBe(2); // sol_researcher (ALPHA) + chain_skeptic (MID)
    expect(social.bullThemes[0]).toContain("Chromium XHR");
    expect(social.skepticQuestions[0]).toContain("Mainnet migration");
    expect(social.posts.find((p) => p.id === "1003")?.stance).toBe("SHILL_NOISE");
    expect(
      social.sentimentBreakdown.bullishPct +
        social.sentimentBreakdown.neutralPct +
        social.sentimentBreakdown.skepticalPct +
        social.sentimentBreakdown.shillNoisePct
    ).toBe(100);
    expect(social.mindshareScore).toBeGreaterThan(20);
  });

  it("prevents brand self-tweets from spoofing community mindshare", async () => {
    process.env.X_BEARER_TOKEN = "test-x-bearer";

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/2/users/by/username/")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "u_self",
              username: "myproject",
              name: "MyProject",
              verified: true,
              public_metrics: { followers_count: 15_000, tweet_count: 50 },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/2/tweets/search/recent")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "2001",
                author_id: "u_self",
                created_at: new Date().toISOString(),
                text: "@myproject shipping huge bullish based updates daily!",
                public_metrics: {
                  like_count: 900,
                  retweet_count: 300,
                  reply_count: 50,
                  quote_count: 20,
                  bookmark_count: 100,
                  impression_count: 80_000,
                },
              },
            ],
            includes: {
              users: [
                {
                  id: "u_self",
                  username: "myproject",
                  name: "MyProject",
                  verified: true,
                  public_metrics: { followers_count: 15_000 },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response("Not found", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const social = await collectSocialMindshare({
      target: {
        rawInput: "https://x.com/myproject",
        kind: "x_profile",
        normalizedUrl: "https://x.com/myproject",
      },
      buildIntegrityScore: 80,
    });

    expect(social.totalPostsSampled).toBe(1);
    expect(social.mindshareScore).toBeLessThanOrEqual(16);
    expect(social.quadrant).toBe("PRE_DISCOVERY");
    expect(social.consensusSummary).toContain("awaiting independent trader & KOL");
  });

  it("trims oversized social arrays safely within Redis budget and wires Proof Dispatch", () => {
    const bigPosts: XMindsharePost[] = Array.from({ length: 25 }, (_, i) => ({
      id: `p_${i}`,
      url: `https://x.com/user_${i}/status/${i}`,
      text: "x".repeat(550),
      createdAt: "2026-11-15T12:00:00.000Z",
      authorUsername: `user_${i}`,
      authorName: `User ${i}`,
      authorVerified: i < 5,
      authorVerifiedType: null,
      authorFollowers: 3000 + i * 100,
      authorTier: "MID",
      likeCount: 10,
      retweetCount: 2,
      replyCount: 1,
      quoteCount: 0,
      bookmarkCount: 1,
      impressionCount: 500,
      engagementScore: 50 - i,
      stance: "BULLISH",
      stanceReason: "Positive review",
      shillFlags: [],
      isKol: true,
    }));

    const hugeReport = makeBaseReport({
      source: "hybrid",
      fetchedAt: "2026-11-16T00:00:00.000Z",
      queriesUsed: ["@usesolshield -is:retweet"],
      officialProfile: null,
      mindshareScore: 68,
      momentum: "ACTIVE",
      quadrant: "CONVICTION_RUNNER",
      quadrantLabel: "CONVICTION ALIGNMENT",
      quadrantSummary: "High organic chatter aligned with code proof.",
      totalPostsSampled: 25,
      uniqueAuthors: 25,
      kolCount: 25,
      totalImpressions: 12500,
      totalEngagement: 350,
      organicSignalPct: 100,
      sentimentBreakdown: {
        bullishPct: 80,
        neutralPct: 15,
        skepticalPct: 5,
        shillNoisePct: 0,
      },
      consensusSummary: "Strong builder alignment.",
      bullThemes: ["Real Chromium execution"],
      skepticQuestions: [],
      topVoices: bigPosts.slice(0, 8),
      posts: bigPosts,
      dailyBuckets: [{ date: "2026-11-15", postCount: 25, uniqueAuthors: 25, kolCount: 25, engagementTotal: 350 }],
      errorNote: null,
    });

    // Force Pass 3 + Pass 4 budget cascade (claims survive Pass 2; massive xPost pushes Pass 3 over 450KB into Pass 4)
    hugeReport.executiveSummary = "E".repeat(200_000);
    hugeReport.claimsVsProof = Array.from({ length: 8 }, (_, idx) => ({
      claim: `Claim ${idx}`,
      status: "VERIFIED" as const,
      evidence: "V".repeat(48_000),
    }));
    hugeReport.xPost = {
      url: "https://x.com/usesolshield/status/999",
      handle: "usesolshield",
      tweetId: "999",
      authorName: "SolShield",
      textContent: "X".repeat(150_000),
      extractedUrls: [],
      extractedSolanaAddresses: [],
      extractedGithubRepos: [],
      methodUsed: "oembed",
    };

    const compacted = compactBuildCheckReportWithinBudget(hugeReport);
    expect(
      Buffer.byteLength(JSON.stringify(compacted), "utf8")
    ).toBeLessThanOrEqual(MAX_REDIS_REPORT_BYTES);
    expect(compacted.social?.mindshareScore).toBe(68);
    expect(compacted.social?.posts.length).toBeLessThanOrEqual(5);
    expect(compacted.social?.topVoices.length).toBeLessThanOrEqual(4);

    const dispatch = buildProofDispatch(hugeReport);
    expect(dispatch.mindshareLine).toContain("Mindshare 68/100");
    expect(dispatch.mindshareLine).toContain("25 KOLs");
    expect(dispatch.mindshareLine).toContain("0% promo");
    expect(formatSolShieldDispatchText(hugeReport)).toContain("X MINDSHARE: Mindshare 68/100");
  });

  it("computes Mindshare Architecture treemap clusters across all 4 lenses, timeframes & squarified rects", () => {
    const nowMs = Date.parse("2026-11-16T02:00:00.000Z");
    const sampleSocial: NonNullable<BuildCheckReport["social"]> = {
      source: "hybrid",
      fetchedAt: "2026-11-16T02:00:00.000Z",
      queriesUsed: ["$SHIELD solana -is:retweet"],
      officialProfile: {
        id: "u0",
        username: "usesolshield",
        name: "SolShield",
        verified: true,
        verifiedType: "blue",
        followersCount: 180,
        followingCount: 10,
        tweetCount: 70,
        listedCount: 1,
        createdAt: "2026-11-12T00:00:00.000Z",
        accountAgeDays: 4,
        tier: "MICRO",
        profileImageUrl: null,
        description: "Pre-sign firewall",
      },
      mindshareScore: 62,
      momentum: "ACTIVE",
      quadrant: "CONVICTION_RUNNER",
      quadrantLabel: "CONVICTION ALIGNMENT",
      quadrantSummary: "High organic mindshare aligned with build proof.",
      totalPostsSampled: 4,
      uniqueAuthors: 4,
      kolCount: 2,
      totalImpressions: 12_000,
      totalEngagement: 320,
      organicSignalPct: 75,
      sentimentBreakdown: { bullishPct: 50, neutralPct: 0, skepticalPct: 25, shillNoisePct: 25 },
      consensusSummary: "Builders validate GitHub commits while skeptics watch mainnet timeline.",
      bullThemes: ["Real pre-sign firewall"],
      skepticQuestions: ["When mainnet upgrade"],
      topicCatalog: [
        { name: "Pre-Sign Security & Audits", description: "Verifying drainers & clusters", tags: ["Security", "Audit"] },
        { name: "Core Build & GitHub", description: "Shipping open-source code", tags: ["Builders", "Devs"] },
      ],
      topVoices: [],
      posts: [
        {
          id: "t1",
          url: "https://x.com/builder1/status/1",
          text: "$SHIELD GitHub repo + open source Chromium build verification works cleanly.",
          createdAt: "2026-11-15T20:00:00.000Z",
          authorUsername: "builder1",
          authorName: "Builder One",
          authorVerified: true,
          authorVerifiedType: "blue",
          authorFollowers: 18_000,
          authorTier: "ALPHA",
          likeCount: 120,
          retweetCount: 30,
          replyCount: 12,
          quoteCount: 4,
          bookmarkCount: 25,
          impressionCount: 6000,
          engagementScore: 420,
          stance: "BULLISH",
          stanceReason: "Build proof",
          shillFlags: [],
          isKol: true,
          topicName: "Core Build & GitHub",
          authorCohort: "BUILDERS",
        },
        {
          id: "t2",
          url: "https://x.com/auditor2/status/2",
          text: "$SHIELD firewall caught simulation drainer in pre-sign check, solid security.",
          createdAt: "2026-11-15T18:00:00.000Z",
          authorUsername: "auditor2",
          authorName: "Sec Scout",
          authorVerified: true,
          authorVerifiedType: "blue",
          authorFollowers: 6_500,
          authorTier: "MID",
          likeCount: 60,
          retweetCount: 10,
          replyCount: 5,
          quoteCount: 1,
          bookmarkCount: 8,
          impressionCount: 3200,
          engagementScore: 220,
          stance: "BULLISH",
          stanceReason: "Security utility",
          shillFlags: [],
          isKol: true,
          topicName: "Pre-Sign Security & Audits",
          authorCohort: "SECURITY",
        },
        {
          id: "t3",
          url: "https://x.com/skeptic3/status/3",
          text: "Need mainnet policy vault upgrade soon before calling $SHIELD finished.",
          createdAt: "2026-11-13T10:00:00.000Z",
          authorUsername: "skeptic3",
          authorName: "Skeptic Three",
          authorVerified: false,
          authorVerifiedType: null,
          authorFollowers: 900,
          authorTier: "MICRO",
          likeCount: 12,
          retweetCount: 2,
          replyCount: 4,
          quoteCount: 0,
          bookmarkCount: 1,
          impressionCount: 700,
          engagementScore: 45,
          stance: "SKEPTICAL",
          stanceReason: "Vault readiness",
          shillFlags: [],
          isKol: false,
          topicName: "Pre-Sign Security & Audits",
          authorCohort: "ALPHA_KOL",
        },
        {
          id: "t4",
          url: "https://x.com/spam4/status/4",
          text: "Claim free airdrop $SHIELD $AAA $BBB $CCC 100x gem",
          createdAt: "2026-11-12T10:00:00.000Z",
          authorUsername: "spam4",
          authorName: "Promo Account",
          authorVerified: false,
          authorVerifiedType: null,
          authorFollowers: 150,
          authorTier: "MICRO",
          likeCount: 1,
          retweetCount: 0,
          replyCount: 0,
          quoteCount: 0,
          bookmarkCount: 0,
          impressionCount: 50,
          engagementScore: 5,
          stance: "SHILL_NOISE",
          stanceReason: "Airdrop spam",
          shillFlags: ["AIRDROP_BAIT"],
          isKol: false,
        },
      ],
      dailyBuckets: [],
      errorNote: null,
    };

    const topicsRes = buildMindshareArchitectureTiles({
      social: sampleSocial,
      lens: "topics",
      timeframe: "7d",
      weightMode: "relative",
      nowMs,
    });
    expect(topicsRes.tiles.length).toBeGreaterThanOrEqual(2);
    const totalPct = topicsRes.tiles.reduce((s, t) => s + t.sharePct, 0);
    expect(Math.round(totalPct * 10) / 10).toBe(100);

    const cohortsRes = buildMindshareArchitectureTiles({
      social: sampleSocial,
      lens: "cohorts",
      timeframe: "7d",
      weightMode: "posts",
      nowMs,
    });
    expect(cohortsRes.tiles.map((t) => t.title)).toEqual(
      expect.arrayContaining(["Builders & Core Devs", "On-Chain Security & Audits"])
    );

    const accountsRes = buildMindshareArchitectureTiles({
      social: sampleSocial,
      lens: "accounts",
      timeframe: "7d",
      weightMode: "relative",
      nowMs,
    });
    expect(accountsRes.tiles[0].title).toBe("@builder1");

    const driversRes = buildMindshareArchitectureTiles({
      social: sampleSocial,
      lens: "drivers",
      timeframe: "24h",
      weightMode: "relative",
      nowMs,
    });
    // In 24h window only t1 and t2 fall within 24h of nowMs
    expect(driversRes.scopedPosts).toHaveLength(2);

    const filteredRes = buildMindshareArchitectureTiles({
      social: sampleSocial,
      lens: "topics",
      timeframe: "7d",
      weightMode: "relative",
      searchQuery: "Security",
      nowMs,
    });
    expect(filteredRes.tiles.length).toBe(1);
    expect(filteredRes.tiles[0].title).toContain("Security");

    const rects = computeSquarifiedTreemap(cohortsRes.tiles);
    expect(rects).toHaveLength(cohortsRes.tiles.length);
    for (const r of rects) {
      expect(r.wPct).toBeGreaterThan(0);
      expect(r.hPct).toBeGreaterThan(0);
      expect(r.xPct + r.wPct).toBeLessThanOrEqual(100.01);
      expect(r.yPct + r.hPct).toBeLessThanOrEqual(100.01);
    }
  });

  describe("promotion is separated from real discussion", () => {
    const MINT = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
    const OTHER_MINT = "56GLyLm9Aix4b55PxoYM6uhY51WPjUYLmjXkNPLepump";

    type FakePost = { author: string; followers: number; views: number; likes?: number; text: string };

    function stubX(posts: FakePost[], options: { venice?: (body: string) => Response } = {}) {
      const calls = { queries: [] as string[], venice: [] as string[] };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(typeof input === "string" ? input : input.toString());
          if (url.hostname === "api.venice.ai") {
            calls.venice.push(String(init?.body));
            return options.venice?.(String(init?.body)) ?? new Response("{}", { status: 500 });
          }
          if (url.pathname.includes("/users/by/username/")) {
            return new Response(
              JSON.stringify({ data: { id: "u_off", username: "usesolshield", name: "SolShield", public_metrics: { followers_count: 480 } } })
            );
          }
          calls.queries.push(url.searchParams.get("query") || "");
          return new Response(
            JSON.stringify({
              data: posts.map((post, index) => ({
                id: String(5000 + index),
                author_id: post.author,
                created_at: new Date().toISOString(),
                text: post.text,
                public_metrics: { like_count: post.likes ?? 0, impression_count: post.views },
              })),
              includes: {
                users: posts.map((post) => ({
                  id: post.author,
                  username: post.author,
                  name: post.author,
                  public_metrics: { followers_count: post.followers },
                })),
              },
            })
          );
        })
      );
      return calls;
    }

    const scan = () =>
      collectSocialMindshare({
        target: { rawInput: MINT, kind: "token_ca", mintAddress: MINT },
        chain: SAMPLE_CHAIN,
        buildIntegrityScore: 95,
      });

    it.each([
      ["CALL_PROMO", `2X up from my call on $SHIELD\nCA\n${MINT}`],
      ["CALL_PROMO", `Watch you entry now on.\n${MINT}`],
      ["CALL_PROMO", `Cooked 2x on $SHIELD. Dm me TG on https://t.co/a ${MINT}`],
      ["STREAM_PROMO", `stream is on\n$SHIELD\nCA: ${MINT}`],
      ["STREAM_PROMO", `devv streamm happening nowww. CA: ${MINT}`],
      ["PRICE_ALERT", "$SHIELD has advanced from $26K to $84K, approximately 3.2x growth"],
      ["ADDRESS_ONLY", `$SHIELD ${MINT} https://t.co/a`],
      ["AIRDROP_BAIT", "Your $SHIELD holdings could count. Check your allocation! View your reward estimate"],
    ])("flags %s", (flag, text) => {
      expect(detectShillSignals(text)).toContain(flag);
    });

    it.each([
      `Bought the 2 verified ones on their launchpad $SHIELD 5k mc ${MINT}`,
      `@usesolshield @VeniceAI This is your ca right? On bond site ${MINT}`,
      "$SOL, $KING, $BONK and $ETH. Phantom was simply showing people how to manage their token list.",
      "Beware: a fake page asks you to claim your airdrop. Never connect wallet to claim.",
      "We had our call with the Venice team today, more soon.",
      "Are you going to stream this live tomorrow?",
    ])("leaves ordinary posts alone: %s", (text) => {
      expect(detectShillSignals(text)).toEqual([]);
    });

    it("does not let call groups buy a score, a KOL count or a conviction label", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      stubX([
        { author: "holder_a", followers: 7000, views: 2800, likes: 14, text: `Bought $SHIELD at 5k mc ${MINT}` },
        ...Array.from({ length: 9 }, (_, index) => ({
          author: `caller_${index}`,
          followers: 5000 + index,
          views: 50,
          text: `${index + 2}X up from my call on $SHIELD ${MINT}`,
        })),
      ]);
      const social = await scan();
      expect(social.sentimentBreakdown.shillNoisePct).toBe(90);
      expect(social.kolCount).toBe(1);
      expect(social.mindshareScore).toBeLessThan(35);
      expect(social.quadrantLabel).toBe("QUIET BUILDER");
      expect(social.quadrantSummary).toContain("promotional");
      expect(social.posts[0].authorUsername).toBe("holder_a");
      expect(social.topVoices.every((post) => post.stance !== "SHILL_NOISE")).toBe(true);
      expect(social.consensusSummary).toContain("9 promotional");

      const { tiles } = buildMindshareArchitectureTiles({ social, lens: "cohorts", timeframe: "7d", weightMode: "posts" });
      expect(tiles.find((tile) => tile.title === "Promo & Shill Noise")?.postCount).toBe(9);
    });

    it("does not let unseen spam lower or relabel a project people really discuss", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      const real = Array.from({ length: 8 }, (_, index) => ({
        author: `writer_${index}`,
        followers: 20_000 + index,
        views: 3000,
        likes: 40,
        text: `Tried the $SHIELD extension on Solana today, note ${index}`,
      }));
      stubX(real);
      const clean = await scan();
      stubX([
        ...real,
        ...Array.from({ length: 12 }, (_, index) => ({
          author: `spam_${index}`,
          followers: 3,
          views: 2,
          text: `devv streamm happening nowww. CA: ${MINT}`,
        })),
      ]);
      const attacked = await scan();
      expect(attacked.mindshareScore).toBe(clean.mindshareScore);
      expect(attacked.sentimentBreakdown.shillNoisePct).toBe(60);
      expect(attacked.quadrantLabel).toBe("CONVICTION ALIGNMENT");
    });

    it("runs the second search when spam fills the first one, and leaves the brand's own posts out", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      const calls = stubX(
        Array.from({ length: 12 }, (_, index) => ({
          author: `caller_${index}`,
          followers: 4000,
          views: 40,
          text: `join the stream $SHIELD CA: ${MINT} #${index}`,
        }))
      );
      await scan();
      expect(calls.queries).toHaveLength(2);
      expect(calls.queries[0]).toContain("-from:usesolshield");
      expect(calls.queries[1]).toContain(`-${MINT}`);
    });

    it("ignores posts that borrow the ticker to push another token", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      stubX([
        { author: "copycat", followers: 60, views: 300, text: `solana:${OTHER_MINT} the real one behind $SHIELD solana` },
        { author: "holder_a", followers: 900, views: 200, text: `Comparing $SHIELD ${MINT} with ${OTHER_MINT}` },
      ]);
      const social = await scan();
      expect(social.posts.map((post) => post.authorUsername)).toEqual(["holder_a"]);
    });

    it("does not count scanner bots as people", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      stubX([
        { author: "holder_a", followers: 900, views: 200, text: `Comparing $SHIELD ${MINT} with others` },
        { author: "TokenMemesScan", followers: 4800, views: 9000, likes: 50, text: `Paid update detected $SHIELD ${MINT} holders 146` },
        { author: "someproofbot", followers: 10_000, views: 9000, likes: 50, text: `$SHIELD total 60/100 ${MINT} working product` },
      ]);
      const withBots = await scan();
      stubX([{ author: "holder_a", followers: 900, views: 200, text: `Comparing $SHIELD ${MINT} with others` }]);
      const withoutBots = await scan();
      expect(withBots.mindshareScore).toBe(withoutBots.mindshareScore);
      expect(withBots.kolCount).toBe(0);
      expect(withBots.consensusSummary).toContain("1 organic from 1 account");
      expect(withBots.consensusSummary).toContain("2 from automated accounts");
    });

    it("drops calls for a different token that shares the ticker", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      stubX([
        { author: "caller_a", followers: 4900, views: 100, text: "Amazing 2x up on my call on $SHIELD Ca..... E76ir2WMG221cu7TYxWUB8hPRWNH6se8UYu41QAgWZut #solana" },
        { author: "holder_a", followers: 900, views: 200, text: `Comparing $SHIELD with others Ca&gt;&gt; ${MINT}` },
      ]);
      expect((await scan()).posts.map((post) => post.authorUsername)).toEqual(["holder_a"]);
    });

    it("uses a platform handle only for the platform's own token", () => {
      const anchorsFor = (mintAddress: string) =>
        extractProjectSocialAnchors({
          target: { rawInput: mintAddress, kind: "token_ca", mintAddress },
          browserXUrls: ["https://x.com/JupiterExchange"],
        });
      expect(anchorsFor("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN").officialHandle).toBe("JupiterExchange");
      expect(anchorsFor(MINT).officialHandle).toBeNull();
    });

    it("asks Venice without hidden reasoning and only about posts the rules left open", async () => {
      process.env.X_BEARER_TOKEN = "test-x-bearer";
      process.env.VENICE_API_KEY = "test-venice-key";
      const calls = stubX(
        [
          { author: "holder_a", followers: 900, views: 200, text: `Bought $SHIELD ${MINT} for the extension` },
          { author: "caller_a", followers: 5000, views: 50, text: `3X up from my call on $SHIELD ${MINT}` },
        ],
        {
          venice: () =>
            new Response(
              JSON.stringify({
                choices: [{ message: { content: JSON.stringify({ consensusSummary: "One holder likes the extension.", stances: { "0": "B" } }) } }],
              })
            ),
        }
      );
      const social = await scan();
      const body = JSON.parse(calls.venice[0]);
      expect(body.venice_parameters.disable_thinking).toBe(true);
      expect(body.messages[1].content).toContain("holder_a");
      expect(body.messages[1].content).not.toContain("caller_a");
      expect(social.source).toBe("hybrid");
      expect(social.posts.map((post) => post.stance)).toEqual(["BULLISH", "SHILL_NOISE"]);
      expect(social.consensusSummary).toContain("1 of 2 sampled posts look promotional");
    });

    it("does not call an unscored build proven or unproven", () => {
      const loud = { mindshareScore: 80, organicSignalPct: 90, skepticalPct: 0, shillNoisePct: 10, totalPostsSampled: 15 };
      expect(computeMindshareBuildAlignment({ ...loud, buildIntegrityScore: null }).quadrantLabel).toBe("BUILD NOT SCORED");
      expect(computeMindshareBuildAlignment({ ...loud, buildIntegrityScore: 57 }).quadrantLabel).toBe("HYPE AHEAD OF PROOF");
      expect(
        computeMindshareBuildAlignment({ ...loud, mindshareScore: 12, shillNoisePct: 80, buildIntegrityScore: 30 }).quadrantLabel
      ).toBe("MOSTLY PROMO");
    });
  });

  it("skips secondary cashtag search and redundant profile lookup when primary search is rich", async () => {
    process.env.X_BEARER_TOKEN = "test-x-bearer";

    const requestedUrls: string[] = [];
    const nowIso = new Date().toISOString();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);

      if (url.includes("/2/tweets/search/recent")) {
        const tweets = Array.from({ length: 8 }, (_, idx) => ({
          id: String(3000 + idx),
          author_id: idx === 0 ? "u_official" : `u_${idx}`,
          created_at: nowIso,
          text:
            idx === 0
              ? "@usesolshield live BuildCheck v2 update"
              : `$SHIELD @usesolshield review thread #${idx} on Solana`,
          public_metrics: {
            like_count: 20 + idx,
            retweet_count: 5,
            reply_count: 2,
            quote_count: 1,
            bookmark_count: 3,
            impression_count: 1200,
          },
        }));
        const users = tweets.map((tw, idx) => ({
          id: tw.author_id,
          username: idx === 0 ? "usesolshield" : `trader_${idx}`,
          name: idx === 0 ? "SolShield" : `Trader ${idx}`,
          verified: idx === 0,
          created_at: "2025-01-01T00:00:00.000Z",
          public_metrics: { followers_count: idx === 0 ? 4200 : 2500 + idx * 100 },
        }));

        return new Response(
          JSON.stringify({ data: tweets, includes: { users } }),
          { status: 200 }
        );
      }

      return new Response("Unexpected network call", { status: 500 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const social = await collectSocialMindshare({
      target: {
        rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        kind: "token_ca",
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      },
      chain: SAMPLE_CHAIN,
    });

    const searchUrls = requestedUrls.filter((u) => u.includes("/2/tweets/search/recent"));
    const userLookupUrls = requestedUrls.filter((u) => u.includes("/2/users/by/username/"));

    expect(searchUrls).toHaveLength(1);
    expect(searchUrls[0]).toContain("max_results=15");
    expect(userLookupUrls).toHaveLength(0);
    expect(social.officialProfile?.username).toBe("usesolshield");
    expect(social.officialProfile?.followersCount).toBe(4200);
    expect(social.totalPostsSampled).toBe(8);
  });

  it("aborts secondary query and profile lookup when primary X search returns 402 credits depleted", async () => {
    process.env.X_BEARER_TOKEN = "test-x-bearer";

    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      return new Response("CreditsDepleted", { status: 402 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const social = await collectSocialMindshare({
      target: {
        rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        kind: "token_ca",
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      },
      chain: SAMPLE_CHAIN,
    });

    expect(requestedUrls).toHaveLength(1);
    expect(social.source).toBe("unavailable");
    expect(social.errorNote).toContain("credits depleted");
  });

  it("supports on-demand Mindshare enrichment on report with null initial social state", async () => {
    const baseReport = makeBaseReport(null);
    expect(baseReport.social).toBeNull();

    const social = await collectSocialMindshare({
      target: baseReport.target,
      chain: baseReport.chain,
    });

    const alignment = computeMindshareBuildAlignment({
      mindshareScore: social.mindshareScore,
      organicSignalPct: social.organicSignalPct,
      skepticalPct: social.sentimentBreakdown.skepticalPct,
      shillNoisePct: social.sentimentBreakdown.shillNoisePct,
      totalPostsSampled: social.totalPostsSampled,
      buildIntegrityScore: 75,
    });

    const enrichedReport: BuildCheckReport = {
      ...baseReport,
      social: {
        ...social,
        quadrant: alignment.quadrant,
        quadrantLabel: alignment.quadrantLabel,
        quadrantSummary: alignment.quadrantSummary,
      },
    };

    expect(enrichedReport.social).not.toBeNull();
    expect(enrichedReport.social?.quadrant).toBeDefined();
    expect(enrichedReport.social?.quadrantLabel).toBeDefined();
  });
});
