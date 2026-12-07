import { describe, expect, it } from "vitest";
import { languageNames, responseLanguageInstruction } from "../src/lib/site-language";
import { policyCopy, type PolicyLine } from "../src/app/privacy/policy-copy";
import { studioEvidence, studioText } from "../src/components/landing/studio-copy";
import { preservesEvidence } from "../src/lib/translation-evidence";

describe.each(["id", "nl", "fr"] as const)("website locale %s", lang => {
  it("translates every policy clause and preserves technical literals and links", () => {
    const keys = Object.keys(policyCopy.en) as PolicyLine[];
    expect(Object.keys(policyCopy[lang]).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      const source = policyCopy.en[key], value = policyCopy[lang][key];
      expect(value.trim()).not.toBe("");
      expect(value).not.toEqual(source);
      expect(value.match(/`[^`]+`/g)).toEqual(source.match(/`[^`]+`/g));
      expect(value.match(/\[\[/g)).toEqual(source.match(/\[\[/g));
    }
    expect(policyCopy[lang].remote6).toMatch(/24/);
    expect(policyCopy[lang].collection5).toContain("20");
    expect(policyCopy[lang].contact1).toContain("[[@usesolshield]]");
  });
  it("keeps wallet addresses exact in localized technical prompts", () => {
    const key = "Inspect wallet {0} on Solana Mainnet and verify its owner program, transaction status and safety.";
    const address = "So11111111111111111111111111111111111111112";
    const result = studioText(lang, key, address);
    expect(result).toContain(address);
    expect(result).not.toContain("Inspect wallet");
    expect(studioText(lang, "Freeze Authority")).not.toBe("Freeze Authority");
    expect(responseLanguageInstruction(lang)).toContain(languageNames[lang]);
    const risk = studioEvidence("HIGH RUG / HONEYPOT RISK DETECTED: Transfer Fee Tax (12.50%) & Mint Authority Still Active. Exercise extreme caution before buying or interacting with this token.", lang);
    expect(risk).toContain("12.50");
    expect(risk).not.toContain("Mint Authority");
    expect(studioEvidence("Account " + address + " was not found on Solana Mainnet (it may not exist yet or lives on Devnet).", lang)).toContain(address);
  });
});

it("preserves original evidence when a translation changes an amount or address", () => {
  const address = "So11111111111111111111111111111111111111112";
  expect(preservesEvidence("Paid 2 SOL to " + address, "2 SOL versés à " + address)).toBe(true);
  expect(preservesEvidence("Paid 2 SOL to " + address, "12 SOL versés à " + address)).toBe(false);
  expect(preservesEvidence("Paid 2 SOL to " + address, "2 SOL versés à " + address + "A")).toBe(false);
});

