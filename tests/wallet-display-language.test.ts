import { describe, expect, it } from "vitest";
import { translateWalletDisplay } from "../src/lib/wallet-display-language";
import { mamahramonuCase } from "../src/lib/incident-mamahramonu";
import { getPolicyGuardDemoPresets } from "../src/lib/leansol-presets";

describe.each(["id", "nl", "fr"] as const)("wallet technical language %s", language => {
  it("translates every saved case finding without changing addresses, times, amounts, or position IDs", () => {
    for (const { text } of mamahramonuCase.findings) {
      const translated = translateWalletDisplay(text, language);
      expect(translated).toBeTruthy();
      expect(translated).not.toBe(text);
      for (const value of text.match(/0x[a-f0-9]{40}|\d{2}:\d{2}:\d{2}|\d[\d,]*\.\d+|#\d+/gi) ?? []) {
        expect(translated).toContain(value.replace(/^#/, ""));
      }
    }
  });
  it("translates preset names and their proof explanations", () => {
    for (const preset of getPolicyGuardDemoPresets()) {
      expect(translateWalletDisplay(preset.label, language)).toBeTruthy();
      expect(translateWalletDisplay(preset.description, language)).toBeTruthy();
    }
  });
  it("keeps unrecognized original data out of the authored-text catalog", () => {
    expect(translateWalletDisplay("0x000000000000000000000000000000000000dEaD", language)).toBeUndefined();
    expect(translateWalletDisplay("arbitrary note from a provider", language)).toBeUndefined();
    expect(translateWalletDisplay("__proto__", language)).toBeUndefined();
  });
});

