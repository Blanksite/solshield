import { describe, expect, it } from "vitest";
import { buildPlainAnswer, plainAnswerShareText, plainAnswerSummary, PLAIN_QUESTIONS } from "../src/lib/buildcheck/plain-answer";
import { plainAnswerMessages } from "../src/lib/buildcheck/plain-answer-copy";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";
import { isParkedStop, projectAppAnswers, readProjectSite } from "../src/lib/buildcheck/site-state";
import { isProjectOwnPage, rankProjectSites, resolveProjectTokenLink } from "../src/lib/buildcheck/project-link";
import type { BrowserStopCapture, BuildCheckReport, GitHubForensicReport } from "../src/lib/buildcheck/types";
import fs from "node:fs";

const MINT = "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC";
const NOW = "2026-12-27T05:40:00.000Z";

const stop = (url: string, extra: Partial<BrowserStopCapture> = {}): BrowserStopCapture => ({
  url, title: "Project", stepLabel: "Project Site · x", screenshotBase64: "", textExcerpt: "A page with plenty of its own words. ".repeat(40),
  outboundGithub: [], outboundX: [], outboundSolanaAddresses: [], networkHosts: [], xhrCount: 0, loadTimeMs: 1, hasPlaceholderCopy: false, statusCode: 200, ...extra,
});
const repo = (extra: Partial<GitHubForensicReport> = {}): GitHubForensicReport => ({
  queried: true, exists: true, fullName: "team/app", url: "https://github.com/team/app", description: null, stars: 7489, forks: 1, openIssues: 0,
  isFork: false, forkParent: null, createdAt: "2024-01-01T00:00:00Z", updatedAt: "2026-12-27T05:26:49Z", ageDays: 900, ownerAccountAgeDays: 900,
  recentCommitCount: 30, uniqueAuthorCount: 4, burstCommitRatio: 0, topLanguages: ["Rust"], topLevelFiles: ["Cargo.toml"], hasTestsOrCi: true, hasPackageManifest: true, signals: [], ...extra,
});
const flag = (code: string) => ({ code, severity: "CRITICAL", title: code, description: code });

function report(options: {
  stops?: BrowserStopCapture[]; host?: string | null; github?: GitHubForensicReport | null; link?: BuildCheckReport["projectLink"];
  token?: Record<string, unknown>; deep?: Record<string, unknown> | null; evm?: Record<string, unknown>; chain?: null; claims?: BuildCheckReport["claimsVsProof"]; mode?: string; robinhood?: unknown;
} = {}): BuildCheckReport {
  return {
    id: "bc_1", createdAt: NOW, target: { kind: "token_ca", rawInput: MINT }, claimsVsProof: options.claims ?? [],
    browser: { mode: options.mode ?? "remote-cdp", stops: options.stops ?? [], navigationLog: [] },
    domain: options.host ? { hostname: options.host } : null, github: options.github ?? null,
    projectLink: options.link === undefined ? null : options.link,
    chain: options.chain === null ? null : {
      mintAddress: MINT, evmSecurity: options.evm ?? null, dexPair: { liquidityUsd: 900_000, websites: [], socials: [] },
      tokenReport: { symbol: "ai16z", classification: "SAFE", mintAuthority: null, freezeAuthority: null, flags: [], ...options.token },
      deep: options.deep === null ? null : {
        metadata: { jupiterVerified: null }, market: { liquidityUsd: 900_000 }, devHistory: { coinsLaunchedCount: 1 },
        holders: { verdict: "OK", totalHolders: 120_000, distribution: { devPct: 0, insidersPct: 0, snipersPct: 0 } }, ...options.deep,
      },
      robinhood: options.robinhood ?? null,
    },
  } as unknown as BuildCheckReport;
}
const open = (website: "confirmed" | "unconfirmed" | null, repository: "confirmed" | "unconfirmed" | null = null) => ({ website, repository, evidence: "" });

