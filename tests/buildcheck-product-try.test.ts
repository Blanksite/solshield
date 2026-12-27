import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPlainAnswer } from "../src/lib/buildcheck/plain-answer";
import { plainAnswerMessages } from "../src/lib/buildcheck/plain-answer-copy";
import {
  isAnyData, isChatError, isProductData, isRealSearch, isRight, isSameAnswer, movingNumbers, newLines, NONSENSE, probesFor, quoteNumber,
  readField, readWall, safeButtons, type PageField,
} from "../src/lib/buildcheck/product-try-rules";
import { anchorPrograms, collectProductUsage, repositoryOf } from "../src/lib/buildcheck/product-usage";
import { isTryFresh, PRODUCT_TRY_VERSION, productTryUrl } from "../src/lib/buildcheck/site-state";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";
import type { BuildCheckReport, GitHubForensicReport, ProductTry, ProductUsage } from "../src/lib/buildcheck/types";

const field = (hints: string, extra: Partial<PageField> = {}): PageField =>
  ({ index: 0, tag: "input", type: "text", autocomplete: "", hints, privateForm: false, ...extra });
const buttons = (page: string, labels: Array<string | [string, string]>, pressed: string[] = []) =>
  safeButtons(page, labels.map((label, index) => typeof label === "string"
    ? { index, label, kind: "button" as const, href: null }
    : { index, label: label[0], kind: "link" as const, href: label[1] }), new Set(pressed)).map(row => row.label);

describe("what our browser may touch", () => {
  it("types only into questions, searches and coin addresses", () => {
    expect(readField(field("Ask me anything"), "Your AI agent")).toBe("chat");
    expect(readField(field("Send a message...", { tag: "textarea", type: "" }), "Chat with our AI assistant")).toBe("chat");
    expect(readField(field("Paste token address"), "")).toBe("coin");
    expect(readField(field("Enter CA"), "")).toBe("coin");
    expect(readField(field("Contract address (0x…)"), "")).toBe("coin");
    expect(readField(field("Search agents, tokens or wallets"), "")).toBe("search");
    expect(readField(field("", { type: "search" }), "")).toBe("search");
  });

  it("never types into anything personal, public or paid for", () => {
    for (const hints of ["Your email", "Search by email", "Password", "Seed phrase", "Enter private key", "Amount", "Username", "Phone number", "Enter wallet address", "Referral code", "Write a comment", "Your name"]) {
      expect(readField(field(hints), "AI agent chat ask"), hints).toBeNull();
    }
    expect(readField(field("Ask our AI", { privateForm: true }), "AI")).toBeNull();
    expect(readField(field("Ask our AI", { autocomplete: "email" }), "AI")).toBeNull();
    expect(readField(field("Ask our AI", { type: "password" }), "AI")).toBeNull();
    // A message there would be read by people.
    expect(readField(field("Type a message"), "Global chat for holders of our AI agent")).toBeNull();
    expect(readField(field("Send a message"), "Get in touch with the team")).toBeNull();
    // Every request there costs the project money.
    expect(readField(field("Enter a prompt for your image"), "AI art")).toBeNull();
    expect(readField(field("Search the docs"), "")).toBeNull();
  });

  it("presses product buttons first and never money, wallets or accounts", () => {
    const page = "https://tool.dev/";
    expect(buttons(page, ["Features", ["Launch App ↗", "https://app.tool.dev/"], "Connect Wallet", "Buy $TOOL", "Dashboard", "Sign up", "Explore agents"]))
      .toEqual(["Launch App", "Dashboard", "Explore agents", "Features"]);
    for (const label of ["Launch your token", "Launch with SOL", "Try staking now and stake", "Claim airdrop", "Download app", "Open wallet", "Start trading", "Swap", "Mint", "Subscribe", "Join us", "Delete", "Open source", "Read docs", "Open menu"]) {
      expect(buttons(page, [label]), label).toEqual([]);
    }
  });

  it("stays on the project's own site and does not press the same thing twice", () => {
    const page = "https://tool.dev/";
    expect(buttons(page, [["Launch app", "https://evil.example/"], ["Try demo", "https://tool.dev/demo?ref=1"], ["Explore", "https://tool.dev/#explore"], ["Open app", "https://tool.dev/login"], ["App", "https://tool.dev/airdrop/claim"]])).toEqual([]);
    expect(buttons("https://tool.dev/app", [["Tool", "https://tool.dev/"]])).toEqual([]);
    expect(buttons("https://one.vercel.app/", [["Launch app", "https://two.vercel.app/"]])).toEqual([]);
    expect(buttons(page, ["Launch app", "Demo"], ["launch app"])).toEqual(["Demo"]);
    expect(buttons(page, ["Enter complex", "Demo"], ["enter compl"])).toEqual(["Demo"]);
    // Any short link inside the site may be followed, but never a button whose job we do not know.
    expect(buttons(page, [["Registry", "https://tool.dev/registry"], ["Our story", "https://tool.dev/about"], ["Read", "https://tool.dev/blog/one"], ["Home", "https://tool.dev/x"], "Activate"])).toEqual(["Registry"]);
  });
});

