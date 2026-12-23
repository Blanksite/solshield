import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteLanguageProvider } from "../src/components/SiteLanguage";
import { AuditLedgerSection } from "../src/components/buildcheck/AuditLedgerSection";
import { extractClaimsReceiptsLedger } from "../src/lib/buildcheck/claims-receipts";
import { summarizeBuildCheckEvidence } from "../src/lib/buildcheck/evidence";
import { formatSolShieldThreadReplies } from "../src/lib/buildcheck/proof-dispatch";
import type {
  BrowserRunSummary,
  BrowserStopCapture,
  BuildCheckEvidenceSummary,
  BuildCheckReport,
  BuildCheckVerdict,
  ChainTokenIntelReport,
  DomainIntelReport,
  GitHubForensicReport,
} from "../src/lib/buildcheck/types";
import { buildDeterministicBuildCheck, type VeniceBuildCheckInput } from "../src/lib/buildcheck/venice-buildcheck";
import { classifyLedgerTier } from "../src/lib/buildcheck/war-room-metrics";
import type { EvmContractSecurityReport } from "../src/lib/evm-security";
import { getVerifiedCanonicalAsset, type TokenScanReport } from "../src/lib/token-scanner";
import { formatTelegramAuditCaption } from "../worker/tg-client";
import { normalizeSavedBuildVerdict } from "../src/lib/buildcheck/evidence";

import { assessmentLabel, caSource, caSourceUrl, holderReceipt, primaryClaim } from "../src/lib/buildcheck/report-presentation";
import { attachPrivacyReceipt, privacyExampleSignatures } from "../src/lib/buildcheck/privacy-claim";
import { projectPublicBuildCheckReport } from "../src/lib/buildcheck/report-store";
import { buildEvidenceCardHtml } from "../worker/card-renderer";
import { prepareXReportReply } from "../worker/x-client";

const projectUrl = "https://project.test/";
const observedAt = "2026-11-20T00:00:00Z";
const contract = "0x0000000000000000000000000000000000000001";
const mint = "11111111111111111111111111111111";
const usdcMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function repository(overrides: Partial<GitHubForensicReport> = {}): GitHubForensicReport {
  return {
    queried: true, exists: true, fullName: "example/project", url: "https://github.com/example/project",
    description: null, stars: 30, forks: 0, openIssues: 0, isFork: false, forkParent: null,
    createdAt: observedAt, updatedAt: observedAt, ageDays: 100, ownerAccountAgeDays: 100,
    recentCommitCount: 12, uniqueAuthorCount: 3, burstCommitRatio: 0.2,
    topLanguages: ["TypeScript"], topLevelFiles: ["package.json", "src", "tests"],
    hasTestsOrCi: true, hasPackageManifest: true, signals: [], ...overrides,
  };
}

function domain(risk: "normal" | "typosquat" = "normal"): DomainIntelReport {
  const suspicious = risk === "typosquat";
  return {
    hostname: "project.test",
    registrableDomain: "project.test",
    domainAgeDays: 100,
    rdapCreatedAt: observedAt,
    pageTitle: null,
    generatorHints: [],
    domainEval: {
      hostname: "project.test", status: suspicious ? "TYPOSQUAT_CRITICAL" : "UNVERIFIED",
      riskScore: suspicious ? 90 : 10, riskLevel: suspicious ? "CRITICAL" : "LOW",
      isAllowlisted: false, isPunycode: false, closestVerifiedBrand: null,
      matchedVerifiedDomain: null, reasons: [],
    },
  };
}

function page(overrides: Partial<BrowserStopCapture> = {}): BrowserStopCapture {
  return {
    url: projectUrl, title: "Project", stepLabel: "Project site", screenshotBase64: "",
    textExcerpt: "Project description", outboundGithub: [], outboundX: [],
    outboundSolanaAddresses: [], networkHosts: ["project.test"], xhrCount: 1,
    loadTimeMs: 50, hasPlaceholderCopy: false,
    apiPayloads: [{ url: "https://api.project.test/status", status: 200, jsonExcerpt: '{"ok":true}' }],
    ...overrides,
  };
}

function browser(
  mode: BrowserRunSummary["mode"],
  stops: BrowserStopCapture[]
): BrowserRunSummary {
  return {
    mode, executableLabel: "Fixture", stops, discoveredGithubRepos: [], discoveredXUrls: [],
    discoveredSolanaAddresses: [], discoveredWebsiteUrls: [],
    totalXhrObserved: stops.reduce((sum, stop) => sum + stop.xhrCount, 0), notes: [],
  };
}

