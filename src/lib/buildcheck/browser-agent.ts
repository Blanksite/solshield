import fs from "node:fs";
import { privacyExampleSignatures } from "./privacy-claim";
import os from "node:os";
import path from "node:path";
import puppeteer, { type Browser, type BrowserContext, type HTTPRequest, type Page } from "puppeteer-core";
import {
  decodeHtmlEntities,
  extractEntitiesFromText,
  extractVisibleTextFromHtml,
  isExcludedWebsiteHost,
} from "./input-parser";
import type {
  BrowserInteractiveProbe,
  BrowserNavigationReceipt,
  BrowserResponseReceipt,
  BrowserRunSummary,
  BrowserStopCapture,
  InspectedApiPayload,
} from "./types";
import { assertSafePublicHttpUrl, fetchPublicHttpUrl, isBlockedHostname, readPublicBody } from "./url-safety";
import { startChromiumEgress, verifyChromiumEgress } from "./chromium-egress";
import { chromiumConnectionOptions, chromiumEnvironment } from "./chromium-options";
import {
  browserReceiptUrl,
  browserResponseReceipt,
  selectPublicProductLink,
  selectSafeInteractiveCta,
  type SafeInteractiveCtaCandidate,
} from "./browser-receipts";
import { isAccessLimitedBrowserStop } from "./evidence";
import { isParkedStop } from "./site-state";
import { isProductData } from "./product-try-rules";
import { coinPages, extractMentionedAddresses, hostOf, isProjectOwnPage, sameProjectHost, stopNamesToken, type CoinPageHint } from "./project-link";

const PLACEHOLDER_RE =
  /lorem ipsum|coming soon|replace_me|example\.com|todo:|sample dashboard|demo only/i;

// Retain labelled first-party declarations separately from arbitrary addresses
// found in page copy (mints, treasuries and pool accounts are not program IDs).
function stakingProgramIds(text: string, links: Array<{ label: string; href: string }>): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(/\bstaking program(?:\s+(?:address|id))?\s*[:=]\s*(\w+)\b/gi)) {
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(match[1])) ids.add(match[1]);
  }
  for (const { label, href } of links) {
    if (!/^(?:(?:view|explore)\s+)?(?:the\s+)?(?:staking\s+)?program(?:\s+(?:id|address))?(?:\s*[↗→])?$/i.test(label.trim())) continue;
    try {
      const url = new URL(href);
      if (url.protocol !== "https:" || !["solscan.io", "explorer.solana.com"].includes(url.host) ||
          url.searchParams.has("customUrl") || url.searchParams.getAll("cluster").some(c => !["mainnet-beta", "mainnet"].includes(c))) continue;
      const id = url.pathname.match(/^\/(?:account|address)\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/)?.[1];
      if (id) ids.add(id);
    } catch { /* Only public explorer links identify a program. */ }
  }
  return [...ids].slice(0, 4);
}

/**
 * Searches known OS Chrome, Edge, and Playwright Chromium cache paths without
 * requiring an extra Chromium binary download inside node_modules.
 */
