import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardApiRoute, resetApiGuardState } from "../api-guard";
import * as leansolSim from "../leansol-simulator";
import * as projectWatchdog from "../project-watchdog";
import {
  cacheShieldHolderBalance,
  extractHolderWalletFromRequest,
  HOLDER_WALLET_COOKIE,
  HOLDER_WALLET_HEADER,
  resetShieldTierCacheForTests,
  resolveCachedShieldTier,
} from "../shield-tier";
import { POST as shieldTierPost } from "../../app/api/shield-tier/route";
import { GET as mcpGet } from "../../app/api/mcp/route";
import { POST as simulateLeanPost } from "../../app/api/simulate-lean/route";
import { POST as walletTrackerPost } from "../../app/api/wallet-tracker/route";
import { POST as watchdogPost } from "../../app/api/watchdog/route";
import { resolveTelegramMessageAction, type TgMessage } from "../../../worker/tg-client";
import {
  clearTgChatHolderWallet,
  getTgChatHolderWallet,
  loadTgBotState,
  saveTgBotState,
  setTgChatHolderWallet,
  upsertTgWatchedProject,
  upsertTgWatchedWallet,
} from "../../../worker/tg-state";

vi.mock("../upstash-rest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../upstash-rest")>()),
  getUpstashConfig: () => null,
  runUpstashCommand: vi.fn(async () => "OK"),
  runUpstashPipeline: vi.fn(async () => null),
}));

const SCOUT_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const GUARDIAN_WALLET = "eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH";
const FREE_WALLET = "So11111111111111111111111111111111111111112";