describe("BuildCheck plain answers", () => {
  it("does not call a project fake because its coin can still be printed", () => {
    const answer = buildPlainAnswer(report({
      host: "elizaos.ai", github: repo({ fullName: "elizaOS/eliza", foundVia: "elizaos" }), link: open("unconfirmed", "unconfirmed"),
      stops: [stop("https://elizaos.ai/lander", { title: "", textExcerpt: "", statusCode: undefined })],
      token: { classification: "CAUTION", mintAuthority: "AZtt", flags: [flag("MINT_AUTHORITY_ACTIVE")] },
    }));
    expect(answer.tech.label).toBe("Code, but no website");
    expect(answer.lead[0]).toBe("The project’s website is gone, but its code is real.");
    expect(answer.tech.lines.map(line => line.text).join(" ")).toContain("@elizaos");
    expect(answer.token.label).toBe("Not proven");
    expect(answer.coin).toMatchObject({ tone: "warn", label: "Be careful" });
    expect(answer.coin.lines[0].text).toContain("create new coins");
    expect(JSON.stringify(answer)).not.toMatch(/fabricat|fake/i);
  });

  it("credits active code and a site that names the coin", () => {
    const answer = buildPlainAnswer(report({ host: "www.arc.fun", github: repo(), link: open("confirmed", "unconfirmed"), stops: [stop("https://www.arc.fun/")] }));
    expect(answer.tech).toMatchObject({ tone: "good", label: "Real code" });
    expect(answer.token).toMatchObject({ tone: "good", label: "Yes" });
    expect(answer.token.lines[0]).toEqual({ text: "arc.fun shows this exact coin address.", url: "https://arc.fun" });
    expect(answer.coin.label).toBe("No warning signs");
    expect(answer.tone).toBe("good");
  });

  it("warns when real code is attached to a coin nobody claims", () => {
    const answer = buildPlainAnswer(report({ host: "team.dev", github: repo(), link: open("unconfirmed", "unconfirmed"), stops: [stop("https://team.dev/")] }));
    expect(plainAnswerSummary(answer)).toBe("The code is real and active. We found no proof that this coin belongs to the project.");
    expect(answer.tone).toBe("warn");
    expect(answer.change).toContain("The project showing this coin address on its own website.");
  });

  it("uses an exact Jupiter verification as a lead, never as proof", () => {
    const answer = buildPlainAnswer(report({ host: "griffain.com", link: open("unconfirmed"), stops: [stop("https://griffain.com/sign-in")], deep: { metadata: { jupiterVerified: true } } }));
    expect(answer.token).toMatchObject({ tone: "good", label: "Likely" });
    expect(answer.token.lines).toHaveLength(2);
    expect(answer.tech).toMatchObject({ tone: "none", label: "Behind a login" });
  });

  it("answers for a coin that CoinGecko lists with the project's website", () => {
    const listed = (listing: Record<string, unknown>, host: string | null = "venice.ai") => {
      const value = report({ host, link: host ? open("unconfirmed") : null, stops: host ? [stop("https://" + host + "/")] : [] });
      value.chain!.listing = { name: "Venice Token", site: "venice.ai", url: "https://www.coingecko.com/en/coins/venice-token", ...listing };
      return buildPlainAnswer(value).token;
    };
    expect(listed({})).toMatchObject({ tone: "good", label: "Likely", lines: [{ text: "CoinGecko lists this exact address for venice.ai." }, {}] });
    expect(listed({}, null)).toMatchObject({ label: "Likely", lines: [{ text: "CoinGecko lists this exact address as Venice Token." }] });
    // Somebody else's website on a listed coin stays unproven.
    expect(listed({ site: "other.xyz" })).toMatchObject({ tone: "warn", label: "Not proven" });
  });

  it("does not take a staking contract for the creator, or a stablecoin for an empty website", () => {
    const holders = (totalHolders: number) => ({ holders: { verdict: "OK", totalHolders, distribution: { devPct: 0, insidersPct: 0, snipersPct: 0, controllerPct: 29.1 } } });
    const minting = (ownerIsContract: boolean) => ({ honeypotStatus: "SELLABLE", ownerAddress: "0x1", ownershipRenounced: false, ownerIsContract, capabilities: { mintable: true } });
    expect(buildPlainAnswer(report({ deep: holders(162_357), evm: minting(true) }))).toMatchObject({
      coin: { tone: "good" }, open: expect.arrayContaining(["A contract can still create new coins. We did not check its rules."]) });
    expect(buildPlainAnswer(report({ deep: holders(900) })).coin.lines[0].text).toBe("The contract that controls this coin holds 29.1% of the coins.");
    expect(buildPlainAnswer(report({ evm: minting(false) })).coin).toMatchObject({ tone: "warn", lines: [{ text: "Someone can still create new coins, which makes yours worth less." }] });
    const usdc = { symbol: "USDC", verifiedAsset: { symbol: "USDC", issuer: "Circle", officialDomain: "circle.com" } };
    const answer = buildPlainAnswer(report({ host: "circle.com", stops: [stop("https://circle.com/")], token: usdc }));
    expect(answer).toMatchObject({ tone: "good", lead: ["The coin itself is the product.", "This is the official coin."],
      tech: { label: "The coin is the product", lines: [{ text: "USDC is the product here, and Circle issues it." }, { text: "120,000 wallets hold it." }] } });
  });

  it("puts a coin that can trap you before everything else", () => {
    const answer = buildPlainAnswer(report({ host: "team.dev", github: repo(), link: open("unconfirmed", "unconfirmed"), stops: [stop("https://team.dev/")], evm: { honeypotStatus: "HONEYPOT", verdict: "CRITICAL", isDeployed: true, bytecodeBytes: 10 } }));
    expect(answer.lead[1]).toBe("The coin itself is dangerous.");
    expect(answer.coin).toMatchObject({ tone: "bad", label: "Yes, it can" });
    expect(answer.tone).toBe("bad");
  });

  it("never says a website alone is a working product", () => {
    const answer = buildPlainAnswer(report({ host: "just.site", link: open("confirmed"), stops: [stop("https://just.site/")] }));
    expect(answer.tech).toMatchObject({ tone: "warn", label: "Only a website" });
    expect(answer.lead[0]).toContain("no proof that a product works");
  });

  it("reports copies, empty repositories and stale work for what they are", () => {
    const label = (github: GitHubForensicReport) => buildPlainAnswer(report({ github, link: open(null, "unconfirmed") })).tech.label;
    expect(label(repo({ isFork: true }))).toBe("Weak code");
    expect(label(repo({ hasPackageManifest: false }))).toBe("Weak code");
    expect(label(repo({ recentCommitCount: 0 }))).toBe("Weak code");
    expect(label(repo({ updatedAt: "2026-01-01T00:00:00Z" }))).toBe("Old code");
    // The HTML fallback cannot always list files. That is missing data, not a finding.
    expect(label(repo({ hasPackageManifest: false, topLevelFiles: [] }))).toBe("Real code");
  });

  it("shows a false claim, but leaves coin findings to the coin answer", () => {
    const row = (claim: string) => [{ claim, status: "CONTRADICTED" as const, evidence: "It is not there.", source: { label: "Project website" } }];
    expect(buildPlainAnswer(report({ claims: row("Live AI / working app claim") })).tech).toMatchObject({ tone: "bad", label: "A claim is false" });
    expect(buildPlainAnswer(report({ claims: row("EVM swap and contract inspection (Base)") })).tech.label).not.toBe("A claim is false");
  });

  it("answers for a repository or website without a coin", () => {
    const answer = buildPlainAnswer(report({ chain: null, github: repo() }));
    expect(answer.tech.label).toBe("Real code");
    expect(answer.token.label).toBe("No coin checked");
    expect(answer.coin.tone).toBe("none");
    expect(answer.lead).toEqual(["The code is real and active."]);
  });

  it("keeps a thin market and a serial launcher visible on a clean contract", () => {
    const answer = buildPlainAnswer(report({ deep: { metadata: {}, market: { liquidityUsd: 1_803 }, devHistory: { coinsLaunchedCount: 23 } } }));
    expect(answer.coin.label).toBe("Be careful");
    expect(answer.coin.lines.map(line => line.text).join(" ")).toContain("23 coins");
  });

  it("counts a running app only when its own server answers", () => {
    const receipt = (endpoint: string, extra = {}) => ({ endpoint, method: "GET" as const, status: 200, json: true, origin: "same-origin" as const, ...extra });
    const browser = (rows: ReturnType<typeof receipt>[]) => ({ mode: "remote-cdp", stops: [stop("https://app.dev/", { networkReceipts: rows })] }) as unknown as BuildCheckReport["browser"];
    expect(projectAppAnswers(browser([receipt("https://app.dev/api/:value")]), "app.dev")).toBe(true);
    expect(projectAppAnswers(browser([receipt("https://app.dev/:value/:value")]), "app.dev")).toBe(false);
    expect(projectAppAnswers(browser([receipt("https://app.dev/api/:value", { status: 500 })]), "app.dev")).toBe(false);
    expect(projectAppAnswers(browser([receipt("https://github.com/api/:value", { origin: "other" })]), "app.dev")).toBe(false);
  });

  it("recognizes a domain that is for sale without blaming shops that sell domains", () => {
    expect(isParkedStop({ url: "https://elizaos.ai/lander", title: "", textExcerpt: "" })).toBe(true);
    expect(isParkedStop({ url: "https://www.godaddy.com/domainsearch/find", title: "Access Denied", textExcerpt: "" })).toBe(true);
    expect(isParkedStop({ url: "https://old.xyz/", title: "old.xyz", textExcerpt: "This domain is for sale. Make an offer." })).toBe(true);
    expect(isParkedStop({ url: "https://real.app/", title: "Real", textExcerpt: "Buy this domain and more. ".repeat(80) })).toBe(false);
    expect(isParkedStop({ url: "https://real.app/lander", title: "Real", textExcerpt: "Everything our product does. ".repeat(20) })).toBe(false);
    expect(readProjectSite({ mode: "remote-cdp", stops: [stop("https://x.dev/", { statusCode: 404 })] } as unknown as BuildCheckReport["browser"], { hostname: "x.dev" })).toMatchObject({ state: "error", status: 404 });
  });

  it("never mistakes the shop that sells a coin for the project's own product", () => {
    expect(isProjectOwnPage("https://www.daos.fun/" + MINT, MINT)).toBe(false);
    expect(isProjectOwnPage("https://pump.fun/coin/" + MINT)).toBe(false);
    expect(isProjectOwnPage("https://some-new-launchpad.example/t/" + MINT, MINT)).toBe(false);
    expect(isProjectOwnPage("https://dexscreener.com/")).toBe(false);
    // Raydium and Jupiter have coins of their own, and their front page is the product.
    expect(isProjectOwnPage("https://raydium.io/", MINT)).toBe(true);
    expect(isProjectOwnPage("https://elizaos.ai/", MINT)).toBe(true);
    expect(isProjectOwnPage("https://funpump.fun.dev/", MINT)).toBe(true);
  });

  it("says its own attempt failed instead of blaming the project", () => {
    const answer = buildPlainAnswer({ ...report({ host: "griffain.com", link: open("unconfirmed") }), browser: { mode: "remote-cdp", stops: [], navigationLog: [{ target: "https://griffain.com/" }] } } as unknown as BuildCheckReport);
    expect(answer.tech).toMatchObject({ tone: "none", label: "Could not open it" });
    expect(answer.lead[0]).toContain("this time");
  });

  it("does not claim that a page failed when nobody opened it", () => {
    const untouched = buildPlainAnswer(report({ chain: null, github: repo(), host: "elizaresearch.ai" }));
    expect(JSON.stringify(untouched)).not.toContain("elizaresearch.ai");
  });

  it("opens a project's front page before its docs or shop", () => {
    expect(rankProjectSites(["https://docs.swarms.world/en/latest/", "http://swarms.ai/", "https://shop.swarms.ai"])[0]).toBe("http://swarms.ai/");
    expect(rankProjectSites(["https://a.dev/manifesto.html", "https://a.dev/"])).toEqual(["https://a.dev/", "https://a.dev/manifesto.html"]);
  });

  it("does not let code found through an X account vouch for the coin", () => {
    const link = resolveProjectTokenLink({ address: MINT, browser: { stops: [] } as unknown as BuildCheckReport["browser"], github: repo({ foundVia: "elizaos" }), domain: null, xPost: null });
    expect(link?.repository).toBe("unconfirmed");
  });

  it("writes a share text that carries all three answers", () => {
    const text = plainAnswerShareText(buildPlainAnswer(report({ github: repo(), link: open(null, "unconfirmed") })), "$ai16z", "https://sol-shield.xyz/x");
    for (const question of Object.values(PLAIN_QUESTIONS)) expect(text).toContain(question);
    expect(text.length).toBeLessThan(420);
  });

  it("has every sentence in Indonesian, Dutch and French", () => {
    const source = fs.readFileSync(new URL("../src/lib/buildcheck/plain-answer.ts", import.meta.url), "utf8");
    const strings = [...new Set([
      ...[...source.matchAll(/"((?:\{0\}|[A-Z])[^"\n]* [^"\n]*)"/g)].map(match => match[1]),
      ...[...source.matchAll(/label: (?:[^"\n,]*\? )?"([^"\n]+)"(?: : "([^"\n]+)")?/g)].flatMap(match => [match[1], match[2]]),
    ])].filter((text): text is string => Boolean(text) && text !== "Observed project API responses");
    expect(strings.length).toBeGreaterThan(80);
    for (const text of strings) {
      const row = plainAnswerMessages[text];
      expect(row, text).toBeDefined();
      const slots = (value: string) => (value.match(/\{\d\}/g) ?? []).sort().join();
      for (const translated of row) expect(slots(translated), translated).toBe(slots(text));
    }
    expect(buildTechnicalText("id", "team/app is public, with 7,489 stars. Last update: 27 Dec 2026.")).toBe("team/app terbuka, dengan 7,489 bintang. Terakhir diperbarui: 27 Dec 2026.");
  });
});