export function findLocalChromiumExecutable(): {
  path: string;
  label: string;
} | null {
  const explicit =
    process.env.BUILDCHECK_CHROME_PATH?.trim() || process.env.CHROME_PATH?.trim();
  if (explicit && fs.existsSync(explicit)) {
    return { path: explicit, label: path.basename(explicit) };
  }

  // Inspect Playwright Chromium cache directory first (most reliable for headless)
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const pwRoots = [
    path.join(localAppData, "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ];
  for (const root of pwRoots) {
    try {
      if (!fs.existsSync(root)) continue;
      const dirs = fs
        .readdirSync(root)
        .filter((d) => d.startsWith("chromium-"))
        .sort()
        .reverse();
      for (const d of dirs) {
        const candidates = [
          path.join(root, d, "chrome-win64", "chrome.exe"),
          path.join(root, d, "chrome-linux", "chrome"),
          path.join(root, d, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        ];
        for (const c of candidates) {
          if (fs.existsSync(c)) {
            return { path: c, label: `Chromium (${d})` };
          }
        }
      }
    } catch {
      // Ignore permission errors scanning cache
    }
  }

  const staticCandidates = [
    { path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", label: "Google Chrome" },
    { path: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", label: "Microsoft Edge" },
    { path: "/usr/bin/google-chrome", label: "Google Chrome" },
    { path: "/usr/bin/chromium", label: "Chromium" },
    { path: "/usr/bin/chromium-browser", label: "Chromium" },
    {
      path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      label: "Google Chrome",
    },
  ];
  for (const cand of staticCandidates) {
    if (fs.existsSync(cand.path)) {
      return cand;
    }
  }

  return null;
}

/**
 * Intercepting requests adds a second check in front of the browser's own egress guard.
 * Against a remote browser every file would wait for a round trip, so there the egress
 * guard, which `verifyChromiumEgress` has confirmed, is the only check.
 */
async function openGuardedPage(context: BrowserContext, intercept: boolean): Promise<Page> {
  const page = await context.newPage();
  await Promise.all([
    page.setBypassServiceWorker(true),
    page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 }),
    page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    ),
    intercept ? page.setRequestInterception(true) : undefined,
  ]);
  return page;
}

/** Lets an intercepted request through only when it goes to a public address, and then returns that address. */
export async function passPublicRequest(req: HTTPRequest): Promise<URL | null> {
  const address = req.url();
  if (address.startsWith("data:") || address.startsWith("blob:") || address === "about:blank") {
    await req.continue().catch(() => {});
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(address);
  } catch {
    await req.abort("blockedbyclient").catch(() => {});
    return null;
  }
  if (!["https:", "http:"].includes(parsed.protocol) || isBlockedHostname(parsed.hostname) || req.resourceType() === "media") {
    await req.abort("blockedbyclient").catch(() => {});
    return null;
  }
  await req.continue().catch(() => {});
  return parsed;
}

async function captureStop(
  page: Page,
  targetUrl: string,
  stepLabel: string,
  timeout = 14000,
  intercept = true,
  /** Pages built by a script need a moment before this text appears. */
  awaitText?: string,
): Promise<ObservedStop> {
  const startMs = Date.now();
  await assertSafePublicHttpUrl(targetUrl);

  const networkHosts = new Set<string>();
  const consoleErrors: string[] = [];
  const apiPayloads: InspectedApiPayload[] = [];
  const networkReceipts = new Map<string, BrowserResponseReceipt>();
  let xhrCount = 0;
  /** Answers with real data, without page code that is loaded ahead or visitor statistics. */
  let dataCount = 0;
  const dataSources = new Set<string>();

  const targetHost = new URL(targetUrl).hostname.toLowerCase();

  const onConsole = (msg: import("puppeteer-core").ConsoleMessage) => {
    if (msg.type() === "error") {
      const txt = msg.text().trim();
      if (txt && consoleErrors.length < 8) {
        consoleErrors.push(txt.slice(0, 260));
      }
    }
  };

  const onPageError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg && consoleErrors.length < 8) {
      consoleErrors.push(`PageError: ${msg.slice(0, 240)}`);
    }
  };

  const onResponse = async (res: import("puppeteer-core").HTTPResponse) => {
    try {
      const req = res.request();
      const rType = req.resourceType();
      if (rType !== "xhr" && rType !== "fetch") return;
      const resUrl = res.url();
      if (res.status() >= 200 && res.status() < 300 && isProductData(resUrl, res.headers()["content-type"] ?? "", req.method())) {
        // Data that is only loaded again is no reaction to a press.
        dataSources.add(resUrl.split(/[?#]/)[0]);
        dataCount = dataSources.size;
      }
      const resHost = new URL(resUrl).hostname.toLowerCase();
      // Inspect project API JSON responses (same host, subdomains, or /api/ routes)
      const isProjectApi =
        resHost === targetHost ||
        resHost.endsWith(`.${targetHost}`) ||
        resUrl.includes("/api/");
      if (networkReceipts.size < 8) {
        const response = browserResponseReceipt({
          url: resUrl, method: req.method(), status: res.status(), contentType: res.headers()["content-type"] ?? "",
          anonymous: !Object.keys(req.headers()).some(name => /cookie|authorization|api[-_]?key|token|secret/i.test(name)),
        }, targetUrl);
        if (response && response.origin !== "other") {
          networkReceipts.set(response.method + " " + response.endpoint + " " + response.status, response);
        }
      }
      if (!isProjectApi || apiPayloads.length >= 8) return;
      const ct = (res.headers()["content-type"] || "").toLowerCase();
      if (!ct.includes("application/json") && !ct.includes("+json")) return;
      const bytes = Number(res.headers()["content-length"]);
      if (!Number.isFinite(bytes) || bytes <= 0 || bytes > 80_000 || res.headers()["content-encoding"]) return;
      const rawText = await res.text();
      if (!rawText || rawText.length > 80_000) return;
      JSON.parse(rawText);
      apiPayloads.push({
        url: resUrl,
        status: res.status(),
        jsonExcerpt: rawText.slice(0, 1400),
      });
    } catch {
      // Response body already disposed or preflight opaque
    }
  };

  const countRequest = (type: string, hostname: string) => {
    if (type !== "xhr" && type !== "fetch" && type !== "websocket") return;
    xhrCount += 1;
    networkHosts.add(hostname);
  };

  const onRequest = async (req: HTTPRequest) => {
    const reqUrl = req.url();
    if (!intercept) {
      if (/^https?:/i.test(reqUrl)) countRequest(req.resourceType(), new URL(reqUrl).hostname);
      return;
    }
    const allowed = await passPublicRequest(req);
    if (allowed) countRequest(req.resourceType(), allowed.hostname);
  };

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("console", onConsole);
  page.on("pageerror", onPageError);

  try {
    const navigation = await page.goto(targetUrl, {
      waitUntil: "domcontentloaded",
      timeout,
    });
    await new Promise((r) => setTimeout(r, 1350));
    if (awaitText) {
      await page.waitForFunction((text: string) => document.documentElement.outerHTML.toLowerCase().includes(text), { timeout: 3_500, polling: 300 }, awaitText.toLowerCase())
        .catch(() => undefined);
    }

    // Re-check final navigated URL after client/server redirects for SSRF defense
    const finalUrl = page.url();
    if (finalUrl.startsWith("http")) {
      await assertSafePublicHttpUrl(finalUrl);
    }

    // Ask for everything at once: one by one, each answer from a remote browser costs a round trip.
    const readDom = page.evaluate(() => {
      const title = document.title || "";
      const mainEl = document.querySelector('main, article, [role="main"], .markdown-body') as HTMLElement | null;
      const bodyText = ((mainEl || document.body)?.innerText || "")
        .replace(/\s+/g, " ")
        .trim();

      // Inside github.com/x.com, skip global navigation chrome; on project sites include header/footer repo/social links
      const isCodeOrSocialHost =
        location.hostname.includes("github.com") || location.hostname === "x.com" || location.hostname === "twitter.com";
      const primaryAnchors = mainEl
        ? Array.from(mainEl.querySelectorAll("a[href]"))
        : [];
      const fallbackAnchors = Array.from(document.querySelectorAll("a[href]")).filter(
        (a) => !isCodeOrSocialHost || !a.closest("header, nav, footer")
      );
      const allProjectLinks = isCodeOrSocialHost
        ? []
        : Array.from(document.querySelectorAll('a[href*="github.com/"], a[href*="x.com/"], a[href*="twitter.com/"]'));

      const sourceAnchors = Array.from(
        new Set([
          ...allProjectLinks,
          ...(primaryAnchors.length > 0 ? primaryAnchors : fallbackAnchors),
        ])
      );

      const anchors = sourceAnchors
        .map((a) => a.getAttribute("href") || "")
        .filter((h) => h.startsWith("http"));
      const anchorLabels = sourceAnchors
        .map((a) => (a.textContent || "").trim())
        .filter((label) => label.length >= 4 && !label.startsWith("@"));
      return {
        title,
        productCandidates: Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
          .slice(0, 160).filter(anchor => anchor.getClientRects().length && getComputedStyle(anchor).visibility === "visible")
          .slice(0, 80).map(anchor => anchor.href),
        programLinks: Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="explorer.solana.com/"],a[href*="solscan.io/"]'))
          .slice(0, 40).map(a => ({ label: a.textContent || "", href: a.href })),
        textExcerpt: bodyText.slice(0, 3200),
        anchors: anchors.slice(0, 60),
        anchorLabels: anchorLabels.slice(0, 60),
        links: Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]")).slice(0, 400).map(a => a.href).filter(href => href.startsWith("http")),
      };
    });

    const [domData, firstScreenshot, pageHtml] = await Promise.all([
      readDom,
      page.screenshot({ type: "jpeg", quality: 74 }),
      page.content().catch(() => ""),
    ]);
    let screenshotRaw = firstScreenshot;
    const navStatus = navigation?.url() === finalUrl ? navigation.status() : undefined;
    const interactiveProbes: BrowserInteractiveProbe[] = [];

    // Bounded interactive probe: on healthy primary project sites, click at most
    // ONE allowlisted read-only CTA (never wallet/auth/payment/download buttons)
    // to verify whether the app actually transitions or fires real API calls.
    const canProbeSite =
      /^(?:Site|Project Site|Linked Site) · /.test(stepLabel) &&
      (navStatus == null || navStatus < 400) &&
      !PLACEHOLDER_RE.test(domData.textExcerpt);

    if (canProbeSite && finalUrl.startsWith("http")) {
      try {
        const rawCandidates = await page.evaluate((): SafeInteractiveCtaCandidate[] => {
          const nodes = Array.from(
            document.querySelectorAll<HTMLElement>("button, [role='button'], a[href]")
          ).slice(0, 60);
          const list: SafeInteractiveCtaCandidate[] = [];
          nodes.forEach((el, idx) => {
            if (!el.getClientRects().length) return;
            const style = getComputedStyle(el);
            if (style.visibility === "hidden" || style.display === "none") return;
            if ((el as HTMLButtonElement).disabled) return;
            const label = (el.textContent || "").replace(/\s+/g, " ").trim();
            if (!label || label.length > 40) return;
            const isLink = el.tagName.toLowerCase() === "a";
            list.push({
              index: idx,
              label,
              kind: isLink ? "link" : "button",
              href: isLink ? (el as HTMLAnchorElement).href : null,
            });
          });
          return list;
        });

        const selected = selectSafeInteractiveCta(finalUrl, rawCandidates);
        if (selected) {
          const beforeUrl = page.url();
          const beforeOrigin = new URL(beforeUrl).origin;
          const beforeData = dataCount;
          const beforeTextLen = domData.textExcerpt.length;

          await Promise.race([
            page.evaluate((targetIdx: number) => {
              const nodes = Array.from(
                document.querySelectorAll<HTMLElement>("button, [role='button'], a[href]")
              ).slice(0, 60);
              const el = nodes[targetIdx];
              if (el) el.click();
            }, selected.index),
            new Promise((r) => setTimeout(r, 1500)),
          ]);
          await new Promise((r) => setTimeout(r, 1100));

          const afterUrl = page.url();
          let blocked = false;
          if (afterUrl.startsWith("http")) {
            try {
              await assertSafePublicHttpUrl(afterUrl);
              if (new URL(afterUrl).origin !== beforeOrigin) {
                blocked = true;
              }
            } catch {
              blocked = true;
            }
          }

          if (blocked) {
            interactiveProbes.push({
              label: selected.label,
              kind: selected.kind,
              beforeUrl: browserReceiptUrl(beforeUrl) || beforeUrl,
              afterUrl: browserReceiptUrl(beforeUrl) || beforeUrl,
              urlChanged: false,
              newXhrCount: 0,
              domDeltaChars: 0,
              outcome: "blocked",
            });
          } else {
            const afterTextLen = await page
              .evaluate(() => {
                const mainEl = document.querySelector('main, article, [role="main"]') as HTMLElement | null;
                return ((mainEl || document.body)?.innerText || "").replace(/\s+/g, " ").trim().length;
              })
              .catch(() => beforeTextLen);
            const urlChanged = afterUrl !== beforeUrl;
            const newXhrCount = Math.max(0, dataCount - beforeData);
            const domDeltaChars = afterTextLen - beforeTextLen;
            const outcome: BrowserInteractiveProbe["outcome"] = urlChanged
              ? "navigated"
              : newXhrCount > 0 || Math.abs(domDeltaChars) >= 80
                ? "ui-updated"
                : "no-effect";

            interactiveProbes.push({
              label: selected.label,
              kind: selected.kind,
              beforeUrl: browserReceiptUrl(beforeUrl) || beforeUrl,
              afterUrl: browserReceiptUrl(afterUrl) || afterUrl,
              urlChanged,
              newXhrCount,
              domDeltaChars,
              outcome,
            });

            if (outcome === "navigated" || outcome === "ui-updated") {
              screenshotRaw = await page
                .screenshot({ type: "jpeg", quality: 74 })
                .catch(() => screenshotRaw);
            }
          }
        }
      } catch {
        // Non-fatal: interactive probe is strictly best-effort
      }
    }

    const screenshotBase64 = Buffer.from(screenshotRaw).toString("base64");
    const entities = extractEntitiesFromText(
      `${domData.textExcerpt}\n${domData.anchorLabels.join(" ")}\n${domData.anchors.join(" ")}`
    );

    return {
      stop: {
        url: finalUrl || targetUrl,
        title: domData.title,
        stepLabel,
        screenshotBase64,
        textExcerpt: domData.textExcerpt,
        stakingProgramIds: stakingProgramIds(domData.textExcerpt, domData.programLinks),
        privacyExampleSignatures: privacyExampleSignatures(domData.programLinks),
        outboundGithub: entities.githubRepos,
        outboundX: entities.xUrls,
        outboundSolanaAddresses: entities.solanaAddresses,
        outboundEvmAddresses: entities.evmAddresses,
        mentionedAddresses: extractMentionedAddresses(pageHtml || domData.textExcerpt),
        networkHosts: Array.from(networkHosts).slice(0, 8),
        xhrCount,
        loadTimeMs: Date.now() - startMs,
        hasPlaceholderCopy: PLACEHOLDER_RE.test(domData.textExcerpt),
        consoleErrors,
        apiPayloads,
        statusCode: navStatus,
        networkReceipts: [...networkReceipts.values()],
        ...(interactiveProbes.length > 0 ? { interactiveProbes } : {}),
      },
      websiteUrls: entities.websiteUrls,
      productCandidates: domData.productCandidates,
      links: domData.links,
    };
  } finally {
    page.off("request", onRequest);
    page.off("response", onResponse);
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
  }
}

const THIRD_PARTY_CAMPAIGN_REPOS = new Set([
  "veniceai/builtinvenice",
  "vercel/next.js",
  "solana-labs/solana",
]);

/** Listings and hosting companies. Opening them says nothing about the project that links to them. */
const THIRD_PARTY_SITES =
  /(?:^|\.)(?:vercel|netlify|cloudflare|godaddy|solana|magiceden|opensea|apple|google)\.(?:com|io|org)$/;

const STATIC_ASSET_EXT_RE =
  /\.(css|js|mjs|cjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|map)(\?|#|$)/i;

function extractMetaDescription(html: string): string {
  const metaMatches = html.matchAll(/<meta\b([^>]+)>/gi);
  for (const m of metaMatches) {
    const attrs = m[1];
    const keyMatch = attrs.match(/(?:name|property)\s*=\s*["']([^"']+)["']/i);
    const key = keyMatch?.[1]?.trim().toLowerCase();
    if (key !== "description" && key !== "og:description") continue;
    const contentMatch = attrs.match(/content\s*=\s*["']([^"']*)["']/i);
    if (contentMatch?.[1]) {
      return decodeHtmlEntities(contentMatch[1]).replace(/\s+/g, " ").trim();
    }
  }
  return "";
}

/**
 * Extracts title, human-readable text, and prioritized outbound links from raw SSR HTML
 * so HTTP fallback yields accurate repository, X, and copy telemetry without Chromium.
 */
export function extractHtmlStopSignals(
  html: string,
  baseUrl: string
): {
  title: string;
  textExcerpt: string;
  hasPlaceholderCopy: boolean;
  outboundGithub: string[];
  outboundX: string[];
  outboundSolanaAddresses: string[];
  stakingProgramIds: string[];
  privacyExampleSignatures: string[];
  websiteUrls: string[];
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim()
    : "";

  const metaDescription = extractMetaDescription(html);

  const priorityLinks = new Set<string>();
  const generalLinks = new Set<string>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    const rawHref = match[1].trim();
    if (
      !rawHref ||
      rawHref.startsWith("mailto:") ||
      rawHref.startsWith("tel:") ||
      rawHref.startsWith("javascript:")
    ) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      const hrefStr = resolved.toString();
      const host = resolved.hostname.toLowerCase();
      if (
        host === "github.com" ||
        host === "www.github.com" ||
        host === "x.com" ||
        host === "www.x.com" ||
        host === "twitter.com" ||
        host === "www.twitter.com"
      ) {
        priorityLinks.add(hrefStr);
      } else if (!STATIC_ASSET_EXT_RE.test(resolved.pathname)) {
        generalLinks.add(hrefStr);
      }
    } catch {
      // Ignore malformed relative href
    }
  }

  const bodyText = extractVisibleTextFromHtml(html);
  const combinedCopy =
    metaDescription && !bodyText.toLowerCase().includes(metaDescription.toLowerCase().slice(0, 48))
      ? `${metaDescription} ${bodyText}`.trim()
      : bodyText;
  const textExcerpt = combinedCopy.slice(0, 3200);

  const orderedLinks = [
    ...Array.from(priorityLinks).slice(0, 24),
    ...Array.from(generalLinks).slice(0, 36),
  ];
  const entities = extractEntitiesFromText(`${orderedLinks.join(" ")}\n${textExcerpt}`);
  const visibleHtml = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const programLinks = Array.from(visibleHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi), match => ({
    label: extractVisibleTextFromHtml(match[2]).trim(),
    href: decodeHtmlEntities(match[1].match(/\shref\s*=\s*["']([^"']+)["']/i)?.[1] || ""),
  }));

  return {
    title,
    textExcerpt,
    hasPlaceholderCopy: PLACEHOLDER_RE.test(textExcerpt),
    stakingProgramIds: stakingProgramIds(textExcerpt, programLinks),
    privacyExampleSignatures: privacyExampleSignatures(programLinks),
    outboundGithub: entities.githubRepos,
    outboundX: entities.xUrls,
    outboundSolanaAddresses: entities.solanaAddresses,
    websiteUrls: entities.websiteUrls,
  };
}

