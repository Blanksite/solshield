import { afterEach, describe, expect, it, vi } from "vitest";
import { bscTraceLink, formatUtc, previewAmount, previewReceipt, receiptLink, receiptTime, reportOrigin, reportSummary } from "../src/app/wallet-incident/report/[id]/presentation";
import type { SharedIncidentReport } from "../src/lib/incident-share-store";
import { mamahramonuCase, mamahramonuOriginalCase } from "../src/lib/incident-mamahramonu";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const receipt = {
  network: "ethereum", networkLabel: "Ethereum", explorerBase: "https://etherscan.io",
  nativeSymbol: "ETH", signature: "0x" + "1".repeat(64), wallet: null, walletObserved: false,
  status: "success", slot: 2, time: null, feePayer: null, fee: null, signers: [],
  transfers: [], approvals: [], balances: [], notes: [],
} satisfies IncidentReport;

afterEach(() => vi.unstubAllEnvs());

describe("shared incident presentation", () => {
  it("describes the four outflows in the expanded snapshot and keeps the original preview scoped to its receipts", () => {
    const saved = { id: "wi_" + "a".repeat(32), savedAt: new Date(0).toISOString() };
    const summary = reportSummary({ ...mamahramonuCase, ...saved });
    expect(summary.receiptCount).toBe("6 receipts");
    expect(summary.description).toContain("An estimated $22,436 in 4 direct token transfers");
    expect(summary.description).toContain("Base");
    expect(summary.description).toContain(mamahramonuCase.valuation.recipient);
    const original = reportSummary({ ...mamahramonuOriginalCase, ...saved });
    expect(original.description).toBe("4 transaction receipts on BSC. Follow the transfers and open their on-chain evidence.");
  });

  it("selects the curated receipt across networks and preserves amount precision in previews", () => {
    const transfer: IncidentTransfer = { asset: "token", amount: "10102.924830221830083803", unit: "USDT", authorityType: "unknown",
      mint: null, source: "from", destination: "to", instruction: "log 2" };
    const first: IncidentReport = { ...receipt, network: "bsc", transfers: [transfer] };
    const selected: IncidentReport = { ...receipt, transfers: [transfer] };
    const generic = { id: "wi_" + "a".repeat(32), title: "Example", savedAt: new Date(0).toISOString(), receipts: [first, selected] };
    expect(previewReceipt(generic)).toBe(first);
    expect(previewReceipt({ ...generic, featuredReceipt: { network: "ethereum", signature: receipt.signature } })).toBe(selected);
    expect(previewReceipt({ ...generic, receipts: [receipt] })).toBe(receipt);
    expect(previewAmount(transfer, "ETH")).toBe("10,102.924830221830083803 USDT");
    expect(previewAmount({ ...transfer, amount: "3", unit: "base units" }, "ETH")).toBe("3 base units");
    expect(previewAmount({ ...transfer, amount: "9".repeat(76), unit: "base units" }, "ETH")).toBe("Transfer amount in receipt");
  });

  it("labels independent networks and preserves the transaction's own explorer", () => {
    const bsc: IncidentReport = { ...receipt, network: "bsc", networkLabel: "BNB Smart Chain", explorerBase: "https://bscscan.com" };
    const shared: SharedIncidentReport = { id: "wi_" + "1".repeat(32), title: "Case", savedAt: new Date(0).toISOString(),
      receipts: [receipt, bsc, { ...bsc, signature: "0x" + "2".repeat(64) }] };
    expect(reportSummary(shared)).toMatchObject({ networks: ["Ethereum", "BNB Smart Chain"], receiptCount: "3 receipts" });
    expect(receiptLink(bsc)).toBe("https://bscscan.com/tx/" + bsc.signature);
    expect(bscTraceLink(bsc)).toBe("https://bsctrace.com/tx/" + bsc.signature);
    expect(bscTraceLink(receipt)).toBeNull();
    expect(receiptLink(receipt)).toBe("https://etherscan.io/tx/" + receipt.signature);
    expect(reportSummary({ ...shared, receipts: [bsc] }).description).toContain("1 transaction receipt on BNB Smart Chain.");
    expect(formatUtc(new Date("2026-11-28T10:19:19Z"))).toBe("28 Nov 2026, 10:19:19 UTC");
    expect(receiptTime(null)).toBe("Block time unavailable");
  });

  it("uses configured site or loopback dev origins and ignores arbitrary host headers", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("APP_PUBLIC_URL", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(reportOrigin("localhost:3001")).toBe("http://localhost:3001");
    expect(reportOrigin("localhost.evil.invalid")).toBe("https://sol-shield.xyz");
    vi.stubEnv("NODE_ENV", "production");
    expect(reportOrigin("localhost:3001")).toBe("https://sol-shield.xyz");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://preview.sol-shield.xyz/");
    expect(reportOrigin("evil.invalid")).toBe("https://preview.sol-shield.xyz");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3333");
    expect(reportOrigin(null)).toBe("http://127.0.0.1:3333");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "invalid URL");
    expect(reportOrigin(null)).toBe("https://sol-shield.xyz");
  });
});
