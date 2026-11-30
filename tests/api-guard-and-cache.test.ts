import { afterEach, beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import {
  authorizeApiCaller,
  checkDistributedFreshRateLimit,
  checkRouteRateLimit,
  resetApiGuardState,
  runGuardedCachedOperation,
  tryAcquireBrowserConcurrencySlot,
  tryConsumeDailyServerBudget,
  tryConsumeDailyBuildCheckWorkBudget,
  tryConsumeDailyServerBudgetAsync,
} from "../src/lib/api-guard";
import { buildCorsHeaders, isExtensionOrigin } from "../src/lib/cors";
import {
  GUARD_COOKIE_NAME,
  isGuardTokenSigningConfigured,
  signGuardToken,
  verifyApiSecretHeader,
  verifyGuardToken,
} from "../src/lib/guard-token";
import { parseBuildCheckInput } from "../src/lib/buildcheck/input-parser";
import { buildBuildCheckCacheKeys, BuildCheckReuseExpiredError, runBuildCheckInvestigation } from "../src/lib/buildcheck/orchestrator";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../src/lib/bounded-json";
import {
  clearScanCache,
  getCachedEntry,
  getScanCacheStats,
  setCachedEntry,
} from "../src/lib/scan-cache";

const TEST_MINT = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";

describe("SolShield API Guard & Anti-Abuse Protections", () => {
  const prevEnv = { ...process.env };

  beforeEach(async () => {
    process.env.SOLSHIELD_API_SECRET = "test-super-secret-token-value-12345";
    process.env.SOLSHIELD_CACHE_DIR = path.join(
      os.tmpdir(),
      "solshield-vitest-cache"
    );
    delete process.env.SOLSHIELD_DISABLE_DISK_CACHE;
    delete process.env.SOLSHIELD_REQUIRE_API_KEY;
    process.env.SOLSHIELD_ALLOWED_EXTENSION_IDS = "abcdefghijklmnopabcdefghijklmnop";
    process.env.SOLSHIELD_TRUSTED_CLIENT_IP_HEADER = "x-forwarded-for";
    process.env.RAILWAY_PUBLIC_DOMAIN = "solshield-web-production.up.railway.app";
    delete process.env.VERCEL;
    delete process.env.SOLSHIELD_DAILY_SERVER_SCANS;
    delete process.env.BUILDCHECK_MAX_CONCURRENT_BROWSERS;
    resetApiGuardState();
    await clearScanCache();
  });

  afterEach(async () => {
    process.env = { ...prevEnv };
    resetApiGuardState();
    await clearScanCache();
  });

  it("meters BuildCheck work separately from BYOK inference", async () => {
    delete process.env.KV_REST_API_URL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    process.env.BUILDCHECK_DAILY_WORK_LIMIT = "1";
    expect(tryConsumeDailyServerBudget("byok")).toBe(true);
    expect(await tryConsumeDailyBuildCheckWorkBudget()).toBe(true);
    expect(await tryConsumeDailyBuildCheckWorkBudget()).toBe(false);
  });

  it("requires fresh admission when a shared BuildCheck scan is gone", async () => {
    await expect(runBuildCheckInvestigation(TEST_MINT, {
      enableBrowser: false,
      requireReuse: true,
    })).rejects.toBeInstanceOf(BuildCheckReuseExpiredError);
  });

  it("accepts JSON objects within the request byte limit", async () => {
    const request = (body: string) => new Request("https://sol-shield.xyz/api/mcp", {
      method: "POST", body,
    });
    await expect(readBoundedJsonObject(request('{"ok":true}'), 32)).resolves.toEqual({ ok: true });
    await expect(readBoundedJsonObject(request('{"ok":true}'), 8)).rejects.toBeInstanceOf(JsonBodyTooLargeError);
    await expect(readBoundedJsonObject(request("null"), 32)).rejects.toThrow("Expected a JSON object.");
  });

  it("signs, verifies, and expires HMAC web session cookies cleanly", async () => {
    const now = 1_760_000_000;
    const token = await signGuardToken(now);
    expect(await verifyGuardToken(token, now + 60)).toBe(true);

    // Tampered token fails
    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}00`;
    expect(await verifyGuardToken(tampered, now + 60)).toBe(false);

    // Expired token (>12h) fails
    expect(await verifyGuardToken(token, now + 13 * 60 * 60)).toBe(false);

    // API secret verification
    expect(await verifyApiSecretHeader("test-super-secret-token-value-12345")).toBe(true);
    expect(await verifyApiSecretHeader("Bearer test-super-secret-token-value-12345")).toBe(true);
    expect(await verifyApiSecretHeader("wrong-secret")).toBe(false);

    // User-Agent binding prevents cookie replay from a different client UA
    const uaToken = await signGuardToken(now, "Mozilla/5.0 Chrome/130");
    expect(await verifyGuardToken(uaToken, now + 60, "Mozilla/5.0 Chrome/130")).toBe(true);
    expect(await verifyGuardToken(uaToken, now + 60, "curl/8.4.0")).toBe(false);
    // Rejects legacy 3-part unbound cookies
    expect(await verifyGuardToken(`${parts[0]}.${parts[1]}.${parts[3]}`, now + 60)).toBe(false);
  });

  it("requires a private secret to issue or verify web-session tokens", async () => {
    const now = 1_760_000_000;
    const token = await signGuardToken(now);
    delete process.env.SOLSHIELD_API_SECRET;
    delete process.env.VENICE_API_KEY;
    process.env.SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";

    expect(isGuardTokenSigningConfigured()).toBe(false);
    await expect(signGuardToken(now)).rejects.toThrow("No private signing secret");
    await expect(verifyGuardToken(token, now + 60)).resolves.toBe(false);

    process.env.VENICE_API_KEY = "test-venice-signing-secret";
    expect(isGuardTokenSigningConfigured()).toBe(true);
    const fallbackToken = await signGuardToken(now);
    await expect(verifyGuardToken(fallbackToken, now + 60)).resolves.toBe(true);
  });

  it("validates strict Chrome Extension origins and enforces UA-bound session cookies on requests", async () => {
    expect(isExtensionOrigin("chrome-extension://abcdefghijklmnopabcdefghijklmnop")).toBe(true);
    expect(isExtensionOrigin("chrome-extension://spoofed-short-origin")).toBe(false);

    process.env.SOLSHIELD_ALLOWED_EXTENSION_IDS = "abcdefghijklmnopabcdefghijklmnop";
    expect(isExtensionOrigin("chrome-extension://abcdefghijklmnopabcdefghijklmnop")).toBe(true);
    expect(isExtensionOrigin("chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba")).toBe(false);
    delete process.env.SOLSHIELD_ALLOWED_EXTENSION_IDS;

    const browserUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0";
    const uaToken = await signGuardToken(undefined, browserUa);
    const stolenReq = new Request("https://sol-shield.xyz/api/buildcheck", {
      method: "POST",
      headers: {
        Host: "sol-shield.xyz",
        Origin: "https://sol-shield.xyz",
        "User-Agent": "python-requests/2.31.0",
        Cookie: `${GUARD_COOKIE_NAME}=${encodeURIComponent(uaToken)}`,
      },
    });
    const stolenRes = await authorizeApiCaller(stolenReq, { profile: "buildcheck" });
    expect(stolenRes.ok).toBe(false);
    if (!stolenRes.ok) expect(stolenRes.status).toBe(401);
  });

  it("blocks unauthorized raw API requests (401) and foreign cross-site requests (403)", async () => {
    const anonReq = new Request("https://solshield-web-production.up.railway.app/api/buildcheck", {
      method: "POST",
    });
    const anonRes = await authorizeApiCaller(anonReq, { profile: "buildcheck" });
    expect(anonRes.ok).toBe(false);
    if (!anonRes.ok) expect(anonRes.status).toBe(401);

    const foreignReq = new Request(
      "https://solshield-web-production.up.railway.app/api/buildcheck",
      {
        method: "POST",
        headers: {
          Origin: "https://evil-phish-clone.xyz",
          "Sec-Fetch-Site": "cross-site",
        },
      }
    );
    const foreignRes = await authorizeApiCaller(foreignReq, { profile: "buildcheck" });
    expect(foreignRes.ok).toBe(false);
    if (!foreignRes.ok) {
      expect(foreignRes.status).toBe(403);
      expect(foreignRes.headers["Access-Control-Allow-Origin"]).toBeUndefined();
    }

      // Never leaks wildcard CORS on web or extension policies
    expect(buildCorsHeaders(foreignReq, "web")["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(buildCorsHeaders(foreignReq, "extension")["Access-Control-Allow-Origin"]).toBeUndefined();

    // Rejects X-Forwarded-Host / Host header CORS bypass attempts on untrusted origins
    const xfhSpoofReq = new Request("https://sol-shield.xyz/api/buildcheck", {
      method: "POST",
      headers: {
        Host: "evil-phish-clone.xyz",
        "X-Forwarded-Host": "evil-phish-clone.xyz",
        Origin: "https://evil-phish-clone.xyz",
      },
    });
    const xfhRes = await authorizeApiCaller(xfhSpoofReq, { profile: "buildcheck" });
    expect(xfhRes.ok).toBe(false);
    if (!xfhRes.ok) expect(xfhRes.status).toBe(403);

    // Rejects bare forged Referer without session cookie on paid web-ai and fresh POST web-tool calls
    const refererSpoofAi = new Request("https://sol-shield.xyz/api/buildcheck/mindshare", {
      method: "POST",
      headers: { Referer: "https://sol-shield.xyz/buildcheck" },
    });
    const refererResAi = await authorizeApiCaller(refererSpoofAi, {
      profile: "web-ai",
      kind: "fresh",
    });
    expect(refererResAi.ok).toBe(false);
    if (!refererResAi.ok) expect(refererResAi.status).toBe(401);

    const refererSpoofPostTool = new Request("https://sol-shield.xyz/api/wallet-detox", {
      method: "POST",
      headers: { Referer: "https://sol-shield.xyz/wallet-detox" },
    });
    const refererResPostTool = await authorizeApiCaller(refererSpoofPostTool, {
      profile: "web-tool",
      kind: "fresh",
    });
    expect(refererResPostTool.ok).toBe(false);
    if (!refererResPostTool.ok) expect(refererResPostTool.status).toBe(401);
  });

  it("allows valid web-session cookie, API secret, BYOK key, and Chrome Extension on extension routes", async () => {
    const token = await signGuardToken();
    const webReq = new Request("https://solshield-web-production.up.railway.app/api/buildcheck", {
      method: "POST",
      headers: {
        Host: "solshield-web-production.up.railway.app",
        Origin: "https://solshield-web-production.up.railway.app",
        Cookie: `${GUARD_COOKIE_NAME}=${encodeURIComponent(token)}`,
        "Sec-Fetch-Site": "same-origin",
      },
    });
    const webAuth = await authorizeApiCaller(webReq, { profile: "buildcheck" });
    expect(webAuth.ok).toBe(true);
    if (webAuth.ok) expect(webAuth.authMode).toBe("web-session");

    const cliReq = new Request("https://solshield-web-production.up.railway.app/api/buildcheck", {
      method: "POST",
      headers: { "x-solshield-api-key": "test-super-secret-token-value-12345" },
    });
    const cliAuth = await authorizeApiCaller(cliReq, { profile: "buildcheck" });
    expect(cliAuth.ok).toBe(true);
    if (cliAuth.ok) expect(cliAuth.authMode).toBe("api-key");

    const byokReq = new Request("https://solshield-web-production.up.railway.app/api/buildcheck", {
      method: "POST",
    });
    const byokAuth = await authorizeApiCaller(byokReq, {
      profile: "buildcheck",
      byokKey: "byok_user_owned_test_placeholder_1234",
    });
    expect(byokAuth.ok).toBe(true);
    if (byokAuth.ok) expect(byokAuth.authMode).toBe("byok");

    // Chrome Extension allowed on extension-hybrid, denied on web-only buildcheck
    const extHeaders = { Origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop" };
    const extAuditReq = new Request(
      "https://solshield-web-production.up.railway.app/api/audit",
      { method: "POST", headers: extHeaders }
    );
    const extAuditAuth = await authorizeApiCaller(extAuditReq, {
      profile: "extension-hybrid",
    });
    expect(extAuditAuth.ok).toBe(true);
    expect(buildCorsHeaders(extAuditReq, "extension")["Access-Control-Allow-Origin"]).toBe(
      "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
    );

    const extBcReq = new Request(
      "https://solshield-web-production.up.railway.app/api/buildcheck",
      { method: "POST", headers: extHeaders }
    );
    const extBcAuth = await authorizeApiCaller(extBcReq, { profile: "buildcheck" });
    expect(extBcAuth.ok).toBe(false);
    if (!extBcAuth.ok) expect(extBcAuth.status).toBe(403);
  });

  it("enforces per-IP fresh rate limits, daily budget caps, and concurrent Chromium slots", () => {
    const ip = "203.0.113.42";
    for (let i = 0; i < 6; i += 1) {
      const r = checkRouteRateLimit("buildcheck", "fresh", ip, "web-session", 1_000_000);
      expect(r.allowed).toBe(true);
    }
    const blocked = checkRouteRateLimit("buildcheck", "fresh", ip, "web-session", 1_000_001);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // Concurrent browser slots capped at 2 by default
    const slot1 = tryAcquireBrowserConcurrencySlot();
    const slot2 = tryAcquireBrowserConcurrencySlot();
    const slot3 = tryAcquireBrowserConcurrencySlot();
    expect(slot1).not.toBeNull();
    expect(slot2).not.toBeNull();
    expect(slot3).toBeNull();
    slot1?.();
    const slotAfterRelease = tryAcquireBrowserConcurrencySlot();
    expect(slotAfterRelease).not.toBeNull();
    slot2?.();
    slotAfterRelease?.();

    // Daily shared server budget blocks distributed IPs once exceeded while exempting BYOK & api-key
    process.env.SOLSHIELD_DAILY_SERVER_SCANS = "2";
    expect(tryConsumeDailyServerBudget("web-session")).toBe(true);
    expect(tryConsumeDailyServerBudget("web-session")).toBe(true);
    expect(tryConsumeDailyServerBudget("web-session")).toBe(false);
    expect(tryConsumeDailyServerBudget("byok")).toBe(true);
    expect(tryConsumeDailyServerBudget("api-key")).toBe(true);
  });
});

describe("SolShield Shared Scan Cache & Singleflight Deduplication", () => {
  const prevEnv = { ...process.env };

  beforeEach(async () => {
    process.env.SOLSHIELD_API_SECRET = "test-super-secret-token-value-12345";
    process.env.SOLSHIELD_CACHE_DIR = path.join(
      os.tmpdir(),
      "solshield-vitest-cache-2"
    );
    process.env.RAILWAY_PUBLIC_DOMAIN = "solshield-web-production.up.railway.app";
    process.env.SOLSHIELD_TRUSTED_CLIENT_IP_HEADER = "x-forwarded-for";
    delete process.env.VERCEL;
    delete process.env.SOLSHIELD_DISABLE_DISK_CACHE;
    resetApiGuardState();
    await clearScanCache();
  });

  afterEach(async () => {
    process.env = { ...prevEnv };
    resetApiGuardState();
    await clearScanCache();
  });

  it("canonicalizes equivalent Solana token inputs and falls back from b0 to b1 cache", () => {
    const bareMint = parseBuildCheckInput(TEST_MINT);
    const dexUrl = parseBuildCheckInput(`https://dexscreener.com/solana/${TEST_MINT}`);
    const pumpUrl = parseBuildCheckInput(`https://pump.fun/coin/${TEST_MINT}`);

    const bareKeys = buildBuildCheckCacheKeys(bareMint, true);
    const dexKeys = buildBuildCheckCacheKeys(dexUrl, true);
    const pumpKeys = buildBuildCheckCacheKeys(pumpUrl, false);

    expect(bareKeys.primaryKey).toBe(`mint:${TEST_MINT}:b1`);
    expect(dexKeys.primaryKey).toBe(`mint:${TEST_MINT}:b1`);
    expect(pumpKeys.primaryKey).toBe(`mint:${TEST_MINT}:b0`);
    expect(pumpKeys.fallbackKeys).toContain(`mint:${TEST_MINT}:b1`);
  });

  it("keeps distinct URL paths and ports in website cache keys", () => {
    const keyFor = (input: string) => buildBuildCheckCacheKeys(parseBuildCheckInput(input), true).primaryKey;
    expect(keyFor("https://example.com/Docs")).not.toBe(keyFor("https://example.com/docs"));
    expect(keyFor("https://example.com/docs")).not.toBe(keyFor("https://example.com:8443/docs"));
    expect(keyFor("https://EXAMPLE.com/docs")).toBe(keyFor("https://example.com/docs"));
  });

  it("reuses stored scan across callers without re-running compute and persists across memory clear", async () => {
    const token = await signGuardToken();
    const makeWebReq = (ip: string, bodyExtra?: Record<string, unknown>) =>
      new Request("https://solshield-web-production.up.railway.app/api/scan-token", {
        method: "POST",
        headers: {
          Host: "solshield-web-production.up.railway.app",
          Origin: "https://solshield-web-production.up.railway.app",
          "x-forwarded-for": ip,
          Cookie: `${GUARD_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
        body: JSON.stringify(bodyExtra ?? {}),
      });

    let computeCount = 0;
    const first = await runGuardedCachedOperation(
      makeWebReq("198.51.100.1"),
      {
        profile: "extension-hybrid",
        namespace: "scan-token",
        cacheKey: TEST_MINT,
        ttlMs: 60_000,
      },
      async () => {
        computeCount += 1;
        return { mint: TEST_MINT, score: 0, run: computeCount };
      }
    );
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.cached).toBe(false);
      expect(first.headers["X-SolShield-Cache"]).toBe("MISS");
    }

    // Second different user gets stored result without re-scanning
    const second = await runGuardedCachedOperation(
      makeWebReq("198.51.100.99"),
      {
        profile: "extension-hybrid",
        namespace: "scan-token",
        cacheKey: TEST_MINT,
        ttlMs: 60_000,
        // Even if normal user passes forceRefresh, cache MUST still be reused
        forceRefresh: true,
      },
      async () => {
        computeCount += 1;
        return { mint: TEST_MINT, score: 99, run: computeCount };
      }
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.cached).toBe(true);
      expect(second.headers["X-SolShield-Cache"]).toBe("HIT");
      expect(second.value.run).toBe(1);
    }
    expect(computeCount).toBe(1);

    // Concurrent parallel calls coalesce into a single execution
    let concurrentRuns = 0;
    const parallelResults = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        runGuardedCachedOperation(
          makeWebReq(`198.51.100.${idx}`),
          {
            profile: "extension-hybrid",
            namespace: "scan-token",
            cacheKey: "AnotherMintParallelTest11111111111111111",
            ttlMs: 60_000,
          },
          async () => {
            concurrentRuns += 1;
            await new Promise((r) => setTimeout(r, 25));
            return { ok: true, id: concurrentRuns };
          }
        )
      )
    );
    expect(concurrentRuns).toBe(1);
    expect(parallelResults.every((r) => r.ok && r.value.id === 1)).toBe(true);

    // Disk persistence fallback works even if memory LRU map is empty
    await setCachedEntry("disk-test", "sample-key", { saved: 42 }, 60_000);
    // Clear memory only while keeping disk files untouched by using raw cache store reset pattern:
    const g = globalThis as unknown as {
      __solshieldScanCacheStore?: { memory: Map<string, unknown> };
    };
    g.__solshieldScanCacheStore?.memory.clear();
    const diskHit = await getCachedEntry<{ saved: number }>("disk-test", "sample-key");
    expect(diskHit?.value.saved).toBe(42);
    expect(getScanCacheStats().diskHits).toBeGreaterThanOrEqual(1);
  });

  it("runs uncached scans independently without replacing a shared cached result", async () => {
    const namespace = "cache-isolation-test";
    const cacheKey = "shared-result";
    const req = new Request("https://sol-shield.xyz/api/scan-token", {
      headers: { "x-solshield-api-key": "test-super-secret-token-value-12345" },
    });
    await setCachedEntry(namespace, cacheKey, "shared", 60_000);
    const options = { profile: "extension-hybrid" as const, namespace, cacheKey: null, ttlMs: 60_000 };
    const results = await Promise.all([
      runGuardedCachedOperation(req, options, async () => "first private result"),
      runGuardedCachedOperation(req, options, async () => "second private result"),
    ]);
    expect(results[0]).toMatchObject({ ok: true, cached: false, value: "first private result" });
    expect(results[1]).toMatchObject({ ok: true, cached: false, value: "second private result" });
    expect(await getCachedEntry(namespace, cacheKey)).toMatchObject({ value: "shared" });
  });

  it("skips cache persistence when resolveTtlMs returns <= 0 so transient fallbacks never poison cache", async () => {
    const token = await signGuardToken();
    const makeWebReq = (ip: string) =>
      new Request("https://solshield-web-production.up.railway.app/api/intent", {
        method: "POST",
        headers: {
          Host: "solshield-web-production.up.railway.app",
          Origin: "https://solshield-web-production.up.railway.app",
          "x-forwarded-for": ip,
          Cookie: `${GUARD_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
        body: JSON.stringify({ prompt: "Swap 1 SOL to USDC" }),
      });

    let attempt = 0;
    const first = await runGuardedCachedOperation(
      makeWebReq("198.51.100.77"),
      {
        profile: "web-ai",
        namespace: "defi-intent",
        cacheKey: "transient-fallback-test",
        ttlMs: 300_000,
        resolveTtlMs: (v) => (v.degraded ? 0 : 300_000),
      },
      async () => {
        attempt += 1;
        return { degraded: attempt === 1, inferenceMode: attempt === 1 ? "deterministic-fallback" : "venice-live-api" };
      }
    );
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.value.degraded).toBe(true);

    const second = await runGuardedCachedOperation(
      makeWebReq("198.51.100.78"),
      {
        profile: "web-ai",
        namespace: "defi-intent",
        cacheKey: "transient-fallback-test",
        ttlMs: 300_000,
        resolveTtlMs: (v) => (v.degraded ? 0 : 300_000),
      },
      async () => {
        attempt += 1;
        return { degraded: false, inferenceMode: "venice-live-api" };
      }
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.cached).toBe(false);
      expect(second.value.inferenceMode).toBe("venice-live-api");
    }
    expect(attempt).toBe(2);
  });

  it("enforces distributed rate limits and daily server budgets via Upstash Redis across serverless cold starts", async () => {
    const prevFetch = globalThis.fetch;
    const counters = new Map<string, number>();

    process.env.KV_REST_API_URL = "https://example-upstash.upstash.io";
    process.env.KV_REST_API_TOKEN = "test-kv-token";
    process.env.SOLSHIELD_DAILY_SERVER_SCANS = "3";

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const rawBody = String(init?.body || "[]");
      const execCmd = (cmd: (string | number)[]) => {
        if (cmd[0] === "INCR") {
          const key = String(cmd[1]);
          const next = (counters.get(key) ?? 0) + 1;
          counters.set(key, next);
          return next;
        }
        if (cmd[0] === "EXPIRE") {
          return 1;
        }
        if (cmd[0] === "GET") {
          return counters.get(String(cmd[1])) ?? null;
        }
        return null;
      };

      if (url.endsWith("/pipeline")) {
        const commands = JSON.parse(rawBody) as (string | number)[][];
        return new Response(
          JSON.stringify(commands.map((c) => ({ result: execCmd(c) }))),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      const cmd = JSON.parse(rawBody) as (string | number)[];
      return new Response(JSON.stringify({ result: execCmd(cmd) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const ip = "198.51.100.200";
      const nowMs = 1_760_000_000_000;

      // Consume 4 fresh slots on serverless instance 1
      for (let i = 0; i < 4; i += 1) {
        const res = await checkDistributedFreshRateLimit("buildcheck", ip, "web-session", nowMs);
        expect(res.allowed).toBe(true);
      }

      // Simulate serverless cold start / second instance wiping in-memory store
      resetApiGuardState();

      // Remaining 2 allowed (5th & 6th), 7th blocked globally by Redis counter
      expect((await checkDistributedFreshRateLimit("buildcheck", ip, "web-session", nowMs)).allowed).toBe(true);
      expect((await checkDistributedFreshRateLimit("buildcheck", ip, "web-session", nowMs)).allowed).toBe(true);
      const blocked = await checkDistributedFreshRateLimit("buildcheck", ip, "web-session", nowMs);
      expect(blocked.allowed).toBe(false);
      expect(blocked.remaining).toBe(0);

      // Daily server scan cap (limit=3) persists across cold starts too
      expect(await tryConsumeDailyServerBudgetAsync("web-session")).toBe(true);
      expect(await tryConsumeDailyServerBudgetAsync("web-session")).toBe(true);
      resetApiGuardState();
      expect(await tryConsumeDailyServerBudgetAsync("web-session")).toBe(true);
      expect(await tryConsumeDailyServerBudgetAsync("web-session")).toBe(false);
      // BYOK & API-key remain exempt
      expect(await tryConsumeDailyServerBudgetAsync("byok")).toBe(true);
      expect(await tryConsumeDailyServerBudgetAsync("api-key")).toBe(true);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
