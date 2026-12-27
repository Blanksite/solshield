import { describe, expect, it, vi } from "vitest";
import { executeStopPlan, runHttpFallbackObservation } from "../src/lib/buildcheck/browser-agent";
import { browserResponseReceipt, publicBrowserNavigationLog, selectPublicProductLink } from "../src/lib/buildcheck/browser-receipts";
import { countProjectRuntimeResponses } from "../src/lib/buildcheck/evidence";
import type { BrowserNavigationReceipt, BrowserRunSummary, BrowserStopCapture } from "../src/lib/buildcheck/types";

const home = "https://shield-example.com/";
const stop = (url: string, overrides?: Partial<BrowserStopCapture>): BrowserStopCapture => ({
  url, title: "Project", stepLabel: "Browser fixture", screenshotBase64: "", textExcerpt: "",
  outboundGithub: [], outboundX: [], outboundSolanaAddresses: [], networkHosts: [],
  xhrCount: 0, loadTimeMs: 120, hasPlaceholderCopy: false, statusCode: 200, ...overrides,
});

describe("BuildCheck browser evidence", () => {
  it("navigates only to a visible, same-origin page selected from the observed links", async () => {
    const receipts = [{ endpoint: home + "api/stats", method: "GET", status: 200, json: true, origin: "same-origin" }] as const;
    const run = vi.fn(async (url: string) => ({
      stop: stop(url, { networkReceipts: url === home + "app" ? [...receipts] : [] }),
      productCandidates: ["/dashboard#session", "//partner.example/app", "/app", "/app/logout", "/stake"],
      websiteUrls: [],
    }));
    const emit = vi.fn();
    const result = await executeStopPlan({ initialUrls: [{ url: home, label: "Site · shield-example.com" }],
      maxStops: 1, followPublicProductLink: true, onNavigation: emit }, [], "chromium", run);
    expect(run.mock.calls.map(([url]) => url)).toEqual([home, home + "app"]);
    expect(result.navigationLog).toMatchObject([
      { target: home, status: 200, source: "input", outcome: "opened" },
      { target: home + "app", status: 200, source: "linked-product", outcome: "opened", responses: receipts },
    ]);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it.each(["http", "redirect", "challenge"] as const)("does not extend the %s pass to a product link", async reason => {
    const run = vi.fn(async () => ({
      stop: stop(reason === "redirect" ? "https://partner.example/" : home,
        reason === "challenge" ? { title: "Just a moment...", statusCode: 403 } : {}),
      productCandidates: ["/app"],
      websiteUrls: [],
    }));
    const result = await executeStopPlan({ initialUrls: [{ url: home, label: "Site · fixture" }],
      maxStops: 1, followPublicProductLink: true }, [], reason === "http" ? "http" : "chromium", run);
    expect(run).toHaveBeenCalledOnce();
    expect(result.navigationLog?.[0].outcome).toBe(reason === "challenge" ? "access-limited" : "opened");
  });

  it("tries another page the project lists when the first one is blocked, and ignores the blocker's links", async () => {
    const docs = "https://docs.shield-example.com/en";
    const run = vi.fn(async (url: string) => ({
      stop: url === home ? stop(home, { statusCode: 429, title: "Vercel Security Checkpoint" }) : stop(url, { outboundGithub: url === docs ? ["team/app"] : [] }),
      websiteUrls: url === home ? ["https://vercel.com/help"] : [],
    }));
    const result = await executeStopPlan({ initialUrls: [{ url: home, label: "Project Site · shield-example.com" }],
      otherSites: [{ url: docs, label: "Project Site · docs.shield-example.com" }], maxStops: 2 }, [], "chromium", run);
    expect(run.mock.calls.map(([url]) => url)).toEqual([home, docs, "https://github.com/team/app"]);
    expect(result.discoveredGithubRepos).toEqual(["team/app"]);
  });

  it("does not open more pages when the first one works", async () => {
    const run = vi.fn(async (url: string) => ({ stop: stop(url), websiteUrls: ["https://coinmarketcap.com/x"] }));
    await executeStopPlan({ initialUrls: [{ url: home, label: "Project Site · x" }], otherSites: [{ url: "https://docs.x.dev/", label: "Project Site · docs.x.dev" }], maxStops: 2 }, [], "chromium", run);
    expect(run.mock.calls.map(([url]) => url)).toEqual([home]);
  });

  it("keeps a blocked HTTP attempt even when there is no rendered stop", async () => {
    const url = "https://8.8.8.8/app";
    const browser = await runHttpFallbackObservation({ initialUrls: [{ url, label: "Site · fixture" }], maxStops: 1 },
      async () => new Response("Access denied", { status: 403 }));
    expect(browser.stops).toEqual([]);
    expect(browser.navigationLog).toMatchObject([{ target: url, transport: "http", status: 403, outcome: "access-limited", responses: [] }]);
  });

  it("leaves external domains, credentialed URLs, and URL parameters out of the linked product plan", () => {
    expect(selectPublicProductLink(home, ["https://shield-example.com.evil.example/app", "/app?api_key=abc",
      "https://user:password@shield-example.com/app", "/app/sign", "/download", "/%61pp"])).toBeUndefined();
    expect(selectPublicProductLink("https://github.com/", ["/app"])).toBeUndefined();
    expect(selectPublicProductLink(home, ["./staking/", "/docs"])).toBe(home + "staking/");
  });

  it("keeps method, status and scope while removing credentials, path values, and queries on archive", () => {
    const receipt = browserResponseReceipt({
      url: "https://secret:hidden@api.shield-example.com/api/tokens/private-key-123/prices?secret=value#secret",
      status: 200, method: "GET", contentType: "application/problem+json; charset=utf-8",
    }, home);
    const input: BrowserNavigationReceipt = {
      target: home + "app?session=value", source: "input", transport: "chromium", outcome: "opened",
      durationMs: 1000, responses: receipt ? [receipt] : [],
    };
    const log = publicBrowserNavigationLog([input]);
    expect(log).toMatchObject([{ target: home + "app", responses: [{
      endpoint: "https://api.shield-example.com/api/tokens/:value/prices", method: "GET",
      status: 200, json: true, origin: "subdomain",
    }] }]);
    expect(JSON.stringify(log)).not.toMatch(/hidden|private-key|secret|session/);
    expect(publicBrowserNavigationLog(log)).toEqual(log);
  });

  it("uses real project JSON from a linked page and excludes blocked, placeholder and third-party responses", () => {
    const json = { url: home + "api/price", status: 200, jsonExcerpt: "{\"price\":1}" };
    const browser: BrowserRunSummary = {
      mode: "local-chromium", executableLabel: "Fixture",
      discoveredGithubRepos: [], discoveredSolanaAddresses: [], discoveredWebsiteUrls: [], discoveredXUrls: [],
      totalXhrObserved: 5, notes: [], stops: [
        stop(home),
        stop(home + "app", { apiPayloads: [json, { ...json, url: "https://telemetry.example/api/price" }] }),
        stop(home + "staking", { apiPayloads: [json] }),
        stop(home + "swap", { statusCode: 403, apiPayloads: [{ ...json, url: home + "api/fee" }] }),
        stop(home + "terminal", { hasPlaceholderCopy: true, apiPayloads: [{ ...json, url: home + "api/tokens" }] }),
        stop("https://external.example/app", { apiPayloads: [{ ...json, url: home + "api/positions" }] }),
      ],
    };
    expect(countProjectRuntimeResponses(browser, "shield-example.com", "shield-example.com")).toBe(1);
    expect(countProjectRuntimeResponses({ ...browser, mode: "http-fallback" }, "shield-example.com", "shield-example.com")).toBe(0);
  });
});
