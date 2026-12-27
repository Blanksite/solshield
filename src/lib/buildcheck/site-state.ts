import type { BuildCheckReport, BrowserRunSummary, ProductTry, BrowserStopCapture, DomainIntelReport } from "./types";
import { isAccessLimitedBrowserStop } from "./evidence";

/**
 * What a visitor finds at the project's own address.
 * "parked" means the domain now shows a for-sale or parking page: the project moved out.
 */
export type ProjectSiteState = "none" | "live" | "parked" | "error" | "blocked" | "login" | "unbuilt";

export interface ProjectSiteReading {
  state: ProjectSiteState;
  host: string | null;
  status?: number;
  /** The page was opened in a real browser, not only read as HTML. */
  ran: boolean;
  /** We tried the address. A homepage that is only mentioned somewhere was not tested. */
  tried: boolean;
}

const hostOf = (value: string | null | undefined): string | null => {
  try {
    return value ? new URL(/^https?:\/\//i.test(value) ? value : "https://" + value).hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

/** Marketplaces that only ever show a domain somebody can buy. */
const PARKING_HOSTS = /(?:^|\.)(?:sedo|sedoparking|afternic|hugedomains|bodis|parkingcrew|undeveloped|dan|buydomains|domainmarket)\.com$/;
const PARKING_COPY =
  /\b(?:(?:this|the) domain(?: name)? (?:is|may be) (?:available )?for sale|(?:this )?domain (?:has )?expired|buy this domain|is parked (?:free|by)|parked (?:free|domain)|get this domain|make an offer on this domain|domain is available for purchase)\b/i;

/** Parking pages call their own backend, whatever the page itself says. */
const PARKING_BACKENDS = /(?:^|\.)(?:parking\.godaddy\.com|sedoparking\.com|parkingcrew\.net|bodis\.com|parklogic\.com)$/i;

export function isParkedStop(stop: Pick<BrowserStopCapture, "url" | "title" | "textExcerpt"> & { networkHosts?: string[] }): boolean {
  if (stop.networkHosts?.some(host => PARKING_BACKENDS.test(host))) return true;
  let url: URL;
  try {
    url = new URL(stop.url);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (PARKING_HOSTS.test(host)) return true;
  if (/(?:^|\.)godaddy\.com$/.test(host) && /^\/(?:domainsearch|forsale|domainfind)/i.test(url.pathname)) return true;
  const copy = (stop.title + " " + stop.textExcerpt).replace(/\s+/g, " ").trim();
  // Registrars send visitors of an expired domain to an otherwise empty /lander page.
  if (/^\/lander\/?$/i.test(url.pathname) && copy.length < 160) return true;
  // A shop that sells domains says these words too, so only a page with little else counts.
  return copy.length < 900 && PARKING_COPY.test(copy);
}

export const LOGIN_PATH = /\/(?:sign[-_]?in|log[-_]?in|auth(?:enticate)?|account\/login)\/?$/i;

export function readProjectSite(browser: BrowserRunSummary | undefined, domain: Pick<DomainIntelReport, "hostname"> | null | undefined): ProjectSiteReading {
  const host = hostOf(domain?.hostname);
  const stops = browser?.stops ?? [];
  const ran = Boolean(browser) && browser!.mode !== "http-fallback";
  if (!host) return { state: "none", host: null, ran, tried: false };
  const own = stops.filter(stop => hostOf(stop.url) === host);
  if (!own.length) return { state: "none", host, ran, tried: Boolean(browser?.navigationLog?.some(entry => hostOf(entry.target) === host)) };

  if (own.some(isParkedStop)) return { state: "parked", host, ran, tried: true };
  const usable = own.find(stop => (stop.statusCode ?? 200) < 400 && !isAccessLimitedBrowserStop(stop));
  if (!usable) {
    const status = own.map(stop => stop.statusCode).find(code => code != null && code >= 400);
    const limited = own.some(isAccessLimitedBrowserStop) || status === 401 || status === 403 || status === 429;
    return { state: limited ? "blocked" : "error", host, status, ran, tried: true };
  }
  if (own.every(stop => stop.hasPlaceholderCopy)) return { state: "unbuilt", host, ran, tried: true };
  let path = "";
  try {
    path = new URL(usable.url).pathname;
  } catch { /* keep the page as readable */ }
  if (LOGIN_PATH.test(path)) return { state: "login", host, ran, tried: true };
  return { state: "live", host, ran, tried: true };
}

/** The page's own server answered with data, so there is a running backend behind the design. */
export function projectAppAnswers(browser: BrowserRunSummary | undefined, host: string | null): boolean {
  if (!browser || !host || browser.mode === "http-fallback") return false;
  const fromApi = (endpoint: string) => /\/api\/|\/graphql\b|\/rpc\b|^https:\/\/api\./i.test(endpoint);
  const receipts = [
    ...(browser.navigationLog ?? []).filter(entry => hostOf(entry.destination ?? entry.target) === host).flatMap(entry => entry.responses ?? []),
    ...browser.stops.filter(stop => hostOf(stop.url) === host).flatMap(stop => stop.networkReceipts ?? []),
  ];
  return receipts.some(row => row.json && row.status >= 200 && row.status < 300 && row.origin !== "other" && fromApi(row.endpoint));
}

/** A button the browser pressed that made the page fetch something new. */
export function answeredClick(browser: BrowserRunSummary | undefined, host: string | null): string | null {
  if (!browser || !host) return null;
  for (const stop of browser.stops) {
    if (hostOf(stop.url) !== host) continue;
    const probe = stop.interactiveProbes?.find(row => row.newXhrCount > 0 && (row.outcome === "navigated" || row.outcome === "ui-updated"));
    if (probe) return probe.label;
  }
  return null;
}

/** Raise this when the judging changes, so an older visit is repeated instead of shown again. */
export const PRODUCT_TRY_VERSION = 6;

/** A visit that proved something is shown for six hours. One that did not may be repeated after ten minutes. */
export function isTryFresh(result: Pick<ProductTry, "version" | "verdict" | "checkedAt"> | undefined, now = Date.now()): boolean {
  if (result?.version !== PRODUCT_TRY_VERSION) return false;
  const age = now - Date.parse(result.checkedAt);
  return age < (["works", "runs"].includes(result.verdict) ? 6 * 60 : 10) * 60_000;
}

/** The page our browser may try live, or null when this report leaves nothing to try. */
export function productTryUrl(report: BuildCheckReport): string | null {
  if (report.shareable === false) return null;
  const site = readProjectSite(report.browser, report.domain);
  return site.host && ["live", "login", "unbuilt"].includes(site.state) ? "https://" + (report.domain?.hostname ?? site.host) + "/" : null;
}
