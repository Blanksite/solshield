import { isBrowserConfigured, runLiveBrowserObservation } from "../src/lib/buildcheck/browser-agent";
import { loadLocalEnvFiles } from "./env-loader";

loadLocalEnvFiles();

/**
 * Confirms that BuildCheck can really open a page in a browser.
 * Run it with the same BUILDCHECK_BROWSER_WS_ENDPOINT that production uses.
 */
async function main(): Promise<void> {
  if (!isBrowserConfigured()) {
    console.error("No browser is configured. Set BUILDCHECK_BROWSER_WS_ENDPOINT, or install Chromium on this machine.");
    process.exit(1);
  }
  const target = process.argv[2] || "https://sol-shield.xyz/";
  const result = await runLiveBrowserObservation({ initialUrls: [{ url: target, label: "Browser check" }], maxStops: 1 });
  const page = result.stops[0];
  if (result.mode === "http-fallback" || !page) {
    console.error("The browser did not answer, so scans would fall back to HTML only. The reason is in the warning above.");
    process.exit(1);
  }
  console.log(`Browser works (${result.mode}). Opened "${page.title}" with ${page.xhrCount} network request(s).`);
}

void main().then(() => process.exit(0));
