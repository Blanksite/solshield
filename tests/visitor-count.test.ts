import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const module = { exports: {} as { plainAddress: (address: string) => string } };
new Function("module", "location", fs.readFileSync(path.join(root, "public/visitor-count.js"), "utf8"))(module, { origin: "https://sol-shield.xyz" });
const { plainAddress } = module.exports;

describe("visitor count", () => {
  it("sends page names and nothing a visitor checks", () => {
    const site = "https://sol-shield.xyz";
    expect(plainAddress(site + "/buildcheck/feed")).toBe(site + "/buildcheck/feed");
    expect(plainAddress(site + "/")).toBe(site + "/");
    for (const address of [
      "/wallet-detox?address=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "/wallet-detox#EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      "/buildcheck?target=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "/terminal?q=my%20wallet%20was%20drained",
    ]) expect(plainAddress(site + address), address).toBe(site + address.split(/[?#]/)[0]);
    expect(plainAddress(site + "/buildcheck/c/bc_f8b18d49f3/critical-risk")).toBe(site + "/buildcheck/c/id");
    expect(plainAddress(site + "/wallets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48")).toBe(site + "/wallets/id");
    expect(plainAddress(site + "/wallet-incident/report/7654868e")).toBe(site + "/wallet-incident/report/id");
    expect(plainAddress(site + "/buildcheck?utm_source=x&utm_campaign=live-try&target=abc")).toBe(site + "/buildcheck?utm_source=x&utm_campaign=live-try");
    expect(plainAddress(site + "/buildcheck?utm_source=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48")).toBe(site + "/buildcheck");
  });

  it("is on every page that visitors open", () => {
    const pages = ["home", "catalog", "articles", "read/check-a-domain", "read/follow-a-transfer", "read/staking-rewards", "read/token-approvals"].map(name => `public/evidence/${name}.html`);
    for (const page of [...pages, "src/app/layout.tsx"]) expect(fs.readFileSync(path.join(root, page), "utf8"), page).toContain('src="/visitor-count.js" defer');
  });
});
