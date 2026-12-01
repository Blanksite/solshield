import { describe, expect, it, vi } from "vitest";
import type { LeanProofAuditReport } from "../src/lib/buildcheck/lean-audit";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import {
  mainAccountScanTarget,
  planBabyRequest,
  resolveRequestedScan,
  type XBotAuthConfig,
  type XMentionItem,
} from "../worker/x-client";
import { explainBabyReport } from "../worker/x-baby-card";
import { summarizeXReport } from "../worker/x-report-summary";
import {
  fetchTgUpdates,
  formatTelegramAuditCaption,
  isTransientTgPollError,
  TgApiError,
  type TgBotConfig,
} from "../worker/tg-client";

const MAIN_CFG: XBotAuthConfig = {
  botHandle: "usesolshield",
  bearerToken: "fixture",
  appPublicUrl: "https://sol-shield.xyz",
};
const MAIN_ID = "2120976003053023232";
const SOL_CA = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
const GITHUB_URL = "https://github.com/Blanksite/solshield";

function makeLeanReport(leanAudit: LeanProofAuditReport): BuildCheckReport {
  const det = buildDeterministicBuildCheck({
    id: "bc_lean_abc_1",
    createdAt: "2026-12-01T00:00:00Z",
    elapsedMs: 500,
    target: {
      rawInput: GITHUB_URL,
      kind: "github_repo",
      githubOwnerRepo: "Blanksite/solshield",
      normalizedUrl: GITHUB_URL,
    },
    browser: {
      mode: "http-fallback",
      executableLabel: "HTTP",
      stops: [],
      notes: [],
      totalXhrObserved: 0,
      discoveredGithubRepos: ["Blanksite/solshield"],
      discoveredWebsiteUrls: [],
      discoveredXUrls: [],
      discoveredSolanaAddresses: [],
    },
    github: {
      queried: true,
      exists: true,
      fullName: "Blanksite/solshield",
      url: GITHUB_URL,
      description: "SolShield Protocol",
      stars: 42,
      forks: 5,
      openIssues: 1,
      isFork: false,
      forkParent: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      ageDays: 334,
      ownerAccountAgeDays: 500,
      recentCommitCount: 25,
      uniqueAuthorCount: 2,
      burstCommitRatio: 0.2,
      topLanguages: ["TypeScript", "Lean"],
      topLevelFiles: ["formal/lakefile.toml", "formal/lean-toolchain"],
      hasTestsOrCi: true,
      hasPackageManifest: true,
      leanAudit,
      signals: [],
    },
    domain: null,
    chain: null,
    xPost: null,
  });

  return {
    ...det,
    inferenceMode: "deterministic-fallback",
    modelsUsed: [],
    visionSummary: null,
    privacyAttestation: "Zero Data Retention",
  };
}

describe("Paket A: X Bot @usesolshield verbs, GitHub repo targets, and baby GitHub support", () => {
  const io = {
    fetchImpl: vi.fn<typeof fetch>(() => {
      throw new Error("Unexpected X API call");
    }),
  };

  it.each(["scan", "audit", "check", "verify", "cek"])(
    "accepts @usesolshield %s <CA> and <GitHub URL>",
    async (verb) => {
      const caMention: XMentionItem = {
        id: "1001",
        authorId: "555",
        text: `@usesolshield ${verb} ${SOL_CA}`,
        expandedUrls: [],
        referencedTweets: [],
      };
      expect(mainAccountScanTarget(caMention, MAIN_ID)).toBe(SOL_CA);
      expect((await resolveRequestedScan(caMention, MAIN_CFG, MAIN_ID, io))?.target).toBe(SOL_CA);

      const ghMention: XMentionItem = {
        id: "1002",
        authorId: "555",
        text: `@usesolshield ${verb} https://t.co/abc123`,
        expandedUrls: [GITHUB_URL],
        referencedTweets: [],
      };
      expect(mainAccountScanTarget(ghMention, MAIN_ID)).toBe(GITHUB_URL);
      expect((await resolveRequestedScan(ghMention, MAIN_CFG, MAIN_ID, io))?.target).toBe(GITHUB_URL);
    }
  );

  it("still blocks arbitrary untrusted website URLs on @usesolshield scan/audit", async () => {
    for (const bad of [
      "https://example.org",
      "https://github.com/Blanksite/solshield?tab=readme",
      "https://github.com/Blanksite/solshield/blob/main/README.md",
      "https://evil-github.com/Blanksite/solshield",
    ]) {
      const m: XMentionItem = {
        id: "1003",
        authorId: "555",
        text: `@usesolshield audit https://t.co/badlink`,
        expandedUrls: [bad],
        referencedTweets: [],
      };
      expect(mainAccountScanTarget(m, MAIN_ID)).toBeNull();
      expect(await resolveRequestedScan(m, MAIN_CFG, MAIN_ID, io)).toBeNull();
    }
  });

  it("supports @usesolshield baby <GitHub URL> via direct URL or single t.co expansion", async () => {
    const direct: XMentionItem = {
      id: "1004",
      authorId: "555",
      text: `@usesolshield baby ${GITHUB_URL}`,
      expandedUrls: [GITHUB_URL],
      referencedTweets: [],
    };
    const route = planBabyRequest(direct, "usesolshield", MAIN_ID);
    expect(route?.kind).toBe("scan");
    if (route?.kind !== "scan") throw new Error("Expected baby scan for GitHub URL");
    const resolved = await resolveRequestedScan(route.mention, MAIN_CFG, MAIN_ID, io);
    expect(resolved?.target).toBe(GITHUB_URL);

    const tco: XMentionItem = {
      id: "1005",
      authorId: "555",
      text: "@usesolshield baby https://t.co/ghrepo",
      expandedUrls: [GITHUB_URL],
      referencedTweets: [],
    };
    const tcoRoute = planBabyRequest(tco, "usesolshield", MAIN_ID);
    expect(tcoRoute?.kind).toBe("scan");
    if (tcoRoute?.kind !== "scan") throw new Error("Expected baby scan for t.co GitHub URL");
    expect((await resolveRequestedScan(tcoRoute.mention, MAIN_CFG, MAIN_ID, io))?.target).toBe(GITHUB_URL);

    // Non-GitHub URL remains rejected in baby mode
    const badWebsite: XMentionItem = {
      id: "1006",
      authorId: "555",
      text: "@usesolshield baby https://t.co/site",
      expandedUrls: ["https://example.org"],
      referencedTweets: [],
    };
    expect(planBabyRequest(badWebsite, "usesolshield", MAIN_ID)).toBeNull();
  });
});

