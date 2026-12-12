import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_WATCH_CHAINS,
  extractPresentCardChains,
  extractPresentChains,
  formatCardMaskedAddress,
  getCardBalanceDisplay,
  getReviewCountdown,
  getWalletChainCardTheme,
  resolveCardChainFromNetwork,
  WALLET_CHAIN_CARD_THEMES,
} from "../src/lib/wallet-card-themes";
import type { TrackedWalletItem } from "../src/lib/wallet-watch-client";

describe("Multi-Chain Physical Wallet Card Themes", () => {
  it("assigns a unique surface motif, gradient, tier code, and existing artwork asset to every supported chain", () => {
    const motifs = new Set<string>();
    const gradients = new Set<string>();
    const tierCodes = new Set<string>();
    const artworks = new Set<string>();

    for (const chain of ALL_WATCH_CHAINS) {
      const theme = getWalletChainCardTheme(chain);
      expect(theme.chain).toBe(chain);
      expect(theme.networkLabel.length).toBeGreaterThan(0);
      expect(theme.monogram.length).toBeGreaterThan(0);
      expect(theme.artworkUrl).toMatch(/^\/images\/wallet-cards\/[a-z]+\.jpg$/);
      expect(existsSync(join(process.cwd(), "public", theme.artworkUrl))).toBe(true);
      expect(["silver", "gold", "platinum"]).toContain(theme.chipVariant);
      motifs.add(theme.motif);
      gradients.add(theme.backgroundCss);
      tierCodes.add(theme.tierCode);
      artworks.add(theme.artworkUrl);
    }

    expect(Object.keys(WALLET_CHAIN_CARD_THEMES)).toHaveLength(8);
    expect(motifs.size).toBe(8);
    expect(gradients.size).toBe(8);
    expect(tierCodes.size).toBe(8);
    expect(artworks.size).toBe(8);
  });

  it("formats Solana Base58 and EVM 0x addresses into embossed card digit groups", () => {
    expect(
      formatCardMaskedAddress("eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH", "solana")
    ).toBe("eRFv  ••••  ••••  tRBH");
    expect(
      formatCardMaskedAddress("0x5136067ccc0065c20ac16cd7191d08564e19d71e", "ethereum")
    ).toBe("0x5136  ••••  ••••  d71e");
    expect(formatCardMaskedAddress("", "solana")).toBe("••••  ••••  ••••  ••••");
    expect(formatCardMaskedAddress("shortaddr", "base")).toBe("shortaddr");
  });

  it("resolves live snapshot balance first, then cached balance, then em-dash fallback", () => {
    const wallet: TrackedWalletItem = {
      id: "solana:abc",
      address: "eRFvZSDGxr4PwjEWeKrQtx8UsywjNhsf5pFXNkZtRBH",
      chain: "solana",
      label: "Vault #1",
      tag: "early_buyer",
      addedAt: "2026-12-11T00:00:00Z",
      lastNativeBalance: "1.2500 SOL",
    };

    expect(getCardBalanceDisplay(wallet)).toBe("1.2500 SOL");
    expect(
      getCardBalanceDisplay(wallet, {
        address: wallet.address,
        chain: "solana",
        networkName: "Solana",
        nativeBalance: "4.8800 SOL",
        nonce: null,
        tokenBalancePct: null,
        latestTxHash: null,
        latestSummary: null,
        latestTimestamp: null,
        explorerUrl: `https://solscan.io/account/${wallet.address}`,
        checkedAt: "2026-12-11T01:00:00Z",
        events: [],
      })
    ).toBe("4.8800 SOL");
    expect(getCardBalanceDisplay({ ...wallet, lastNativeBalance: null })).toBe("—");
  });

  it("returns distinct chains present in canonical order", () => {
    const sample: TrackedWalletItem[] = [
      { id: "1", address: "0x1", chain: "bsc", label: "A", tag: "custom", addedAt: "" },
      { id: "2", address: "sol1", chain: "solana", label: "B", tag: "custom", addedAt: "" },
      { id: "3", address: "0x2", chain: "bsc", label: "C", tag: "custom", addedAt: "" },
      { id: "4", address: "0x3", chain: "base", label: "D", tag: "custom", addedAt: "" },
    ];
    expect(extractPresentChains(sample)).toEqual(["solana", "base", "bsc"]);
  });

  it("resolves Wallet Detox and EVM/Solana network identifiers to canonical chain themes", () => {
    expect(resolveCardChainFromNetwork("solana")).toBe("solana");
    expect(resolveCardChainFromNetwork("sol:mainnet")).toBe("solana");
    expect(resolveCardChainFromNetwork("sol:devnet")).toBe("solana");
    expect(resolveCardChainFromNetwork("evm:ethereum")).toBe("ethereum");
    expect(resolveCardChainFromNetwork("evm:robinhood")).toBe("robinhood");
    expect(resolveCardChainFromNetwork("robinhood")).toBe("robinhood");
    expect(resolveCardChainFromNetwork("bsc")).toBe("bsc");
    expect(resolveCardChainFromNetwork("unknown-net")).toBe("solana");
    expect(
      extractPresentCardChains(["evm:bsc", "sol:mainnet", "evm:base", "bsc", "robinhood"])
    ).toEqual(["solana", "robinhood", "base", "bsc"]);
  });

  it("computes Worthful-style review countdown states deterministically", () => {
    const now = Date.UTC(2026, 11, 12, 12, 0, 0);
    const day = 86_400_000;
    expect(getReviewCountdown(now + 5 * day, now - day, now)).toEqual({
      kind: "reviewed",
      days: 0,
    });
    expect(getReviewCountdown(now - 1000, null, now)).toEqual({
      kind: "dueNow",
      days: 0,
    });
    expect(getReviewCountdown(now + day, null, now)).toEqual({
      kind: "tomorrow",
      days: 1,
    });
    expect(getReviewCountdown(now + 6 * day, null, now)).toEqual({
      kind: "days",
      days: 6,
    });
  });
});
