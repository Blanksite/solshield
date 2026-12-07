import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { browserResponseReceipt, publicBrowserNavigationLog } from "../src/lib/buildcheck/browser-receipts";
import { checkScannerClaim } from "../src/lib/buildcheck/scanner-functional-check";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";

const wrappedSol = "So11111111111111111111111111111111111111112";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const program = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const fixture: Record<string, { decimals: number; mintAuthority: string | null }> = {
  [wrappedSol]: { decimals: 9, mintAuthority: null },
  [usdc]: { decimals: 6, mintAuthority: usdc }, // Synthetic reference for this offline fixture.
};
const mainOrigin = "https://public-scanner.example";

function lookupReceipt(url: string, anonymous = true, method = "GET") {
  return browserResponseReceipt({ url, method, status: 200, contentType: "application/json", anonymous }, mainOrigin)!;
}

function report(hostname = "rugcheck.xyz", receipts = [lookupReceipt(`${mainOrigin}/api/v1/tokens/${usdc}/report`)]) {
  const navigationLog = publicBrowserNavigationLog([{
    target: mainOrigin, source: "input", outcome: "opened", transport: "chromium", durationMs: 18, responses: receipts,
  }]);
  return { target: { kind: "website", hostname }, browser: { navigationLog } } as BuildCheckReport;
}