function evm(overrides: Partial<EvmContractSecurityReport> = {}): ChainTokenIntelReport {
  return {
    chainFamily: "evm", mintAddress: contract, tokenReport: null, dexPair: null, accountRecentTxCount: null,
    evmSecurity: {
      chainKey: "robinhood", chainId: 4663, networkName: "Robinhood Chain L2",
      address: contract, standard: "ERC-20", isDeployed: true, bytecodeBytes: 1200,
      isProxy: false, proxyType: null, implementationAddress: null, ownerAddress: null,
      ownershipRenounced: null, verifiedSource: "unverified", honeypotStatus: "SELLABLE",
      buyTaxPct: 0, sellTaxPct: 0, transferTaxPct: null, holderCount: null,
      capabilities: {
        mintable: false, pausable: false, blacklistable: false, feeModifiable: false,
        maxTxModifiable: false, hasDelegatecall: false, hasSelfDestruct: false,
        cannotSellAll: false, transferPausable: false,
      },
      detectedSelectors: [], riskScore: 12, verdict: "SAFE", flags: [],
      verificationBasis: "Collected bytecode and simulated swap", summary: "Fixture", ...overrides,
    },
  };
}

function solana(overrides: Partial<TokenScanReport> = {}): ChainTokenIntelReport {
  const tokenReport: TokenScanReport = {
    mintAddress: mint, tokenProgram: "SPL Token", programId: mint, isToken2022: false,
    isPumpFunSuffix: false, name: "Example", symbol: "EX", decimals: 6,
    rawSupply: "1000000", supplyUi: 1, mintAuthority: null, freezeAuthority: null,
    extensions: [], transferFeeBps: null, permanentDelegate: null, transferHookProgramId: null,
    defaultAccountState: null, topHolders: [], top5Pct: 15, top10Pct: 20, riskScore: 5,
    classification: "SAFE", recommendedAction: "VERIFIED_SAFE", executiveSummary: "Fixture",
    flags: [], slot: 10, latencyMs: 1, inferenceMode: "deterministic-fallback",
    privacyAttestation: "Fixture", ...overrides,
  };
  return {
    chainFamily: "solana", mintAddress: tokenReport.mintAddress, tokenReport, dexPair: null,
    accountRecentTxCount: null,
  };
}

function input(overrides: Partial<VeniceBuildCheckInput> = {}): VeniceBuildCheckInput {
  return {
    id: "bc_quality_fixture", createdAt: observedAt, elapsedMs: 1,
    target: { kind: "website", rawInput: projectUrl, hostname: "project.test" },
    browser: browser("http-fallback", []), github: null, domain: null, chain: null, xPost: null,
    ...overrides,
  };
}

function websiteReport(stop: BrowserStopCapture): BuildCheckReport {
  return { ...buildDeterministicBuildCheck(input({ domain: domain(), browser: browser("http-fallback", [stop]) })),
    modelsUsed: [], visionSummary: null, inferenceMode: "deterministic-fallback" };
}