describe("how an answer is judged", () => {
  const [sum] = probesFor("chat", field("Ask"), "", []);

  it("counts only what is new and never our own question", () => {
    const fresh = newLines(["Ask our agent", "Price 42"], ["Ask our agent", "Price 42", "You: " + sum.ask, "It is 42."], sum);
    expect(fresh).toEqual(["You:", "It is 42."]);
    expect(isRight(sum, fresh)).toBe(true);
    expect(isRight(sum, ["Price $42.10", "1,420 users", "142", "42%x 4200"].slice(0, 3))).toBe(false);
  });

  it("uses coins of the network that the field asks for", () => {
    expect(probesFor("coin", field("Paste token address"), "", []).map(row => row.shown)).toEqual(["USDC", "Bonk"]);
    expect(probesFor("coin", field("Token address 0x..."), "", []).map(row => row.shown)).toEqual(["USDC", "WETH"]);
  });

  it("searches for a word that the page itself shows", () => {
    expect(probesFor("search", field("Search agents"), "", ["Agents", "Falcon researcher"]).map(row => row.ask)).toEqual(["Falcon", NONSENSE]);
    const [word] = probesFor("search", field("Search"), "solana tools", []);
    expect(word.ask).toBe("solana");
    expect(isRealSearch(["Solana price feed", "Other"], ["No results"], word)).toBe(true);
    expect(isRealSearch(["No results for “solana”"], [`No results for “${NONSENSE}”`], word)).toBe(false);
    expect(isRealSearch(["Solana price feed"], ["Solana price feed"], word)).toBe(false);
    expect(isRealSearch(["Solana", "Solana", "Solana"], ["Solana"], word)).toBe(true);
  });

  it("calls two equal answers canned, but not a refusal or an error", () => {
    expect(isSameAnswer("Our engine is computing alpha for you", "Our engine is computing alpha for you")).toBe(true);
    for (const text of ["Please sign in to continue chatting", "Something went wrong, try again", "I can only help with trading questions", "Rate limit reached for guests"]) expect(isSameAnswer(text, text), text).toBe(false);
    expect(isSameAnswer("ok", "ok")).toBe(false);
  });

  it("tells a door from a product with a wallet button in its corner", () => {
    expect(readWall("https://a.dev/app", ["Welcome", "Connect wallet"], false)).toBe("wallet");
    expect(readWall("https://a.dev/app", ["Sign in to continue", "Continue with Google"], false)).toBe("login");
    expect(readWall("https://a.dev/login", ["Welcome"], false)).toBe("login");
    expect(readWall("https://a.dev/app", ["Connect wallet", "Paste a token to scan it"], true)).toBeNull();
    expect(readWall("https://a.dev/app", ["Connect wallet", ...Array.from({ length: 60 }, (_, index) => `Pool ${index} with 1,2${index} deposits`)], false)).toBeNull();
  });

  it("does not take a guide about wallets for a request", () => {
    expect(readWall("https://a.dev/how", ["Connect", "Choose SOL to connect wallet software such as Phantom, then approve the funding step to deploy.", "Track", "Save your link."], false)).toBeNull();
    expect(buttons("https://a.dev/", [["Protocol guide", "https://a.dev/how"], ["Read more", "https://a.dev/how"]])).toEqual([]);
  });

  it("counts answers of the product, not page code or visitor statistics", () => {
    expect(isProductData("https://a.dev/api/agents", "application/json")).toBe(true);
    expect(isProductData("https://a.dev/api/chat", "text/plain; charset=utf-8", "POST")).toBe(true);
    for (const [url, type] of [["https://a.dev/agents?_rsc=1", "text/x-component"], ["https://www.google-analytics.com/g/collect", "application/json"], ["https://a.dev/_next/data/x/index.json", "application/json"], ["https://pulse.walletconnect.org/e", "application/json"], ["https://a.dev/locales/en", "application/json"], ["https://a.dev/page", "text/html"]] as const) {
      expect(isProductData(url, type), url).toBe(false);
    }
    // Before a number is called made up, everything except statistics counts as data.
    expect(isAnyData("https://firestore.googleapis.com/x")).toBe(true);
    expect(isAnyData("https://us.i.posthog.com/e")).toBe(false);
  });
});

