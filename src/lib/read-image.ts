import { evaluateDomainSafety } from "./domain-guard";
import { inspectPhishingScreenshotWithVenice, type PhishingVisionReport } from "./phishing-vision";
import { isReportedScam } from "./scam-lists";
import type { SiteLanguage } from "./site-language";
import { borrowedName, officialName } from "./site-look";
import { cleanImage, type ImageFacts } from "./terminal-image";
import { looksLikeSecret } from "./wallet-terminal";

export async function judgeImage(report: PhishingVisionReport, reported = isReportedScam): Promise<ImageFacts> {
  const text = report.ocrHighlights.join(" ");
  const hosts = [...new Set(report.extractedDomains.map(item => item.hostname).filter(host => host.includes(".")))].slice(0, 5);
  const links = await Promise.all(hosts.map(async host => {
    const { status, closestVerifiedBrand } = evaluateDomainSafety(host), official = officialName(host);
    if (status === "VERIFIED" || official) return { host, found: "known", brand: official ?? closestVerifiedBrand };
    if (await reported(new URL("https://" + host)).catch(() => null)) return { host, found: "reported", brand: null };
    const copied = status === "TYPOSQUAT_CRITICAL" ? closestVerifiedBrand : borrowedName(host);
    return { host, found: copied || status === "TYPOSQUAT_CRITICAL" ? "copy" : "unknown", brand: copied };
  }));
  const { classification: level } = report;
  return cleanImage({
    risk: !report.imageMeta.inspected ? "unread" : level === "PHISHING_CRITICAL" ? "high" : level === "SUSPICIOUS" ? "some" : "low",
    trick: report.scamCategory, brand: report.impersonatedBrand, secret: looksLikeSecret(text), links, seen: text,
  });
}

/** Reads a screenshot. Returns the result and a short explanation in the reader's language. */
export async function readImage(image: string, lang: SiteLanguage): Promise<{ facts: ImageFacts; summary: string | null }> {
  const report = await inspectPhishingScreenshotWithVenice({ imageDataUrl: image, lang });
  const facts = await judgeImage(report);
  return { facts, summary: facts.secret || facts.risk === "unread" ? null : report.executiveSummary };
}