async function captureHttpStop(
  targetUrl: string,
  stepLabel: string,
  httpTransport?: typeof fetch,
  timeoutMs = 6800
): Promise<ObservedStop> {
  const startMs = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { response: res, url: currentUrl } = await fetchPublicHttpUrl(targetUrl, {
      headers: {
        "User-Agent": "SolShield-BuildCheck/1.0",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
      },
      signal: controller.signal,
      cache: "no-store",
    }, httpTransport);
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new NavigationStatusError(res.status);
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml") &&
      !contentType.includes("text/plain")
    ) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Unsupported HTTP content-type: ${contentType}`);
    }

    const html = (await readPublicBody(res, 600_000, true)).toString("utf8");
    const extracted = extractHtmlStopSignals(html, currentUrl);
    const host = new URL(currentUrl).hostname.toLowerCase();

    return {
      stop: {
        url: currentUrl,
        title: extracted.title,
        stepLabel,
        screenshotBase64: "",
        textExcerpt: extracted.textExcerpt,
        stakingProgramIds: extracted.stakingProgramIds,
        privacyExampleSignatures: extracted.privacyExampleSignatures,
        outboundGithub: extracted.outboundGithub,
        outboundX: extracted.outboundX,
        outboundSolanaAddresses: extracted.outboundSolanaAddresses,
        mentionedAddresses: extractMentionedAddresses(html),
        networkHosts: host ? [host] : [],
        xhrCount: 0,
        loadTimeMs: Date.now() - startMs,
        hasPlaceholderCopy: extracted.hasPlaceholderCopy,
        consoleErrors: [],
        apiPayloads: [],
        statusCode: res.status,
      },
      websiteUrls: extracted.websiteUrls,
      links: [...html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"'#]+)["']/gi)].slice(0, 400).flatMap((match) => {
        try {
          return [new URL(decodeHtmlEntities(match[1]), currentUrl).href];
        } catch {
          return [];
        }
      }),
    };
  } finally {
    clearTimeout(timer);
  }
}

interface ObservedStop {
  stop: BrowserStopCapture;
  websiteUrls: string[];
  /** Every link on the page, also the ones inside closed menus. */
  links?: string[];
  productCandidates?: string[];
}

class NavigationStatusError extends Error {
  constructor(readonly status: number) { super("HTTP " + status); }
}

const accessLimited = (status: number | undefined) => status === 401 || status === 403 || status === 429;

export async function executeStopPlan(
  options: BrowserObserveOptions,
  notes: string[],
  transport: BrowserNavigationReceipt["transport"],
  fetchStop: (url: string, stepLabel: string, timeout?: number, awaitText?: string) => Promise<ObservedStop>,
): Promise<Omit<BrowserRunSummary, "mode" | "executableLabel">> {
  let maxStops = options.maxStops ?? 2;
  const stops: BrowserStopCapture[] = [];
  const navigationLog: BrowserNavigationReceipt[] = [];
  const githubSet = new Set<string>();
  const xSet = new Set<string>();
  const solSet = new Set<string>();
  const evmSet = new Set<string>();
  const webSet = new Set<string>();
  const linkSet = new Set<string>();
  const observe = async (url: string, label: string, source: BrowserNavigationReceipt["source"], timeout?: number, awaitText?: string) => {
    const start = Date.now();
    const target = browserReceiptUrl(url);
    if (target) options.onNavigation?.({ target, source, transport });
    try {
      const result = await fetchStop(url, label, timeout, awaitText);
      const { stop } = result;
      result.links?.forEach((link) => linkSet.add(link));
      const status = stop.statusCode;
      if (target) navigationLog.push({
        target, destination: browserReceiptUrl(stop.url), source, transport, status,
        outcome: accessLimited(status) || isAccessLimitedBrowserStop(stop) ? "access-limited"
          : status != null && status >= 400 ? "failed" : "opened",
        durationMs: Date.now() - start, responses: stop.networkReceipts ?? [],
      });
      return result;
    } catch (err) {
      const status = err instanceof NavigationStatusError ? err.status : undefined;
      if (target) navigationLog.push({ target, source, transport, status,
        outcome: accessLimited(status) ? "access-limited" : "failed", durationMs: Date.now() - start, responses: [] });
      throw err;
    }
  };

  const recordStop = (stop: BrowserStopCapture) => {
    stops.push(stop);
    if (stop.screenshotBase64) {
      options.onFrame?.(stop);
    } else {
      options.onNote?.(
        `HTTP inspected ${stop.url} (${stop.textExcerpt.length} chars, ${stop.outboundGithub.length} repo link(s))`
      );
    }
  };

  let product: string | undefined;
  const unreadable = (stop: BrowserStopCapture) =>
    (stop.statusCode ?? 200) >= 400 || isAccessLimitedBrowserStop(stop) || isParkedStop(stop);
  const visit = async (target: { url: string; label: string }) => {
    try {
      const { stop, websiteUrls, productCandidates } = await observe(target.url, target.label, "input");
      recordStop(stop);
      if (!product && productCandidates?.length && !isAccessLimitedBrowserStop(stop) &&
        (stop.statusCode ?? 200) < 400 && /^(?:Site|Project Site|Linked Site) · /.test(target.label) &&
        new URL(target.url).origin === new URL(stop.url).origin) {
        product = selectPublicProductLink(stop.url, productCandidates);
      }
      stop.outboundGithub.forEach((g) => githubSet.add(g));
      stop.outboundX.forEach((x) => xSet.add(x));
      stop.outboundSolanaAddresses.forEach((s) => solSet.add(s));
      stop.outboundEvmAddresses?.forEach((e) => evmSet.add(e));
      // A block or parking page links to whoever serves it, not to the project.
      if (!unreadable(stop)) websiteUrls.forEach((w) => webSet.add(w));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Stop fetch failed";
      notes.push(`Skipped ${target.url}: ${msg}`);
      options.onNote?.(msg);
    }
  };
  for (const target of options.initialUrls.slice(0, maxStops)) await visit(target);

  // The first page said nothing about the project. Another page it lists may, and it does not use up a stop.
  for (const target of (options.otherSites ?? []).slice(0, 2)) {
    if (stops.some((stop) => !unreadable(stop))) break;
    maxStops += 1;
    await visit(target);
  }

  // Opportunistically follow newly discovered GitHub repo or linked project site if under cap
  if (stops.length < maxStops && githubSet.size > 0) {
    const candidates = Array.from(githubSet).filter(
      (repo) => !stops.some((s) => s.url.toLowerCase().includes(repo.toLowerCase()))
    );
    const nextGh =
      candidates.find((r) => !THIRD_PARTY_CAMPAIGN_REPOS.has(r.toLowerCase())) ||
      candidates[0];
    if (nextGh) {
      const ghUrl = `https://github.com/${nextGh}`;
      try {
        const { stop, websiteUrls } = await observe(ghUrl, `GitHub · ${nextGh}`, "repository");
        recordStop(stop);
        websiteUrls.forEach((w) => webSet.add(w));
      } catch (err) {
        notes.push(
          `Could not open linked GitHub repo ${nextGh}: ${
            err instanceof Error ? err.message : "timeout"
          }`
        );
      }
    }
  }

  if (stops.length < maxStops && webSet.size > 0) {
    const nextSite = Array.from(webSet).find((u) => {
      try {
        const h = new URL(u).hostname.toLowerCase();
        return !THIRD_PARTY_SITES.test(h) && isProjectOwnPage(u) && !stops.some((s) => s.url.toLowerCase().includes(h));
      } catch {
        return false;
      }
    });
    if (nextSite) {
      try {
        const hostLabel = new URL(nextSite).hostname;
        const { stop } = await observe(nextSite, `Linked Site · ${hostLabel}`, "linked-site");
        recordStop(stop);
      } catch (err) {
        notes.push(
          `Could not open linked site ${nextSite}: ${
            err instanceof Error ? err.message : "timeout"
          }`
        );
      }
    }
  }

  const coin = options.coin;
  const namesCoin = () => stops.some((s) => sameProjectHost(hostOf(s.url), hostOf(coin!.site)) && stopNamesToken(s, coin!.address));
  if (coin && stops.length > 0 && !namesCoin()) {
    for (const url of coinPages(Array.from(linkSet), coin, stops.map((s) => s.url))) {
      try {
        recordStop((await observe(url, `Coin page · ${new URL(url).hostname}`, "coin-page", 6500, coin.address)).stop);
      } catch {
        notes.push("The project's page about its coin could not be opened within the browser pass.");
      }
      if (namesCoin()) break;
    }
  }

  if (transport === "chromium" && options.followPublicProductLink && product && !stops.some(stop => stop.url === product)) {
    try {
      const { stop } = await observe(product, "Linked product page", "linked-product", 6500);
      recordStop(stop);
    } catch {
      notes.push("The linked product page could not be opened within the browser pass.");
    }
  }

  for (const s of stops) {
    if (s.url.startsWith("http") && !isExcludedWebsiteHost(s.url)) webSet.add(s.url);
  }

  return {
    stops,
    discoveredGithubRepos: Array.from(githubSet).slice(0, 5),
    discoveredXUrls: Array.from(xSet).slice(0, 5),
    discoveredSolanaAddresses: Array.from(solSet).slice(0, 5),
    discoveredEvmAddresses: Array.from(evmSet).slice(0, 5),
    discoveredWebsiteUrls: Array.from(webSet).slice(0, 5),
    totalXhrObserved: stops.reduce((sum, s) => sum + s.xhrCount, 0),
    pageErrorsCount: stops.reduce(
      (sum, s) => sum + (s.consoleErrors?.length ?? 0),
      0
    ),
    inspectedApiPayloads: stops
      .flatMap((s) => s.apiPayloads || [])
      .slice(0, 12),
    notes,
    navigationLog,
  };
}