describe("Paket B: Lean 4 Proof Receipts across Telegram, Baby Card, and X Summary", () => {
  const provedAudit: LeanProofAuditReport = {
    detected: true,
    status: "ZERO_SORRY_PROVED",
    toolchain: "leanprover/lean4:v4.36.0",
    lakefilePath: "formal/lakefile.toml",
    leanFileCount: 5,
    inspectedFileCount: 3,
    theoremCount: 26,
    lemmaCount: 0,
    sorryCount: 0,
    admitCount: 0,
    customAxiomCount: 0,
    unsafeCount: 0,
    hasLeanCiWorkflow: true,
    solanaLinkage: ["lean-svm / sBPF", "Solana Anchor / PDA"],
    files: [],
    summary: "26 proved theorems, 0 sorry, 0 custom axioms.",
  };

  const sorryAudit: LeanProofAuditReport = {
    ...provedAudit,
    status: "INCOMPLETE_PROOFS",
    sorryCount: 3,
    summary: "3 sorry placeholders detected.",
  };

  const axiomAudit: LeanProofAuditReport = {
    ...provedAudit,
    status: "CUSTOM_AXIOM_BYPASS",
    customAxiomCount: 2,
    summary: "2 unproved custom axioms detected.",
  };

  it("renders Lean 4 proof receipt line in Telegram audit caption under 1024 chars", () => {
    const okCaption = formatTelegramAuditCaption(makeLeanReport(provedAudit));
    expect(okCaption).toContain("Lean 4:");
    expect(okCaption).toContain("26 proved (0 sorry, 0 custom axioms)");
    expect(okCaption.length).toBeLessThanOrEqual(1024);

    const axiomCaption = formatTelegramAuditCaption(makeLeanReport(axiomAudit));
    expect(axiomCaption).toContain("Lean 4 Flag:");
    expect(axiomCaption).toContain("2 unproved custom axiom(s)");

    const sorryCaption = formatTelegramAuditCaption(makeLeanReport(sorryAudit));
    expect(sorryCaption).toContain("Lean 4 Flag:");
    expect(sorryCaption).toContain("3 sorry/admit placeholder(s)");
  });

  it("explains Lean 4 proof health in plain language on BuildCheck Baby cards", () => {
    const okBaby = explainBabyReport(makeLeanReport(provedAudit));
    expect(okBaby.question).toBe("Are the math proofs real?");
    expect(okBaby.seen).toContain("26 proved theorems");
    expect(okBaby.seen).toContain("zero sorry");

    const sorryBaby = explainBabyReport(makeLeanReport(sorryAudit));
    expect(sorryBaby.seen).toContain("3 sorry placeholders");

    const axiomBaby = explainBabyReport(makeLeanReport(axiomAudit));
    expect(axiomBaby.seen).toContain("2 unproved custom axioms");
  });

  it("preserves Lean 4 note in X summary even when a primary claim row exists", () => {
    const report = makeLeanReport(provedAudit);
    report.claimsVsProof = [
      {
        claim: "Public GitHub repository exists",
        status: "VERIFIED",
        evidence: "Repository Blanksite/solshield has 25 recent commits.",
      },
    ];
    const summary = summarizeXReport(report);
    expect(summary.explanation).toContain("Lean 4: 26 theorems verified (0 sorry, 0 custom axioms).");
  });
});

describe("Paket C: Telegram idempotent getUpdates transient network retry", () => {
  const tgConfig: TgBotConfig = {
    botToken: "123456:FAKE-TOKEN",
    botUsername: "UseSolShieldBot",
    appPublicUrl: "https://sol-shield.xyz",
  };

  it("retries transient fetch failed on getUpdates and succeeds without throwing", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("fetch failed");
      return Response.json({ ok: true, result: [{ update_id: 77 }] });
    };
    const sleepImpl = vi.fn(async () => {});
    const updates = await fetchTgUpdates(tgConfig, 76, 25, {
      fetchImpl,
      sleepImpl,
      maxRateLimitRetries: 2,
    });
    expect(calls).toBe(2);
    expect(sleepImpl).toHaveBeenCalledTimes(1);
    expect(updates).toEqual([{ update_id: 77 }]);
  });

  it("classifies 502/503/504 TgApiError as transient poll errors", () => {
    expect(isTransientTgPollError(new TgApiError("net", 503))).toBe(true);
    expect(isTransientTgPollError(new TgApiError("bad gw", 502))).toBe(true);
    expect(isTransientTgPollError(new TgApiError("conflict", 409))).toBe(false);
    expect(isTransientTgPollError(new TgApiError("unauthorized", 401))).toBe(false);
  });
});
