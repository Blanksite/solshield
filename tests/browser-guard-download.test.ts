import { readFileSync, statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import manifest from "../extension/public/manifest.json";
import PrivacyPolicyPage from "../src/app/privacy/page";
import { SiteLanguageProvider } from "../src/components/SiteLanguage";
import ArchitecturalProofStrip from "../src/components/landing/ArchitecturalProofStrip";
import { browserGuardStoreUrl } from "../src/lib/browser-guard-release";

const label = `v${manifest.version} (ZIP)`;
const zip = `/downloads/solshield-browser-guard-v${manifest.version}.zip`;

describe("Browser Guard downloads", () => {
  it.each(["en", "id", "nl", "fr"] as const)("offers the Chrome Web Store first, then the current ZIP and manual setup, in %s", (lang) => {
    const html = renderToStaticMarkup(createElement(ArchitecturalProofStrip, { lang, darkMode: true, standalone: true }));
    expect(html).toContain(`href="${browserGuardStoreUrl}"`);
    expect(html.indexOf(browserGuardStoreUrl)).toBeLessThan(html.indexOf(zip));
    expect(html).toContain(`href="${zip}"`);
    expect(html).toContain(label);
    expect(html).toContain("chrome://extensions");
    expect(html).toContain("Claim Only");
  });

  it("keeps the signing demo, privacy page and README aligned with the packaged release", () => {
    const demo = readFileSync("public/demos/browser-guard/index.html", "utf8");
    const policy = renderToStaticMarkup(createElement(SiteLanguageProvider, { children: createElement(PrivacyPolicyPage) }));
    for (const page of [demo, policy]) {
      expect(page).toContain(`href="${zip}"`);
      expect(page).toContain(label);
    }
    expect(readFileSync("README.md", "utf8")).toContain(`https://sol-shield.xyz${zip}`);
    expect(statSync(`public${zip}`).size).toBeGreaterThan(0);
  });
});