export interface BrowserObserveOptions {
  initialUrls: Array<{ url: string; label: string }>;
  /** Other pages the project lists, for when the first one is blocked, broken or parked. */
  otherSites?: Array<{ url: string; label: string }>;
  maxStops?: number;
  onFrame?: (stop: BrowserStopCapture) => void;
  onNote?: (note: string) => void;
  onNavigation?: (receipt: Pick<BrowserNavigationReceipt, "target" | "source" | "transport">) => void;
  followPublicProductLink?: boolean;
  /** Set for a coin, so that the project's own page about it can be opened when the first pages do not show its address. */
  coin?: CoinPageHint;
}

/**
 * SSRF-guarded HTTP HTML & outbound entity fallback used when headless Chromium
 * or a remote CDP endpoint is unavailable (e.g. serverless deployments).
 */
export async function runHttpFallbackObservation(
  options: BrowserObserveOptions,
  httpTransport?: typeof fetch
): Promise<BrowserRunSummary> {
  const notes = [
    "Chromium unavailable for this scan. Inspecting public HTML using the HTTP collector.",
  ];
  const summary = await executeStopPlan(options, notes, "http", (url, label) =>
    captureHttpStop(url, label, httpTransport)
  );
  return {
    mode: "http-fallback",
    executableLabel: "HTTP Fallback",
    ...summary,
  };
}

