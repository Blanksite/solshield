import { afterEach, describe, expect, it, vi } from "vitest";
import { extractLinkedHosts, extractMentionedAddresses, resolveProjectTokenLink } from "../src/lib/buildcheck/project-link";
import { normalizeSavedBuildVerdict } from "../src/lib/buildcheck/evidence";
import { projectPublicBuildCheckReport } from "../src/lib/buildcheck/report-store";
import { assessmentLabel, resolveDisplayVerdict, shownBuildScore, shownBuildScoreText } from "../src/lib/buildcheck/report-presentation";
import { computeDualAxisSummary, toScannedTokenExtraFromReport } from "../src/lib/buildcheck/war-room-metrics";
import {
  buildDeterministicBuildCheck,
  synthesizeWithVeniceBuildCheck,
  type VeniceBuildCheckInput,
} from "../src/lib/buildcheck/venice-buildcheck";
import { buildEvidenceCardHtml } from "../worker/card-renderer";
import type { BrowserStopCapture, BuildCheckReport, DomainIntelReport, GitHubForensicReport } from "../src/lib/buildcheck/types";

const mint = "AYQDwnS7T59qFr1JfAT4adDrjVo5pAUYtPNY5JA6pump";
const otherMint = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";

const repo = (overrides: Partial<GitHubForensicReport> = {}): GitHubForensicReport => ({
  queried: true, exists: true, fullName: "robocurve/roboharm", url: "https://github.com/robocurve/roboharm",
  description: "Robot refusal tasks", stars: 15, forks: 6, openIssues: 0, isFork: false, forkParent: null,
  createdAt: null, updatedAt: null, ageDays: 95, ownerAccountAgeDays: 400, recentCommitCount: 4, uniqueAuthorCount: 3,
  burstCommitRatio: 0.1, topLanguages: ["Python"], topLevelFiles: ["pyproject.toml", "tests"], hasTestsOrCi: true,
  hasPackageManifest: true, homepage: null, mentionedAddresses: [], linkedHosts: [],
  signals: [{ code: "ESTABLISHED_REPO_AGE", severity: "INFO", message: "Repository age is 95 days with 4 recent sampled commits." }],
  ...overrides,
});

const domain = (hostname = "robocurve.org"): DomainIntelReport => ({
  hostname, registrableDomain: hostname.split(".").slice(-2).join("."), domainAgeDays: 182, rdapCreatedAt: null,
  pageTitle: null, generatorHints: [],
  domainEval: { hostname, status: "UNVERIFIED", riskScore: 22, riskLevel: "LOW", isAllowlisted: false, isPunycode: false,
    closestVerifiedBrand: null, matchedVerifiedDomain: null, reasons: [] },
} as DomainIntelReport);

const stop = (overrides: Partial<BrowserStopCapture> = {}): BrowserStopCapture => ({
  url: "https://robocurve.org/roboharm/", title: "RoboHarm", stepLabel: "Project Site", screenshotBase64: "",
  textExcerpt: "Do frontier robot policies refuse unsafe instructions?", outboundGithub: ["robocurve/roboharm"], outboundX: [],
  outboundSolanaAddresses: [], networkHosts: [], xhrCount: 0, loadTimeMs: 1, hasPlaceholderCopy: false, statusCode: 200,
  ...overrides,
});