describe("public scanner functional checks", () => {
  let localOrigin = "";
  const server = createServer(async (req, res) => {
    const path = req.url ?? "/";
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && path === "/rpc") {
      const blocks = [];
      for await (const block of req) blocks.push(block);
      const rpc = JSON.parse(Buffer.concat(blocks).toString());
      if (rpc.method !== "getMultipleAccounts" || rpc.params[1]?.commitment !== "finalized") {
        res.statusCode = 400; res.end("{}"); return;
      }
      const value = rpc.params[0].map((mint: string) => ({
        executable: false, owner: program, data: { parsed: { type: "mint", info: fixture[mint] } },
      }));
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 123456 }, value } }));
      return;
    }
    const mint = /^\/(?:api\/)?v1\/tokens\/([^/]+)\/report$/.exec(path)?.[1];
    if (req.method !== "GET" || !mint) { res.statusCode = 404; res.end("{}"); return; }
    if (!fixture[mint]) { res.statusCode = 400; res.end(JSON.stringify({ error: "invalid mint address" })); return; }
    res.end(JSON.stringify({ mint, tokenProgram: program, token: fixture[mint] }));
  });
  beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("No local fixture address");
    localOrigin = "http://127.0.0.1:" + addr.port;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });

  // Production traffic uses the DNS-pinned public transport. All tests route exclusively to this loopback fixture.
  const localRequest = (url: string, init: RequestInit) => fetch(localOrigin + (new URL(url).hostname === "api.mainnet-beta.solana.com"
    ? "/rpc" : new URL(url).pathname), init);

  it.each(["rugcheck.xyz", "public-scanner.example"])("verifies %s using two inputs, independent reference, invalid control and fresh GETs", async host => {
    const calls = vi.fn(localRequest);
    const result = await checkScannerClaim(report(host), { request: calls });
    expect(result.status).toBe("verified");
    expect(calls).toHaveBeenCalledTimes(6);
    expect(result.steps.map(step => step.label)).toEqual(["Solana reference", "Wrapped SOL report", "USDC report", "Malformed input", "Reopen Wrapped SOL report", "Reopen USDC report"]);
    const hostOfProof = host === "rugcheck.xyz" ? "api.rugcheck.xyz" : "public-scanner.example";
    expect(result.steps.filter(step => step.url).every(step => new URL(step.url!).hostname === hostOfProof)).toBe(true);
    for (const mint of [wrappedSol, usdc]) expect(calls.mock.calls.filter(([url]) => url.includes(mint))).toHaveLength(2);
  });

  it("does not attribute a third-party API, credentials, a masked route or a project merely mentioning RugCheck", async () => {
    const origin = mainOrigin;
    const path = "/v1/tokens/" + wrappedSol + "/report";
    const invalid = [
      lookupReceipt("https://api.rugcheck.xyz" + path),
      lookupReceipt(origin + path + "?key=secret"),
      lookupReceipt(origin + path, false),
      lookupReceipt(origin + path, true, "POST"),
      lookupReceipt(origin + path.replace(wrappedSol, "anything")),
      lookupReceipt(origin + path.replace("/report", "/transfer")),
    ];
    const request = vi.fn(localRequest);
    for (const receipt of invalid) {
      expect(receipt.publicMintReport).toBeUndefined();
      const found = await checkScannerClaim(report("public-scanner.example", [receipt]), { request });
      expect(found.status).toBe("unsupported");
    }
    expect((await checkScannerClaim(report("unrelated.example"), { request })).status).toBe("unsupported");
    const linkedThirdParty = { ...report(), target: { kind: "token_ca" }, domain: { hostname: "rugcheck.xyz" } } as BuildCheckReport;
    expect((await checkScannerClaim(linkedThirdParty, { request })).status).toBe("unsupported");
    expect((await checkScannerClaim(report("sol-shield.xyz"), { request })).status).toBe("unsupported");
    expect(request).not.toHaveBeenCalled();
    const archive = JSON.stringify(report("public-scanner.example").browser.navigationLog);
    expect(archive).toContain("publicMintReport");
    expect(archive).not.toContain(usdc);
  });

  it("detects a scanner that ignores the requested mint", async () => {
    const check = await checkScannerClaim(report(), { request: (url, init) => localRequest(url.replace(usdc, wrappedSol), init) });
    expect(check.status).toBe("contradicted");
    expect(check.steps.find(row => row.label === "USDC report")?.detail).toMatch(/different mint/);
  });

  it("checks mint permissions independently even when the address and decimals are right", async () => {
    const check = await checkScannerClaim(report(), { request: async (url, init) => url.includes(usdc)
      ? Response.json({ mint: usdc, tokenProgram: program, token: { decimals: 6, mintAuthority: null } })
      : localRequest(url, init) });
    expect(check.status).toBe("contradicted");
    expect(check.steps.find(step => step.label === "USDC report")?.detail).toContain("Reported mint authority: none");
  });

  it("flags a populated report for malformed input when both valid lookups otherwise pass", async () => {
    const check = await checkScannerClaim(report(), { request: (url, init) => localRequest(url.replace("not-a-solana-mint", wrappedSol), init) });
    expect(check.status).toBe("contradicted");
    expect(check.steps.find(step => step.label === "Malformed input")?.status).toBe("contradicted");
  });

  it("retains initial evidence when the report loses its identifying facts upon reopening", async () => {
    let reads = 0;
    const check = await checkScannerClaim(report(), { request: async (url, init) => {
      if (url.includes(usdc) && ++reads === 2) return Response.json({ report: "loading" });
      return localRequest(url, init);
    } });
    expect(check.status).toBe("partial");
    expect(check.steps.find(row => row.label === "Reopen USDC report")?.status).toBe("unverified");
  });

  it("does not treat a blank route miss as validation or a denied lookup as contradictory evidence", async () => {
    const check = await checkScannerClaim(report(), { request: async (url, init) =>
      url.includes("not-a-solana-mint") ? Response.json({ error: "Route not found" }, { status: 404 }) : localRequest(url, init) });
    expect(check.status).toBe("partial");
    const denied = await checkScannerClaim(report(), { request: async (url, init) =>
      url.includes("/v1/") ? Response.json({ error: "Access denied" }, { status: 403 }) : localRequest(url, init) });
    expect(denied.status).toBe("unavailable");
  });

  it("skips product lookups when the independent reference is unavailable or caller cancels", async () => {
    const request = vi.fn(async () => Response.json({ result: {} }));
    expect((await checkScannerClaim(report(), { request })).status).toBe("unavailable");
    expect(request).toHaveBeenCalledTimes(1);
    expect((await checkScannerClaim(report(), { signal: AbortSignal.abort(), request })).status).toBe("unavailable");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