/** Whether this server has a browser to inspect sites with. It does not prove that the browser answers. */
export function isBrowserConfigured(): boolean {
  return Boolean(process.env.BUILDCHECK_BROWSER_WS_ENDPOINT?.trim()) || findLocalChromiumExecutable() !== null;
}

/**
 * Opens one page in this server's browser, behind the guard that keeps it on public addresses,
 * and closes everything afterwards. Throws when the browser does not answer.
 */
export async function withGuardedPage<T>(
  deadline: AbortSignal,
  work: (page: Page, remote: boolean, label: string) => Promise<T>,
): Promise<T> {
  const remoteWs = process.env.BUILDCHECK_BROWSER_WS_ENDPOINT?.trim();
  const localExec = !remoteWs ? findLocalChromiumExecutable() : null;
  let browser: Browser | null = null;
  let egress: Awaited<ReturnType<typeof startChromiumEgress>> | undefined;
  let context: BrowserContext | undefined;
  let egressCheck: Promise<void> | undefined;
  const closeContext = () => { void context?.close().catch(() => undefined); };

  try {
    if (remoteWs) {
      browser = await puppeteer.connect(chromiumConnectionOptions(remoteWs));
      egressCheck = verifyChromiumEgress(browser);
      egressCheck.catch(() => undefined);
    } else if (localExec) {
      egress = await startChromiumEgress();
      browser = await puppeteer.launch({
        executablePath: localExec.path,
        headless: true,
        env: chromiumEnvironment(),
        signal: deadline,
        timeout: 10_000,
        protocolTimeout: 12_000,
        args: [
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--hide-scrollbars",
          ...egress.args,
        ],
      });
    }

    if (!browser) {
      throw new Error("Browser initialization returned null");
    }

    deadline.throwIfAborted();
    context = await browser.createBrowserContext({ downloadBehavior: { policy: "deny" } });
    deadline.addEventListener("abort", closeContext, { once: true });
    deadline.throwIfAborted();
    const page = await openGuardedPage(context, !remoteWs);
    try {
      // Nothing may load before the remote browser's egress guard is confirmed.
      await egressCheck;
      return await work(page, Boolean(remoteWs), remoteWs ? "Remote CDP Browser" : localExec?.label || "Chromium");
    } finally {
      // Closing the context closes the page as well.
      if (!remoteWs) await page.close().catch(() => {});
    }
  } catch (error) {
    // The endpoint carries its access token, so keep the address out of the log.
    const reason = (error instanceof Error ? error.message : "unknown error").replace(/wss?:\/\/\S+/gi, "[browser endpoint]");
    throw new Error(reason);
  } finally {
    deadline.removeEventListener("abort", closeContext);
    const closing = context?.close().catch(() => undefined);
    // The remote server also clears whatever is left, so do not wait for its answer.
    if (!remoteWs) await closing;
    if (browser) {
      if (remoteWs) await browser.disconnect().catch(() => {});
      else await browser.close().catch(() => {});
    }
    egress?.close();
  }
}