describe("public BuildCheck findings", () => {
  const signature = "5gSGhEE7RhF1F1eGP3EDVoBBLMiMbvndzFm6RWY2bD3LGV7BxZMzrom7FYj1WUc8XF8Vui9QZYf5KbQU4JZPi6Hq";
  it("answers the advertised private-deposit claim consistently and keeps missing evidence neutral", () => {
    const report = websiteReport(page({textExcerpt: "Make private deposits with PDAO Wallet."}));
    expect(primaryClaim(report)).toMatchObject({claim:"Payment privacy",status:"UNVERIFIED"});
    expect(assessmentLabel(report)).toBe("Insufficient evidence");
    expect(report.keyRedFlags.join(" ")).not.toContain("private deposit");
    const published = projectPublicBuildCheckReport(report);
    for (const botHandle of ["SolShieldScan", "usesolshield"]) {
      const {shortText} = prepareXReportReply(published, {botHandle,appPublicUrl:"https://sol-shield.xyz"}, "card-link");
      expect(shortText).toContain("did not verify a private deposit");
      expect(shortText).toContain("Website only");
    }
    expect(buildEvidenceCardHtml(published)).toContain("INSUFFICIENT EVIDENCE");
    const landing = buildDeterministicBuildCheck(input({domain:domain(),browser:browser("local-chromium",[page({
      title:"PrivateDAO Wallet · Private by design",textExcerpt:"Connect a wallet. Continue with Google.",apiPayloads:[]
    })])}));
    expect(assessmentLabel({...report,...landing})).toBe("Insufficient evidence");
    expect(primaryClaim({...report,...landing})?.evidence).toContain("advertises a privacy wallet");
    const unrelated = websiteReport(page({url:"https://other.test",textExcerpt:"Send private deposits."}));
    expect(primaryClaim(unrelated)?.claim).not.toBe("Payment privacy");
    const gated = websiteReport(page({title:"Sign in | Wallet",textExcerpt:"Enter your email and password. Private deposits."}));
    expect(gated.evidenceCoverage?.browserLabel).toBe("Blocked");
    expect(primaryClaim(gated)?.claim).not.toBe("Payment privacy");
  });
  it("separates a first-party contradiction from third-party traffic", () => {
    const scan = (host:string) => ({...websiteReport(page()), ...buildDeterministicBuildCheck(input({
      domain:domain(), browser:browser("local-chromium",[page({textExcerpt:"This app is live on mainnet.",apiPayloads:[
        {url:"https://"+host+"/cluster",status:200,jsonExcerpt:'{"cluster":"devnet"}'}
      ]})])}))});
    expect(assessmentLabel(scan("api.project.test"))).toBe("Claim contradicted");
    expect(assessmentLabel(scan("unrelated.test"))).not.toBe("Claim contradicted");
  });
  it("requires contrary evidence about the specific token authority a project names", () => {
    const scan = (copy:string) => buildDeterministicBuildCheck(input(withRuntime(
      solana({mintAuthority:null,freezeAuthority:mint}),page({textExcerpt:copy}))));
    const row = (copy:string) => scan(copy).claimsVsProof.find(item => item.claim === "Revoked token authorities claim");
    expect(row("Mint is revoked.")).toBeUndefined();
    expect(row("Freeze is revoked.")?.status).toBe("CONTRADICTED");
  });
  it("validates a project-linked payment example and reports only the observed operation", async () => {
    const link = "https://solscan.io/tx/"+signature;
    const signatures=privacyExampleSignatures([{label:"Private transfer receipt",href:link},
      {label:"Example",href:link},{label:"Private deposit",href:link+"?cluster=devnet"}]);
    expect(signatures).toEqual([signature]);
    const report = websiteReport(page({textExcerpt:"Make private deposits.",privacyExampleSignatures:signatures}));
    const unverified = structuredClone(report);
    await attachPrivacyReceipt(unverified,async()=>({error:"not found",status:404}));
    expect(unverified.claimReceipt).toBeUndefined();
    await attachPrivacyReceipt(report,async()=>({receipt:{signature,slot:123,feeSol:"0.000005",preview:{operation:"withdrawal",detail:"",publicWithdrawalSol:"1"}}}));
    const saved=projectPublicBuildCheckReport(report);
    expect(saved.claimReceipt).toEqual({signature,slot:123});
    expect(primaryClaim(saved)?.evidence).toContain("public withdrawal amount at slot 123");
    expect(primaryClaim(saved)?.status).toBe("MIXED");
  });
  it("keeps the contract source, excluded vaults and snapshot height in a published report", () => {
    const report = websiteReport(page());
    report.chain=solana({holderSnapshot:{source:"rpc",slot:473248822,sampledAccounts:20,
      rawTop5Pct:56.5,rawTop10Pct:68.96,walletTop5Pct:15.42,walletTop10Pct:27.01,poolPct:43.8,stakingPct:1.74,burnPct:0,
      excluded:[{address:"curve",owner:"one",kind:"pool",protocol:"Pump.fun curve",pctOfSupply:43.8},
        {address:"vault",owner:"two",kind:"staking",pctOfSupply:1.74}]}});
    report.contractOrigin={address:mint,location:"pinned post",venue:"Pump.fun",postId:"111"};
    const saved=projectPublicBuildCheckReport(report);
    expect(caSource(saved)).toBe("CA from pinned post · Pump.fun");
    expect(caSourceUrl(saved)).toBe("https://x.com/i/status/111");
    expect(holderReceipt(saved)).toContain("15.42% · 45.54% excluded · Pump.fun curve + staking · Slot 473248822");
    const html=buildEvidenceCardHtml(saved);
    expect(html).toContain("Slot 473248822");
    expect(html).toContain("CA from pinned post");
    expect(caSource({...saved,contractOrigin:{address:"other",location:"bio"}})).toBeUndefined();
  });
});