describe("numbers that move without data", () => {
  const samples = (values: string[], near = "agents online") => values.map((text, index) => ({ at: index * 1_200, numbers: [{ key: "B0>", text, near }] }));
  it("finds a counter that keeps inventing new values", () => {
    expect(movingNumbers(samples(["12,840", "12,846", "12,853", "12,855", "12,861"])).map(quoteNumber)).toEqual(["12,861 agents online"]);
  });
  it("leaves clocks, countdowns, intros, slides and still numbers alone", () => {
    expect(movingNumbers(samples(["500", "499", "498", "497", "496"], "seconds left"))).toEqual([]);
    expect(movingNumbers(samples(["1700", "1701.2", "1702.4", "1703.6", "1704.8"], "slot"))).toEqual([]);
    expect(movingNumbers(samples(["2,000", "9,000", "12,840", "12,840", "12,840"]))).toEqual([]);
    expect(movingNumbers(samples(["12:40", "12:41", "12:43", "12:47", "12:49"]))).toEqual([]);
    expect(movingNumbers(samples(["12,840", "12,840", "12,840", "12,840", "12,840"]))).toEqual([]);
    expect(movingNumbers(samples(["41", "47", "44", "49", "43"]))).toEqual([]);
  });
});

const repo = (extra: Partial<GitHubForensicReport> = {}) => ({
  queried: true, exists: true, fullName: "Team/App", url: "https://github.com/Team/App", description: null, stars: 90, forks: 1, openIssues: 0, isFork: false, forkParent: null,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z", ageDays: 300, ownerAccountAgeDays: 900, recentCommitCount: 9, uniqueAuthorCount: 3, burstCommitRatio: 0.1,
  topLanguages: ["Rust"], topLevelFiles: ["Cargo.toml", "Anchor.toml", "package.json"], hasTestsOrCi: true, hasPackageManifest: true, signals: [], ...extra,
}) as GitHubForensicReport;
const program = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

describe("signs that people use it", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  const page = (value: unknown) => ({ text: typeof value === "string" ? value : JSON.stringify(value), json: () => value });
  const read = async (url: string) => {
    if (url.startsWith("https://registry.npmjs.org/")) return page({ objects: [
      { package: { name: "@team/core", links: { repository: "git+https://github.com/team/app.git" } }, downloads: { weekly: 4_200 } },
      { package: { name: "react", links: { repository: "https://github.com/facebook/react" } }, downloads: { weekly: 9_000_000 } },
    ] });
    if (url.startsWith("https://crates.io/")) return page({ crates: [{ id: "app", repository: "https://github.com/someone/app", recent_downloads: 800_000 }] });
    if (url.includes("/releases")) return page([{ assets: [{ name: "App.dmg", download_count: 700 }, { name: "latest.yml", download_count: 90_000 }] }]);
    if (url.endsWith("/Anchor.toml")) return page(`[programs.localnet]\napp = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS"\n[programs.mainnet]\napp = "${program}"\n`);
    return null;
  };
  const rpc = async (method: string) => method === "getMultipleAccounts"
    ? { result: { value: [{ executable: true }] } }
    : { result: Array.from({ length: 40 }, (_, index) => ({ err: index === 3 ? "x" : null, blockTime: now / 1000 - index * 3_600 })) };

  it("counts only what names this repository", async () => {
    expect(await collectProductUsage(repo(), { stops: [] }, { read, rpc, now })).toMatchObject({
      package: { registry: "npm", name: "@team/core", downloads: 4_200 }, app: { downloads: 700 },
      program: { address: program, dayCount: 24, capped: false },
    });
    expect(await collectProductUsage(repo({ isFork: true }), { stops: [] }, { read, rpc, now })).toBeUndefined();
  });
  it("reads repository links and mainnet programs", () => {
    expect(repositoryOf("git+ssh://git@github.com/Team/App.git")).toBe("team/app");
    expect(repositoryOf({ url: "https://github.com/a/b.js/tree/main" })).toBe("a/b.js");
    expect(repositoryOf("https://gitlab.com/a/b")).toBeNull();
    expect(anchorPrograms('[programs.devnet]\na = "' + program + '"')).toEqual([]);
    expect(anchorPrograms('[programs.mainnet]\ntoken = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"')).toEqual([]);
  });
});