/**
 * Runs a headless Chromium session (local Chromium or remote CDP) or SSRF-guarded
 * HTTP HTML fallback to inspect target pages, extract outbound repo/social claims,
 * observe XHR payloads, and emit live JPEG frames when Chromium is present.
 */
export async function runLiveBrowserObservation(
  options: BrowserObserveOptions
): Promise<BrowserRunSummary> {
  if (!isBrowserConfigured()) return runHttpFallbackObservation(options);

  const notes: string[] = [];
  const deadline = AbortSignal.timeout(35_000);
  try {
    return await withGuardedPage(deadline, async (page, remote, executableLabel) => ({
      mode: remote ? "remote-cdp" as const : "local-chromium" as const,
      executableLabel,
      ...await executeStopPlan(options, notes, "chromium", (url, label, timeout, awaitText) => {
        deadline.throwIfAborted();
        return captureStop(page, url, label, timeout, !remote, awaitText);
      }),
    }));
  } catch (error) {
    console.warn(`[buildcheck] Browser unavailable, using HTML only: ${error instanceof Error ? error.message : "unknown error"}`);
    options.onNote?.("Chromium could not start a sandboxed scan. Switching to public HTTP inspection.");
  }
  return runHttpFallbackObservation({ ...options, maxStops: 1 });
}