// The project page names its own token. Without that reference the site proves nothing about it.
function withRuntime(chain: ChainTokenIntelReport, stop = page({ mentionedAddresses: [chain.mintAddress] })): Partial<VeniceBuildCheckInput> {
  return { chain, domain: domain(), browser: browser("local-chromium", [stop]) };
}

const blockedPage = page({ title: "Security Verification", textExcerpt: "Verify you are human", hasPlaceholderCopy: true });
const launchPage = page({ textExcerpt: "Live app for token research. Coming Soon", hasPlaceholderCopy: true });
const emptyRepo = repository({ hasPackageManifest: false, hasTestsOrCi: false, ageDays: 2, stars: 0, uniqueAuthorCount: 1 });
const cases: Array<{
  name: string;
  evidence: Partial<VeniceBuildCheckInput>;
  verdict: BuildCheckVerdict;
  browserLabel?: BuildCheckEvidenceSummary["browserLabel"];
  observedChain?: string;
}> = [
  { name: "mature public repo", evidence: { github: repository() }, verdict: "VERIFIED_BUILD" },
  { name: "young repo with test and commit evidence", evidence: { github: repository({ ageDays: 5 }) }, verdict: "VERIFIED_BUILD" },
  { name: "repo unavailable", evidence: { github: repository({ exists: false }) }, verdict: "UNPROVEN_HYPE" },
  { name: "new repo without build files", evidence: { github: emptyRepo }, verdict: "UNPROVEN_HYPE" },
  { name: "active upstream fork", evidence: { github: repository({ isFork: true }) }, verdict: "UNPROVEN_HYPE" },
  { name: "repo claiming activity without observed commits", evidence: { github: repository({ recentCommitCount: 0 }) }, verdict: "UNPROVEN_HYPE" },
  { name: "single-burst fork without corroboration", evidence: { github: repository({ ageDays: 2, isFork: true, burstCommitRatio: 1 }) }, verdict: "UNPROVEN_HYPE" },
  { name: "no collected evidence", evidence: {}, verdict: "UNPROVEN_HYPE", browserLabel: "Unavailable" },
  { name: "HTML-only capture", evidence: { domain: domain(), browser: browser("http-fallback", [page()]) }, verdict: "UNPROVEN_HYPE", browserLabel: "HTML only" },
  { name: "human verification interstitial", evidence: { domain: domain(), browser: browser("local-chromium", [blockedPage]) }, verdict: "UNPROVEN_HYPE", browserLabel: "Blocked" },
  { name: "domain name only appears inside an unrelated URL path", evidence: { domain: domain(), browser: browser("local-chromium", [page({ url: "https://unrelated.test/project.test" })]) }, verdict: "UNPROVEN_HYPE", browserLabel: "Unavailable" },
  { name: "typosquat domain", evidence: { domain: domain("typosquat"), github: repository() }, verdict: "HIGH_FABRICATION_RISK" },
  { name: "live claim with observed placeholder", evidence: { domain: domain(), github: repository(), browser: browser("local-chromium", [launchPage]) }, verdict: "UNPROVEN_HYPE" },
  { name: "runtime without code or on-chain evidence", evidence: { domain: domain(), browser: browser("local-chromium", [page()]) }, verdict: "UNPROVEN_HYPE", browserLabel: "Chromium" },
  { name: "repo corroboration when site is blocked", evidence: { github: repository(), browser: browser("local-chromium", [blockedPage]) }, verdict: "VERIFIED_BUILD", browserLabel: "Blocked" },
  { name: "canonical USDC with issuer authority is verified as an asset", evidence: { chain: solana({ mintAddress: usdcMint, mintAuthority: mint, freezeAuthority: mint, verifiedAsset: getVerifiedCanonicalAsset(usdcMint) }) }, verdict: "UNPROVEN_HYPE", observedChain: "Solana" },
  { name: "bare Solana token", evidence: { chain: solana() }, verdict: "UNPROVEN_HYPE", observedChain: "Solana" },
  { name: "Solana RPC unavailable", evidence: { chain: { ...solana(), tokenReport: null, error: "RPC unavailable" } }, verdict: "UNPROVEN_HYPE" },
  { name: "Solana flagged critical", evidence: { github: repository(), chain: solana({ classification: "CRITICAL", riskScore: 90 }) }, verdict: "HIGH_FABRICATION_RISK" },
  { name: "Solana token with first-party runtime evidence", evidence: withRuntime(solana()), verdict: "VERIFIED_BUILD", observedChain: "Solana" },
  { name: "runtime evidence from a site that never names the token", evidence: withRuntime(solana(), page()), verdict: "UNPROVEN_HYPE", observedChain: "Solana" },
  { name: "challenge traffic is insufficient as a token proof", evidence: withRuntime(solana(), blockedPage), verdict: "UNPROVEN_HYPE", browserLabel: "Blocked" },
  { name: "Robinhood source attribution", evidence: withRuntime(evm()), verdict: "VERIFIED_BUILD", observedChain: "Robinhood Chain L2" },
  { name: "Ethereum source attribution", evidence: withRuntime(evm({ chainKey: "ethereum", chainId: 1, networkName: "Ethereum" })), verdict: "VERIFIED_BUILD", observedChain: "Ethereum" },
  { name: "Base source attribution", evidence: withRuntime(evm({ chainKey: "base", chainId: 8453, networkName: "Base" })), verdict: "VERIFIED_BUILD", observedChain: "Base" },
  { name: "Arbitrum source attribution", evidence: withRuntime(evm({ chainKey: "arbitrum", chainId: 42161, networkName: "Arbitrum" })), verdict: "VERIFIED_BUILD", observedChain: "Arbitrum" },
  { name: "Optimism source attribution", evidence: withRuntime(evm({ chainKey: "optimism", chainId: 10, networkName: "Optimism" })), verdict: "VERIFIED_BUILD", observedChain: "Optimism" },
  { name: "Polygon source attribution", evidence: withRuntime(evm({ chainKey: "polygon", chainId: 137, networkName: "Polygon" })), verdict: "VERIFIED_BUILD", observedChain: "Polygon" },
  { name: "BSC source attribution", evidence: withRuntime(evm({ chainKey: "bsc", chainId: 56, networkName: "BSC" })), verdict: "VERIFIED_BUILD", observedChain: "BSC" },
  { name: "EVM bytecode unavailable", evidence: withRuntime(evm({ isDeployed: false, bytecodeBytes: 0 })), verdict: "UNPROVEN_HYPE" },
  { name: "EVM observed honeypot", evidence: withRuntime(evm({ honeypotStatus: "HONEYPOT", sellTaxPct: 100 })), verdict: "HIGH_FABRICATION_RISK" },
];

