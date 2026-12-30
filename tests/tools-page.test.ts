import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("public/evidence/catalog.html", "utf8"), config = readFileSync("next.config.mjs", "utf8");
const copy = new Function("window", ["translations", "catalog-translations"].map(name => readFileSync(`public/evidence/${name}.js`, "utf8")).join("\n") + "return window.solshieldLandingCopy;")({}) as Map<string, Record<string, string>>;
const all = (pattern: RegExp, text = page) => [...text.matchAll(pattern)].map(match => match[1]);
const body = page.slice(page.indexOf("<main>"), page.indexOf("<details"));

describe("the tools page", () => {
  it("has one tile and one row for each of the 25 tools", () => {
    const tiles = all(/data-for="([^"]+)"/g), rows = all(/<li data-tool="([^"]+)" data-keywords/g);
    expect(tiles).toHaveLength(25);
    expect(new Set(tiles)).toEqual(new Set(rows));
    expect(rows).toHaveLength(25);
    // Part of Wallet Terminal, so it isn't counted.
    expect(all(/<li data-tool="([^"]+)" data-again/g)).toEqual(["follow"]);
  });
  it("draws every icon it uses", () => {
    const drawn = new Set(all(/<symbol id="([^"]+)"/g));
    for (const name of all(/<use href="#([^"]+)"/g)) expect(drawn, name).toContain(name);
  });
  it("links to pages that exist, and to its own sections", () => {
    for (const href of all(/<a href="(\/[^"]*)"/g, body)) {
      const path = href.split("#")[0];
      if (path === "/") continue;
      expect(existsSync(`src/app${path}/page.tsx`) || config.includes(`source: "${path}"`), href).toBe(true);
    }
    for (const id of all(/<a href="#([^"]+)"/g, body)) expect(body).toContain(`id="${id}"`);
  });
  it("has every line in four languages", () => {
    const same = /^(?:BuildCheck(?: Pulse)?|Dev Lineage|Token Audit|Holder Snapshot Compare|Wallets to Watch|Browser Guard|Tx Firewall|Phishing Vision|Recipient Check|Airdrop Check|Intent Copilot|Wallet (?:Terminal|Detox|Incident)|Proof-of-Ship Watchdog|Rug Autopsy|Privacy (?:Check|Watch)|SolShield MCP|Policy Lab \(Devnet\)|Blinks Studio|Lean Repo Verifier|Shadow Simulator|\$SHIELD Holder Utility)$/;
    const lines = body.replace(/<svg[\s\S]*?<\/svg>/g, "").split(/<[^>]*>/).map(line => line.trim()).filter(line => line && !same.test(line));
    expect(lines.length).toBeGreaterThan(40);
    for (const line of lines) for (const lang of ["id", "nl", "fr"]) expect(copy.get(line)?.[lang], `${line} ${lang}`).toBeTruthy();
  });
});
