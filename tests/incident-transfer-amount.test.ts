import { describe, expect, it } from "vitest";
import { transferAmountView } from "../src/app/wallet-incident/transfer-amount";
import type { IncidentTransfer } from "../src/lib/wallet-incident";

const transfer: IncidentTransfer = {
  instruction: "log 1", asset: "token", source: "from", destination: "to", authorityType: "unknown",
  mint: "0x" + "1".repeat(40), amount: "120000000000000", unit: "base units",
};
const estimated: IncidentTransfer = {
  ...transfer, tokenSymbol: "CYC", tokenName: "Cycle Network Token", tokenLabelSource: "contract",
  tokenLabelBlock: "latest", currentTokenAmount: "0.00012", tokenMetadataBlock: "latest",
};

describe("incident transfer amounts", () => {
  it.each([
    ["en", "≈ 0.00012 CYC", "Current contract label", "Token amount unavailable"],
    ["id", "≈ 0,00012 CYC", "Label dari kontrak saat ini", "Jumlah token tidak tersedia"],
    ["nl", "≈ 0,00012 CYC", "Huidige naamgeving van het contract", "Tokenbedrag niet beschikbaar"],
    ["fr", "≈ 0,00012 CYC", "Libellé actuel fourni par le contrat", "Montant en jetons indisponible"],
  ] as const)("distinguishes a current estimate from the raw receipt in %s", (lang, headline, labelSource, unknown) => {
    const view = transferAmountView(estimated, "BNB", lang);
    expect(view).toMatchObject({ headline, labelSource, raw: transfer.amount });
    expect(view.estimateNote).toBeTruthy();
    if (lang !== "en") expect(view.estimateNote).not.toBe(transferAmountView(estimated, "BNB", "en").estimateNote);
    expect(transferAmountView(transfer, "BNB", lang)).toMatchObject({ headline: unknown, raw: transfer.amount, estimateNote: undefined });
  });

  it("keeps receipt-block amounts exact even when only the label comes from the current contract", () => {
    const exact = { ...estimated, amount: "9007199254740993.000000000000000001", unit: "CYC",
      rawAmount: "9007199254740993000000000000000001", tokenMetadataBlock: "receipt" as const };
    expect(transferAmountView(exact, "BNB", "en")).toMatchObject({ headline: "9,007,199,254,740,993.000000000000000001 CYC",
      raw: exact.rawAmount, labelSource: "Current contract label", estimateNote: undefined });
  });

  it("keeps registry provenance distinct from a contract-supplied name and handles earlier receipts", () => {
    const known = { ...transfer, amount: "1.25", unit: "USDT", tokenLabelSource: "registry" as const };
    expect(transferAmountView(known, "BNB", "en")).toMatchObject({ headline: "1.25 USDT", labelSource: "Listed for this contract" });
    expect(transferAmountView({ ...transfer, unit: undefined, asset: "native", amount: "0.031" }, "BNB", "nl").headline).toBe("0,031 BNB");
    expect(transferAmountView({ ...transfer, tokenId: "9007199254740995", amount: null }, "BNB", "nl").headline).toBe("NFT #9007199254740995");
  });
});