describe("the plain answer after a try", () => {
  const report = (extra: Partial<BuildCheckReport>) => ({
    id: "bc_try12345", createdAt: "2026-12-27T12:00:00Z", target: { kind: "website", rawInput: "https://tool.dev" }, claimsVsProof: [], chain: null, github: null,
    domain: { hostname: "tool.dev" }, browser: { mode: "remote-cdp", stops: [{ url: "https://tool.dev/", title: "Tool", stepLabel: "Site · tool.dev", textExcerpt: "", screenshotBase64: "", outboundGithub: [], outboundX: [], outboundSolanaAddresses: [], networkHosts: [], xhrCount: 0, loadTimeMs: 1, hasPlaceholderCopy: false, statusCode: 200 }] },
    ...extra,
  }) as unknown as BuildCheckReport;
  const trial = (extra: Partial<ProductTry>): ProductTry => ({ version: PRODUCT_TRY_VERSION, host: "tool.dev", checkedAt: "2026-12-27T12:01:00Z", elapsedMs: 31_400, verdict: "quiet", chosenBy: "rules", pressed: 3, steps: [], ...extra });
  const usage = (extra: Partial<ProductUsage>): ProductUsage => ({ checkedAt: "2026-12-27T12:00:00Z", ...extra });

  it("turns a proven product into the main reason", () => {
    const proof = "We asked its AI two questions with known answers, and both were right.";
    expect(buildPlainAnswer(report({ productTry: trial({ verdict: "works", proof }) })).tech).toMatchObject({ tone: "good", label: "Running", lines: [{ text: proof }] });
    expect(buildPlainAnswer(report({ github: repo(), productTry: trial({ verdict: "works", proof }) })).tech.label).toBe("Real and running");
  });
  it("ignores a visit that older rules judged", () => {
    expect(buildPlainAnswer(report({ productTry: trial({ version: 1, verdict: "runs", proof: "Old proof." }) })).tech.label).toBe("Only a website");
  });
  it("says what it did when nothing ran, and never calls a door a fake", () => {
    expect(buildPlainAnswer(report({})).tech.label).toBe("Only a website");
    expect(buildPlainAnswer(report({ productTry: trial({}) })).tech.lines[0].text).toBe("We used tool.dev like a visitor for 31 seconds and could not confirm that it works. We found no public code either.");
    expect(buildPlainAnswer(report({ productTry: trial({ verdict: "wall", wall: "wallet" }) })).tech).toMatchObject({ tone: "none", label: "Needs a wallet" });
    expect(buildPlainAnswer(report({ productTry: trial({ verdict: "wall", wall: "login" }) })).tech).toMatchObject({ tone: "none", label: "Behind a login" });
  });
  it("lets a full visit outweigh the first look, so both parts of the page agree", () => {
    const claims = [{ id: "api", claim: "Observed project API responses", status: "VERIFIED", evidence: "x" }] as unknown as BuildCheckReport["claimsVsProof"];
    expect(buildPlainAnswer(report({ github: repo(), claimsVsProof: claims })).tech.label).toBe("Real and running");
    const tried = buildPlainAnswer(report({ github: repo(), claimsVsProof: claims, productTry: trial({}) }));
    expect(tried.tech.label).toBe("Real code");
    expect(tried.open).toContain("We used tool.dev like a visitor for 31 seconds and could not confirm that it works.");
  });
  it("does not blame a product whose chat showed our browser an error", () => {
    const claims = [{ id: "api", claim: "Observed project API responses", status: "VERIFIED", evidence: "x" }] as unknown as BuildCheckReport["claimsVsProof"];
    const fault = "The chat on tool.dev showed our browser an error, so we could not test its answers.";
    const productTry = trial({ chatError: true });
    expect(buildPlainAnswer(report({ productTry })).tech).toMatchObject({ tone: "none", label: "Could not try it", lines: [{ text: fault }] });
    const seen = buildPlainAnswer(report({ claimsVsProof: claims, productTry }));
    expect(seen.tech.label).toBe("Running");
    expect(seen.open).toContain(fault);
    expect(isChatError(["Venice Guest", "An unexpected error occurred. Please try again."])).toBe(true);
    expect(isChatError(["42", "Get Pro Access"])).toBe(false);
  });
  it("counts a result made inside the page only next to public code", () => {
    const productTry = trial({ verdict: "reacts", proof: "We pressed “Run” on tool.dev, and it showed a result." });
    expect(buildPlainAnswer(report({ github: repo(), productTry })).tech.label).toBe("Real and running");
    const alone = buildPlainAnswer(report({ productTry })).tech;
    expect(alone).toMatchObject({ tone: "warn", label: "Only a website" });
    expect(alone.lines.map(line => line.text)).toEqual(["We pressed “Run” on tool.dev, and it showed a result.", "No data came from outside the page, and we found no public code. We cannot tell whether that result is real."]);
  });
  it("warns about canned answers and made-up numbers", () => {
    expect(buildPlainAnswer(report({ github: repo(), productTry: trial({ verdict: "same-answer", proof: "We asked its AI two different questions and got the same answer twice." }) })).tech).toMatchObject({ tone: "warn", label: "Same answer every time" });
    expect(buildPlainAnswer(report({ productTry: trial({ madeUp: "The number…" }) })).tech).toMatchObject({ tone: "warn", label: "Numbers are not live" });
  });
  it("adds real use to real code, and ignores counts that robots make", () => {
    const used = buildPlainAnswer(report({ github: repo(), usage: usage({ package: { registry: "npm", name: "@team/core", downloads: 4_200, period: "week", url: "https://www.npmjs.com/package/@team/core" } }) }));
    expect(used.tech).toMatchObject({ tone: "good", label: "Real and used" });
    expect(used.tech.lines.map(line => line.text)).toContain("Developers downloaded its code package @team/core 4,200 times last week.");
    expect(buildPlainAnswer(report({ github: repo(), usage: usage({ package: { registry: "npm", name: "x", downloads: 90, period: "week", url: "https://www.npmjs.com/package/x" } }) })).tech.label).toBe("Real code");
  });
  it("keeps a proven visit for hours and lets an open one be repeated soon", () => {
    const now = Date.parse("2026-12-27T13:01:00Z");
    expect(isTryFresh(trial({ verdict: "works" }), now)).toBe(true);
    expect(isTryFresh(trial({ verdict: "quiet" }), now)).toBe(false);
    expect(isTryFresh(trial({ verdict: "works", version: 1 }), now)).toBe(false);
    expect(isTryFresh(undefined, now)).toBe(false);
  });
  it("offers a try only where a website can be used", () => {
    expect(productTryUrl(report({}))).toBe("https://tool.dev/");
    expect(productTryUrl(report({ shareable: false }))).toBeNull();
    expect(productTryUrl(report({ domain: null }))).toBeNull();
  });
});