const input = (overrides: Partial<VeniceBuildCheckInput> = {}, stops = [stop()]): VeniceBuildCheckInput => ({
  id: "bc_link_fixture", createdAt: "2026-12-24T00:00:00.000Z", elapsedMs: 1,
  target: { kind: "token_ca", rawInput: mint, mintAddress: mint },
  browser: { mode: "http-fallback", executableLabel: "Fixture", stops, discoveredGithubRepos: [], discoveredXUrls: [],
    discoveredSolanaAddresses: [], discoveredWebsiteUrls: [], totalXhrObserved: 0, notes: [] },
  github: repo(), domain: domain(), xPost: null,
  chain: {
    chainFamily: "solana", mintAddress: mint, accountRecentTxCount: null, dexPair: null,
    tokenReport: {
      mintAddress: mint, tokenProgram: "Token-2022", programId: mint, isToken2022: true, isPumpFunSuffix: true, name: "RoboHarm",
      symbol: "RoboHarm", decimals: 6, rawSupply: "1", supplyUi: 1, mintAuthority: null, freezeAuthority: null, extensions: [],
      transferFeeBps: null, permanentDelegate: null, transferHookProgramId: null, defaultAccountState: null, topHolders: [],
      top5Pct: 15, top10Pct: 20, riskScore: 0, classification: "SAFE", recommendedAction: "VERIFIED_SAFE", executiveSummary: "",
      flags: [], slot: 1, latencyMs: 1, inferenceMode: "deterministic-fallback", privacyAttestation: "",
    },
  },
  ...overrides,
});

const complete = (partial: ReturnType<typeof buildDeterministicBuildCheck>): BuildCheckReport =>
  ({ ...partial, modelsUsed: [], visionSummary: null, inferenceMode: "deterministic-fallback" });
const link = (value: VeniceBuildCheckInput) => resolveProjectTokenLink({ ...value, address: value.chain!.mintAddress });