describe("BuildCheck evidence replay", () => {
  it("corrects a saved canonical asset verdict from the older scoring version", () => {
    const chain = solana({ mintAddress: usdcMint, verifiedAsset: getVerifiedCanonicalAsset(usdcMint) });
    const current = buildDeterministicBuildCheck(input({ chain }));
    const saved = {
      ...current,
      verdict: "VERIFIED_BUILD" as const,
      evidenceVersion: 2 as const,
      authenticityScore: 96,
      componentScores: { ...current.componentScores, chainProof: 100, domainProof: 100, claimAlignment: 96 },
      modelsUsed: [],
      visionSummary: null,
      inferenceMode: "deterministic-fallback" as const,
    };
    const normalized = normalizeSavedBuildVerdict(saved);
    expect(normalized).toMatchObject({ evidenceVersion: 3, authenticityScore: 69, verdict: "UNPROVEN_HYPE" });
    expect(normalized.headline).toMatch(/Canonical asset identity confirmed/);
    expect(normalized.chain?.tokenReport?.verifiedAsset).toEqual(saved.chain?.tokenReport?.verifiedAsset);
    expect(normalizeSavedBuildVerdict(normalized)).toBe(normalized);
  });
  it.each(cases)("$name", ({ evidence, verdict, browserLabel, observedChain }) => {
    const fixture = input(evidence);
    const result = buildDeterministicBuildCheck(fixture);
    expect(result.verdict).toBe(verdict);
    expect(buildDeterministicBuildCheck(fixture)).toEqual(result);
    const verifiedRows = result.claimsVsProof.filter((row) => row.status === "VERIFIED");
    for (const row of verifiedRows) {
      expect(row.source?.label).toBeTruthy();
      expect(row.evidence.trim()).not.toBe("");
    }
    if (browserLabel) expect(result.evidenceCoverage?.browserLabel).toBe(browserLabel);
    if (observedChain) {
      expect(verifiedRows.some((row) => row.source?.chain === observedChain)).toBe(true);
    }
    if (evidence.chain?.chainFamily === "evm") {
      expect(verifiedRows.some((row) => row.source?.chain === "Solana")).toBe(false);
    }
  });

  it("keeps a low-evidence repo from elevating a token and marks an unavailable swap unverified", () => {
    const chain = evm({ honeypotStatus: "UNVERIFIED" });
    const report = buildDeterministicBuildCheck(input({ ...withRuntime(chain), github: emptyRepo }));
    expect(report.authenticityScore).toBeLessThan(70);
    expect(report.claimsVsProof).toEqual(expect.arrayContaining([
      expect.objectContaining({
        claim: expect.stringContaining("EVM swap"),
        status: "UNVERIFIED",
        source: { label: "EVM RPC", chain: "Robinhood Chain L2" },
      }),
    ]));
    expect(summarizeBuildCheckEvidence(report).tokenRiskLabel).toBe("Unverified");
  });

  it("keeps access challenges unverified in the report and the web receipts", () => {
    const challenge = { ...blockedPage, url: "https://launchpad.test/", stepLabel: "Launchpad" };
    const result = buildDeterministicBuildCheck(input({
      ...withRuntime(solana()),
      browser: browser("local-chromium", [page(), challenge]),
    }));
    const report: BuildCheckReport = {
      ...result, inferenceMode: "deterministic-fallback", modelsUsed: [], visionSummary: null,
    };
    expect(report.contradictionCallout).toBeNull();
    expect(extractClaimsReceiptsLedger(report).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ claim: "Browser access (Launchpad)", status: "UNVERIFIED", source: "Browser capture" }),
    ]));
  });

  it("shows a fabrication warning and a separate risk label in the web ledger", () => {
    const markup = renderToStaticMarkup(createElement(SiteLanguageProvider, null, createElement(AuditLedgerSection, {
      tokens: [{
        mintAddress: contract, symbol: "EX", name: "Example", tokenProgram: "ERC-20",
        riskScore: 12, classification: "SAFE", recommendedAction: "VERIFIED_SAFE",
        verifiedIssuer: null, slot: 0, scannedAt: observedAt, source: "buildcheck", scanCount: 1,
        buildCheckId: "bc_quality_fixture", buildScore: 34, buildVerdict: "HIGH_FABRICATION_RISK",
        buildEvidence: { observed: 2, browserLabel: "Chromium", tokenRiskLabel: "Unverified" },
      }],
      onOpenPermalink: () => {}, onRunAudit: () => {}, onRefresh: () => {}, onClearLocal: () => {},
    })));
    expect(markup).toContain("HIGH FABRICATION RISK");
    expect(markup).toMatch(/Token risk · Unverified/i);
    expect(markup).toMatch(/Evidence coverage 2\/4 · Chromium/i);
  });

  it("shows consistent evidence and risk labels in X and Telegram for the same report", () => {
    const result = buildDeterministicBuildCheck(input(withRuntime(evm({ honeypotStatus: "UNVERIFIED" }))));
    const report: BuildCheckReport = {
      ...result, inferenceMode: "deterministic-fallback", modelsUsed: [], visionSummary: null,
    };
    const x = formatSolShieldThreadReplies(report).primary;
    const telegram = formatTelegramAuditCaption(report);
    for (const message of [x, telegram]) {
      expect(message).toContain("Build Integrity");
      expect(message).toContain("Evidence Coverage 2/4 (Chromium)");
      expect(message).toContain("Token Risk");
      expect(message).toContain("Unverified");
      expect(message).not.toContain("Mint Revoked");
    }
    expect(x.length).toBeLessThanOrEqual(280);
    expect(telegram.length).toBeLessThanOrEqual(1024);
    expect(classifyLedgerTier({
      buildScore: 92, buildVerdict: "HIGH_FABRICATION_RISK", classification: "SAFE",
    })).toBe("critical");
  });
});