describe("languages", () => {
  it("has every sentence of the try in Indonesian, Dutch and French", () => {
    const driver = fs.readFileSync(new URL("../src/lib/buildcheck/product-try.ts", import.meta.url), "utf8");
    const panel = fs.readFileSync(new URL("../src/components/buildcheck/ProductTryPanel.tsx", import.meta.url), "utf8");
    const strings = [...new Set([
      ...[...driver.matchAll(/(?:doing|fillTemplate)\("([^"]+)"/g), ...driver.matchAll(/"((?:We |\{0\} |“\{0\}” |The number |Two )[^"\n]+\.)"/g)].map(match => match[1]),
      ...[...panel.matchAll(/bt\((?:\w+ \? )?"([^"]+)"(?: : "([^"]+)")?\)/g)].flatMap(match => [match[1], match[2]]),
      ...[...panel.matchAll(/: "([A-Z][^"\n]+ [^"\n]+)"/g), ...panel.matchAll(/setDoing\("([^"]+)"/g), ...panel.matchAll(/\?\? "([A-Z][^"\n]+)"/g)].map(match => match[1]),
    ])].filter((text): text is string => Boolean(text) && text !== "Live");
    expect(strings.length).toBeGreaterThan(45);
    for (const text of strings) {
      expect(plainAnswerMessages[text], text).toBeDefined();
      const slots = (value: string) => (value.match(/\{\d\}/g) ?? []).sort().join();
      for (const translated of plainAnswerMessages[text]) expect(slots(translated), translated).toBe(slots(text));
    }
    expect(buildTechnicalText("id", "We pressed “Launch app” on tool.dev, and it loaded live data.")).toBe("Kami menekan “Launch app” di tool.dev, dan data live-nya muncul.");
  });
});