describe("token and project link", () => {
  it("does not verify a token that borrows somebody else's website and repository", () => {
    const report = complete(buildDeterministicBuildCheck(input()));
    expect(report.verdict).toBe("UNPROVEN_HYPE");
    expect(report.projectLink).toMatchObject({ website: "unconfirmed", repository: "unconfirmed" });
    expect(report.componentScores).toMatchObject({ codeProof: null, domainProof: null });
    expect(report.claimsVsProof[0]).toMatchObject({ claim: "Token and project link", status: "UNVERIFIED" });
    expect(report.keyRedFlags[0]).toContain("Anyone can attach these links");
    expect(report.verifiedSignals.join(" ")).not.toMatch(/Repository age|Domain robocurve/);
    expect(assessmentLabel(report)).toBe("Insufficient evidence");
    expect(resolveDisplayVerdict(report).code).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("verifies when the README names the token", () => {
    const report = buildDeterministicBuildCheck(input({ github: repo({ mentionedAddresses: [mint] }) }));
    expect(report.verdict).toBe("VERIFIED_BUILD");
    expect(report.projectLink?.repository).toBe("confirmed");
  });

  it("extends a confirmed site to the repository only when the repository points back", () => {
    const named = [stop({ mentionedAddresses: [mint] })];
    // A site that names its token can still link to a famous repository it does not own.
    const oneWay = input({}, named);
    expect(link(oneWay)).toMatchObject({ website: "confirmed", repository: "unconfirmed" });
    expect(buildDeterministicBuildCheck(oneWay).verdict).toBe("UNPROVEN_HYPE");
    expect(buildDeterministicBuildCheck(oneWay).claimsVsProof[0]).toMatchObject({ status: "MIXED" });
    for (const github of [repo({ homepage: "https://www.robocurve.org" }), repo({ linkedHosts: ["docs.robocurve.org"] })]) {
      expect(link(input({ github }, named))).toMatchObject({ website: "confirmed", repository: "confirmed" });
    }
  });

  it("ignores pages that would name any token", () => {
    const directory = Array.from({ length: 30 }, (_, index) => mint.slice(0, -5) + String(index + 10) + "abc");
    for (const page of [
      stop({ url: `https://robocurve.org/token/${mint}`, mentionedAddresses: [mint] }),
      stop({ mentionedAddresses: [mint, ...directory] }),
      stop({ statusCode: 404, mentionedAddresses: [mint] }),
      stop({ url: "https://unrelated.org/", mentionedAddresses: [mint] }),
      stop({ mentionedAddresses: [otherMint] }),
      stop({ mentionedAddresses: [mint.toLowerCase()] }),
    ]) expect(link(input({}, [page]))?.website).toBe("unconfirmed");
  });

  it("keeps tenants of a shared host apart", () => {
    const value = input({ domain: domain("mine.vercel.app"), github: repo({ homepage: "https://theirs.vercel.app", linkedHosts: ["vercel.app"] }) },
      [stop({ url: "https://mine.vercel.app/", mentionedAddresses: [mint] })]);
    expect(link(value)).toMatchObject({ website: "confirmed", repository: "unconfirmed" });
  });

  it("accepts an official post only from an account the project links to", () => {
    const post = (handle: string) => ({ url: "", tweetId: "1", handle, textContent: mint, extractedSolanaAddresses: [mint],
      extractedEvmAddresses: [] }) as unknown as VeniceBuildCheckInput["xPost"];
    const pages = [stop({ outboundX: ["https://x.com/robocurve"] })];
    expect(link(input({ xPost: post("RoboCurve") }, pages))?.website).toBe("confirmed");
    expect(link(input({ xPost: post("someone_else") }, pages))?.website).toBe("unconfirmed");
  });

  it("compares EVM addresses without case and reads addresses from page source", () => {
    const evm = "0x6D5a7F8b9C0d1E2f3A4b5C6d7E8f9A0b1C2d32Fb";
    expect(extractMentionedAddresses(`<a href="/x">${evm}</a> ca: ${mint}. class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"`))
      .toEqual([evm.toLowerCase(), mint]);
    expect(extractLinkedHosts("[site](https://www.robocurve.org/a) https://github.com/x/y")).toEqual(["robocurve.org", "github.com"]);
  });

  it("downgrades saved token reports that never checked the link", () => {
    const saved = complete(buildDeterministicBuildCheck(input({ github: repo({ mentionedAddresses: [mint] }) })));
    expect(projectPublicBuildCheckReport(saved)).toMatchObject({ verdict: "VERIFIED_BUILD", projectLink: { repository: "confirmed" } });
    const old = { ...saved, projectLink: undefined };
    expect(normalizeSavedBuildVerdict(old)).toMatchObject({ verdict: "UNPROVEN_HYPE", authenticityScore: 69 });
    // A repository scanned on its own has no token to confuse it with.
    expect(normalizeSavedBuildVerdict({ ...old, chain: null }).verdict).toBe("VERIFIED_BUILD");
  });
});

describe("what the score and risk labels show", () => {
  const withMarket = (liquidityUsd: number | null, extra: Partial<VeniceBuildCheckInput> = {}) => {
    const base = input({ github: null, domain: null, ...extra }, []);
    return complete(buildDeterministicBuildCheck({
      ...base,
      chain: { ...base.chain!, dexPair: liquidityUsd === null ? null : { dexId: "pump_fun", pairAddress: "p", pairUrl: "", liquidityUsd, fdv: null,
        volume24hUsd: 0, pairCreatedAt: null, pairAgeHours: null, websites: [], socials: [] } },
    }));
  };

  it("shows no number when nothing about the build could be checked", () => {
    const report = withMarket(445);
    expect(shownBuildScore(report)).toBeNull();
    expect(shownBuildScoreText(report)).toBe("Not scored");
    expect(computeDualAxisSummary(report).buildIntegrity).toMatchObject({ score: null, label: "INSUFFICIENT EVIDENCE" });
    expect(toScannedTokenExtraFromReport(report)).toMatchObject({ buildScore: null, buildEvidence: { linkChecked: true } });
    expect(shownBuildScoreText(complete(buildDeterministicBuildCheck(input({ github: repo({ mentionedAddresses: [mint] }) }))))).toMatch(/^\d+\/100$/);
  });

  it("raises a clean contract to caution when almost nobody can exit", () => {
    const thin = withMarket(445);
    expect(thin.evidenceCoverage).toMatchObject({ tokenRiskLabel: "Caution", tokenRiskReason: "Very thin liquidity" });
    // The missing build evidence stays visible next to the market warning.
    expect(assessmentLabel(thin)).toBe("Insufficient evidence");
    expect(withMarket(28_121).evidenceCoverage).toMatchObject({ tokenRiskLabel: "Low detected risk" });
    expect(withMarket(28_121).evidenceCoverage?.tokenRiskReason).toBeUndefined();
  });

  it("reports a deployer that launches tokens in bulk", () => {
    const launched = (coinsLaunchedCount: number) => {
      const base = input({ github: null, domain: null }, []);
      const chain = { ...base.chain!, deep: { holders: null, market: { liquidityUsd: 30_000 },
        devHistory: { devAddress: otherMint, coinsLaunchedCount, flaggedCoinsCount: 0, recentTxs: [], launchedTokens: [], tokenHoldingPct: 0 } } };
      return complete(buildDeterministicBuildCheck({ ...base, chain: chain as unknown as NonNullable<typeof base.chain> }));
    };
    expect(launched(4_836).keyRedFlags).toContain("This deployer wallet has launched 4,836 tokens.");
    expect(launched(4_836).evidenceCoverage).toMatchObject({ tokenRiskLabel: "Caution", tokenRiskReason: "Serial token launcher" });
    expect(computeDualAxisSummary(launched(4_836)).deployerRecord).toMatchObject({ label: "SERIAL LAUNCHER", tone: "amber" });
    expect(launched(2).evidenceCoverage?.tokenRiskLabel).toBe("Low detected risk");
    expect(computeDualAxisSummary(launched(2)).deployerRecord?.label).toBe("CLEAN HISTORY");
  });
});

describe("share card", () => {
  it("does not present an unlinked repository as the token's code", () => {
    const html = buildEvidenceCardHtml(complete(buildDeterministicBuildCheck(input())));
    expect(html).toContain("Not scored");
    expect(html).toContain("Repo never names this token");
    expect(html).not.toMatch(/4 Commits|Core Dev|>Python</);
    expect(buildEvidenceCardHtml(complete(buildDeterministicBuildCheck(input({ github: repo({ mentionedAddresses: [mint] }) }))))).toContain("4 Commits");
  });
});

describe("Venice receipt summary", () => {
  afterEach(() => vi.restoreAllMocks());
  const reply = (message: object, extra: object = {}) => new Response(JSON.stringify({ choices: [{ message }], ...extra }), { status: 200 });
  const run = () => synthesizeWithVeniceBuildCheck(input(), { apiKey: "VENICE_INFERENCE_KEY_test_only", enableVision: false });

  it("turns reasoning off and leaves room for the answer", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply({ content: '{"highlightIndices":[0]}' }));
    const report = await run();
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.venice_parameters).toMatchObject({ disable_thinking: true, strip_thinking_response: true, include_venice_system_prompt: false });
    expect(body.max_tokens).toBeGreaterThanOrEqual(500);
    expect(report).toMatchObject({ inferenceMode: "venice-live-api" });
    expect(report.inferenceIssue).toBeUndefined();
    expect(report.executiveSummary).toContain("Token and project link");
  });

  it("moves to another model when reasoning uses up the reply", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(async () => reply({ content: "", reasoning_content: "Thinking about the receipts" }))
      .mockImplementation(async () => reply({ content: '<think>ok</think>```json\n{"highlightIndices":[0]}\n```' }, { model: "backup" }));
    expect(await run()).toMatchObject({ inferenceMode: "venice-live-api", modelsUsed: ["backup"] });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("records why the summary fell back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const spy = vi.spyOn(globalThis, "fetch");
    spy.mockImplementation(async () => new Response("{}", { status: 404 }));
    expect(await run()).toMatchObject({ inferenceMode: "deterministic-fallback", inferenceIssue: "http-error" });
    spy.mockImplementation(async () => reply({ content: "Receipt zero looks best." }));
    expect(await run()).toMatchObject({ inferenceIssue: "unreadable" });
    spy.mockImplementation(async () => { throw new Error("aborted"); });
    expect(await run()).toMatchObject({ inferenceIssue: "timeout" });
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("test_only");
  });
});