describe("$SHIELD Backend Tier Enforcement", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.VERCEL = "1";
    process.env.SOLSHIELD_REQUIRE_API_KEY = "false";
    resetApiGuardState();
    resetShieldTierCacheForTests();
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.restoreAllMocks();
    resetApiGuardState();
    resetShieldTierCacheForTests();
  });

  it("returns FREE with zero RPC calls for anonymous users and caches RPC holder lookups", async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        tokenAmount: {
                          amount: "150000000000",
                          uiAmountString: "150000",
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const anon = await resolveCachedShieldTier(null, { fetchImpl: fetchSpy });
    expect(anon.tier.id).toBe("FREE");
    expect(anon.rateMultiplier).toBe(1);
    expect(anon.source).toBe("anonymous");
    expect(fetchSpy).not.toHaveBeenCalled();

    const first = await resolveCachedShieldTier(SCOUT_WALLET, {
      fetchImpl: fetchSpy,
      nowMs: 1_000_000,
    });
    expect(first.tier.id).toBe("SCOUT");
    expect(first.rateMultiplier).toBe(3);
    expect(first.source).toBe("rpc");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const second = await resolveCachedShieldTier(SCOUT_WALLET, {
      fetchImpl: fetchSpy,
      nowMs: 1_060_000,
    });
    expect(second.tier.id).toBe("SCOUT");
    expect(second.source).toBe("cache");
    expect(second.cached).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Header takes precedence over cookie
    const req = new Request("https://sol-shield.xyz/api/watchdog", {
      headers: {
        [HOLDER_WALLET_HEADER]: GUARDIAN_WALLET,
        cookie: `${HOLDER_WALLET_COOKIE}=${SCOUT_WALLET}`,
      },
    });
    expect(extractHolderWalletFromRequest(req)).toBe(GUARDIAN_WALLET);
  });

  it("syncs and clears the solshield_holder_wallet cookie via POST /api/shield-tier", async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.method === "getAccountInfo") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              value: {
                data: {
                  parsed: {
                    info: {
                      decimals: 6,
                      supply: "977000000000000",
                      mintAuthority: null,
                      freezeAuthority: null,
                    },
                  },
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        tokenAmount: {
                          amount: "120000000000",
                          uiAmountString: "120000",
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    try {
      const verifyRes = await shieldTierPost(
        new NextRequest("https://sol-shield.xyz/api/shield-tier", {
          method: "POST",
          headers: {
            origin: "https://sol-shield.xyz",
            "content-type": "application/json",
            "x-vercel-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({ wallet: SCOUT_WALLET }),
        })
      );
      expect(verifyRes.status).toBe(200);
      const setCookie = verifyRes.headers.get("set-cookie") || "";
      expect(setCookie).toContain(`${HOLDER_WALLET_COOKIE}=${SCOUT_WALLET}`);
      expect(setCookie).toContain("HttpOnly");
      expect(verifyRes.headers.get("X-SolShield-Tier")).toBe("SCOUT");
      const verifyJson = await verifyRes.json();
      expect(verifyJson.enforced).toBe(true);
      expect(verifyJson.tier.id).toBe("SCOUT");

      const clearRes = await shieldTierPost(
        new NextRequest("https://sol-shield.xyz/api/shield-tier", {
          method: "POST",
          headers: {
            origin: "https://sol-shield.xyz",
            "content-type": "application/json",
            "x-vercel-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({ clear: true }),
        })
      );
      expect(clearRes.status).toBe(200);
      expect(clearRes.headers.get("set-cookie") || "").toContain("Max-Age=0");
      expect(clearRes.headers.get("X-SolShield-Tier")).toBe("FREE");
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("scales api-guard & MCP rate limits by $SHIELD tier and shares bucket per wallet across IPs", async () => {
    cacheShieldHolderBalance(SCOUT_WALLET, 150_000);
    cacheShieldHolderBalance(GUARDIAN_WALLET, 600_000);

    const freeGuard = await guardApiRoute(
      new Request("https://sol-shield.xyz/api/mcp", {
        headers: { "x-vercel-forwarded-for": "198.51.100.20" },
      }),
      { profile: "mcp-agent", kind: "fresh" }
    );
    expect(freeGuard.ok).toBe(true);
    if (freeGuard.ok) {
      expect(freeGuard.rateHeaders["X-SolShield-Tier"]).toBe("FREE");
      expect(freeGuard.rateHeaders["X-SolShield-Tier-Multiplier"]).toBe("1");
      expect(freeGuard.rateHeaders["X-RateLimit-Limit"]).toBe("20");
    }

    // SCOUT wallet from IP #1 gets 3x limit (60) and decrements shared wallet bucket
    const scout1 = await guardApiRoute(
      new Request("https://sol-shield.xyz/api/mcp", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.21",
          [HOLDER_WALLET_HEADER]: SCOUT_WALLET,
        },
      }),
      { profile: "mcp-agent", kind: "fresh" }
    );
    expect(scout1.ok).toBe(true);
    if (scout1.ok) {
      expect(scout1.rateHeaders["X-SolShield-Tier"]).toBe("SCOUT");
      expect(scout1.rateHeaders["X-SolShield-Tier-Multiplier"]).toBe("3");
      expect(scout1.rateHeaders["X-RateLimit-Limit"]).toBe("60");
      expect(scout1.rateHeaders["X-RateLimit-Remaining"]).toBe("59");
    }

    // Different IP presenting the SAME SCOUT wallet shares the same wallet bucket -> 58 remaining
    const scout2 = await guardApiRoute(
      new Request("https://sol-shield.xyz/api/mcp", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.99",
          [HOLDER_WALLET_HEADER]: SCOUT_WALLET,
        },
      }),
      { profile: "mcp-agent", kind: "fresh" }
    );
    expect(scout2.ok).toBe(true);
    if (scout2.ok) {
      expect(scout2.rateHeaders["X-RateLimit-Remaining"]).toBe("58");
    }

    // GET /api/mcp surfaces GUARDIAN holderTier metadata and 9x read limit (540)
    const mcpRes = await mcpGet(
      new NextRequest("https://sol-shield.xyz/api/mcp", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.22",
          [HOLDER_WALLET_HEADER]: GUARDIAN_WALLET,
        },
      })
    );
    expect(mcpRes.status).toBe(200);
    expect(mcpRes.headers.get("X-SolShield-Tier")).toBe("GUARDIAN");
    expect(mcpRes.headers.get("X-SolShield-Tier-Multiplier")).toBe("9");
    expect(mcpRes.headers.get("X-RateLimit-Limit")).toBe("540");
    const mcpJson = await mcpRes.json();
    expect(mcpJson.holderTier.id).toBe("GUARDIAN");
    expect(mcpJson.holderTier.rateMultiplier).toBe(9);
  });

  it("enforces Watchdog project slot limits (2 FREE vs 8 SCOUT) with 403 SHIELD_TIER_LIMIT", async () => {
    cacheShieldHolderBalance(SCOUT_WALLET, 120_000);
    const snapshot = await projectWatchdog.probeProjectWatchdogSnapshot({});
    vi.spyOn(projectWatchdog, "probeProjectWatchdogSnapshot").mockResolvedValue(snapshot);

    const syncKey = "b00000000000000000000001";
    const postWatchdog = (repo: string, cookieWallet?: string) =>
      watchdogPost(
        new NextRequest("https://sol-shield.xyz/api/watchdog", {
          method: "POST",
          headers: {
            origin: "https://sol-shield.xyz",
            "content-type": "application/json",
            "x-vercel-forwarded-for": "198.51.100.30",
            ...(cookieWallet
              ? { cookie: `${HOLDER_WALLET_COOKIE}=${cookieWallet}` }
              : {}),
          },
          body: JSON.stringify({ action: "add", syncKey, githubRepo: repo }),
        })
      );

    expect((await postWatchdog("org/proj1")).status).toBe(200);
    expect((await postWatchdog("org/proj2")).status).toBe(200);

    // 3rd project blocked for FREE tier
    const blockedRes = await postWatchdog("org/proj3");
    expect(blockedRes.status).toBe(403);
    const blockedJson = await blockedRes.json();
    expect(blockedJson.code).toBe("SHIELD_TIER_LIMIT");
    expect(blockedJson.limit).toBe(2);
    expect(blockedJson.tier).toBe("FREE");
    expect(blockedJson.upgradeUrl).toBe("/shield");

    // Same user with verified SCOUT wallet cookie unlocks slot #3 (up to 8)
    const unlockedRes = await postWatchdog("org/proj3", SCOUT_WALLET);
    expect(unlockedRes.status).toBe(200);
    const unlockedJson = await unlockedRes.json();
    expect(unlockedJson.projects).toHaveLength(3);
    expect(unlockedJson.tierInfo.id).toBe("SCOUT");
    expect(unlockedJson.tierInfo.maxWatchedProjects).toBe(8);
  });

  it("enforces Wallet Tracker save slot limits (2 FREE vs 8 SCOUT) with 403 SHIELD_TIER_LIMIT", async () => {
    cacheShieldHolderBalance(SCOUT_WALLET, 150_000);
    const syncKey = "c00000000000000000000002";
    const makeWallets = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        address: `0x${(i + 1).toString(16).padStart(40, "0")}`,
        chain: "base",
        label: `Wallet ${i + 1}`,
      }));

    const saveWallets = (count: number, holderWallet?: string) =>
      walletTrackerPost(
        new NextRequest("https://sol-shield.xyz/api/wallet-tracker", {
          method: "POST",
          headers: {
            origin: "https://sol-shield.xyz",
            "content-type": "application/json",
            "x-vercel-forwarded-for": "198.51.100.40",
            ...(holderWallet ? { [HOLDER_WALLET_HEADER]: holderWallet } : {}),
          },
          body: JSON.stringify({
            action: "save",
            syncKey,
            wallets: makeWallets(count),
          }),
        })
      );

    expect((await saveWallets(2)).status).toBe(200);

    const freeBlocked = await saveWallets(3);
    expect(freeBlocked.status).toBe(403);
    const freeJson = await freeBlocked.json();
    expect(freeJson.code).toBe("SHIELD_TIER_LIMIT");
    expect(freeJson.limit).toBe(2);
    expect(freeJson.resource).toBe("watched_wallets");

    const scoutAllowed = await saveWallets(5, SCOUT_WALLET);
    expect(scoutAllowed.status).toBe(200);
    const scoutJson = await scoutAllowed.json();
    expect(scoutJson.count).toBe(5);
    expect(scoutJson.tierInfo.id).toBe("SCOUT");
    expect(scoutJson.tierInfo.maxWatchedWallets).toBe(8);
  });

  it("keeps Lean 4 presets 100% free while enforcing custom replay quotas by $SHIELD tier", async () => {
    cacheShieldHolderBalance(SCOUT_WALLET, 200_000);
    vi.spyOn(leansolSim, "executeLeansolShadowSimulation").mockResolvedValue({
      available: true,
      engine: "MidTermDev/lean-Solana-client (leansol tx)",
      pinnedVersion: "v0.19.0",
      pinnedSha256: "test",
      mode: "rpc-snapshot",
      cluster: "mainnet-beta",
      latencyMs: 12,
      accountsLoaded: 0,
      execution: {
        ok: true,
        result: "Ok",
        computeUnits: 96,
        computeUnitLimit: 200_000,
        feeLamports: 5000,
        logs: [],
        accountDiffs: [],
      },
      parity: {
        status: "VERIFIED_PARITY",
        rpcSuccess: true,
        leansolSuccess: true,
        rpcUnitsConsumed: 96,
        leansolUnitsConsumed: 96,
        warnings: [],
      },
    });

    const callSim = (body: Record<string, unknown>, holderWallet?: string) =>
      simulateLeanPost(
        new NextRequest("https://sol-shield.xyz/api/simulate-lean", {
          method: "POST",
          headers: {
            origin: "https://sol-shield.xyz",
            "content-type": "application/json",
            "x-vercel-forwarded-for": "198.51.100.50",
            ...(holderWallet ? { [HOLDER_WALLET_HEADER]: holderWallet } : {}),
          },
          body: JSON.stringify(body),
        })
      );

    // FREE user: 5 custom replays allowed
    for (let i = 0; i < 5; i++) {
      const res = await callSim({ txBase64: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==" });
      expect(res.status).toBe(200);
      expect(res.headers.get("X-SolShield-CustomSim-Limit")).toBe("5");
    }

    // 6th custom replay blocked with 429 SHIELD_TIER_LIMIT
    const blocked = await callSim({ txBase64: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==" });
    expect(blocked.status).toBe(429);
    const blockedJson = await blocked.json();
    expect(blockedJson.code).toBe("SHIELD_TIER_LIMIT");
    expect(blockedJson.resource).toBe("lean_custom_sim");
    expect(blockedJson.limit).toBe(5);

    // Built-in Policy Guard preset STILL works for FREE even after custom quota is exhausted
    const presetRes = await callSim({ preset: "policy-allow-2sol" });
    expect(presetRes.status).toBe(200);

    // SCOUT holder gets 15 custom replays / 15 min
    const scoutRes = await callSim(
      { txBase64: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==" },
      SCOUT_WALLET
    );
    expect(scoutRes.status).toBe(200);
    expect(scoutRes.headers.get("X-SolShield-CustomSim-Limit")).toBe("15");
    expect(scoutRes.headers.get("X-SolShield-Tier")).toBe("SCOUT");
  });

  it("parses Telegram /linkwallet, /tier, /unlinkwallet commands and persists per-chat holder wallets & tier caps", () => {
    const dm: Omit<TgMessage, "message_id" | "date"> = {
      chat: { id: 777001, type: "private" },
      from: { id: 99, is_bot: false },
    };

    expect(
      resolveTelegramMessageAction(
        { ...dm, message_id: 1, date: 1700000000, text: `/linkwallet ${SCOUT_WALLET}` },
        "UseSolShieldBot"
      )
    ).toEqual({ kind: "link_wallet", address: SCOUT_WALLET });

    expect(
      resolveTelegramMessageAction(
        { ...dm, message_id: 2, date: 1700000001, text: "/tier" },
        "UseSolShieldBot"
      )
    ).toEqual({ kind: "command", command: "tier" });

    expect(
      resolveTelegramMessageAction(
        { ...dm, message_id: 3, date: 1700000002, text: "/unlinkwallet" },
        "UseSolShieldBot"
      )
    ).toEqual({ kind: "unlink_wallet" });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-tg-tier-"));
    const stateFile = path.join(tmpDir, "tg-state.json");
    try {
      const state = loadTgBotState(stateFile);
      setTgChatHolderWallet(state, 777001, SCOUT_WALLET);
      saveTgBotState(stateFile, state);

      const reloaded = loadTgBotState(stateFile);
      expect(getTgChatHolderWallet(reloaded, 777001)).toBe(SCOUT_WALLET);

      // Enforces FREE limit (2) vs SCOUT limit (8)
      expect(
        upsertTgWatchedWallet(reloaded, 777001, { address: FREE_WALLET, chain: "solana", addedAt: "" }, 2).added
      ).toBe(true);
      expect(
        upsertTgWatchedWallet(reloaded, 777001, { address: SCOUT_WALLET, chain: "solana", addedAt: "" }, 2).added
      ).toBe(true);
      expect(
        upsertTgWatchedWallet(reloaded, 777001, { address: GUARDIAN_WALLET, chain: "solana", addedAt: "" }, 2).reachedLimit
      ).toBe(true);
      expect(
        upsertTgWatchedWallet(reloaded, 777001, { address: GUARDIAN_WALLET, chain: "solana", addedAt: "" }, 8).added
      ).toBe(true);

      // Same dynamic cap enforcement for Watchdog projects
      const mkProj = (id: string) =>
        ({ id, label: id, chain: "solana", contractAddress: null, websiteUrl: null, githubRepo: null, reportId: null, addedAt: "", status: "VERIFIED", baseline: { checkedAt: "" }, latest: { checkedAt: "" }, mutations: [] }) as unknown as projectWatchdog.WatchedProjectRecord;
      expect(upsertTgWatchedProject(reloaded, 777001, mkProj("p1"), 2).added).toBe(true);
      expect(upsertTgWatchedProject(reloaded, 777001, mkProj("p2"), 2).added).toBe(true);
      expect(upsertTgWatchedProject(reloaded, 777001, mkProj("p3"), 2).reachedLimit).toBe(true);
      expect(upsertTgWatchedProject(reloaded, 777001, mkProj("p3"), 8).added).toBe(true);

      expect(clearTgChatHolderWallet(reloaded, 777001)).toBe(true);
      expect(getTgChatHolderWallet(reloaded, 777001)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
