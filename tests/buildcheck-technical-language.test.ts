import { describe, expect, it } from "vitest";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";

describe("BuildCheck technical report translations", () => {
  const address = "9Yj77D77tE4Dk8QAbASiMJuDoWPscRXqunFyjFoAe3Nb";

  it.each([
    ["id", "Belum ada setoran terverifikasi", "Terverifikasi (14)", "Salin " + address],
    ["nl", "Geen storting geverifieerd", "Geverifieerd (14)", address + " kopiëren"],
    ["fr", "Aucun dépôt vérifié", "Vérifiées (14)", "Copier " + address],
  ] as const)("translates the evidence and controls in %s while preserving the count and address", (lang, evidence, tab, copy) => {
    expect(buildTechnicalText(lang, "No deposit verified")).toBe(evidence);
    expect(buildTechnicalText(lang, "Verified (14)")).toBe(tab);
    expect(buildTechnicalText(lang, "Copy " + address)).toBe(copy);
    expect(buildTechnicalText(lang, address)).toBe(address);
    expect(buildTechnicalText(lang, "Unrecognized project name")).toBe("Unrecognized project name");
    expect(buildTechnicalText(lang, "constructor")).toBe("constructor");
  });

  it("preserves the original English text and intentional surrounding whitespace", () => {
    expect(buildTechnicalText("en", " Deposit evidence ")).toBe(" Deposit evidence ");
    expect(buildTechnicalText("id", " Deposit evidence ")).toBe(" Bukti setoran ");
  });
});

