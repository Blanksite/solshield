import { describe, expect, it } from "vitest";
import {
  resolveShieldTierForBalance,
  verifyShieldHolderTier,
} from "../shield-tier";

import { SHIELD_LAUNCH_MINT } from "../token-config";

describe("shield-tier", () => {
  it("resolves exact tier boundaries and next-tier progress", () => {
    const free = resolveShieldTierForBalance(25_000);
    expect(free.tier.id).toBe("FREE");
    expect(free.nextTier?.id).toBe("SCOUT");
    expect(free.tokensToNextTier).toBe(75_000);
    expect(free.progressToNextTierPct).toBe(25);

    const scout = resolveShieldTierForBalance(100_000);
    expect(scout.tier.id).toBe("SCOUT");
    expect(scout.tier.maxWatchedWallets).toBe(8);
    expect(scout.nextTier?.id).toBe("GUARDIAN");

    const guardian = resolveShieldTierForBalance(500_000);
    expect(guardian.tier.id).toBe("GUARDIAN");
    expect(guardian.tier.maxWatchedWallets).toBe(20);

    const sentinel = resolveShieldTierForBalance(2_500_000);
    expect(sentinel.tier.id).toBe("SENTINEL");
    expect(sentinel.nextTier).toBeNull();
    expect(sentinel.progressToNextTierPct).toBe(100);
  });

  it("checks the relaunched mint and does not infer burns from supply", async () => {
    const mockFetch: typeof fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.method === "getAccountInfo") {
        expect(body.params[0]).toBe(SHIELD_LAUNCH_MINT);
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
                      supply: "977447288475715",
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
      if (body.method === "getTokenAccountsByOwner") {
        expect(body.params[1].mint).toBe(SHIELD_LAUNCH_MINT);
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
                            amount: "650000000000",
                            uiAmountString: "650000",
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
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const res = await verifyShieldHolderTier(
      "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
      { fetchImpl: mockFetch }
    );
    expect(res.tier.id).toBe("GUARDIAN");
    expect(res.balanceUi).toBe(650_000);
    expect(res.supply.mintAuthorityRevoked).toBe(true);
    expect(res.supply.freezeAuthorityRevoked).toBe(true);
    expect(res.mint).toBe(SHIELD_LAUNCH_MINT);
    expect(res.supply.currentSupply).toBe(977_447_288.48);
    expect(res.supply.burnedAmount).toBeNull();
    expect(res.supply.burnedPct).toBeNull();
  });

  it("rejects invalid Solana wallet addresses", async () => {
    await expect(verifyShieldHolderTier("not-a-solana-wallet")).rejects.toThrow(
      /valid Solana/i
    );
  });
});
