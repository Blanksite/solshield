import type { BuildCheckReport, ClaimInvestigationKind, InvestigationSubject } from "./types";

const scanner = /\b(?:token|contract|mint|solana|ca)[ -]+(?:security[ -]+|risk[ -]+)?scanner\b|\b(?:scan|check|audit)\s+(?:(?:any|a|your|this|solana)\s+){0,2}(?:token|contract|mint)\s+(?:address|for risk|for safety)\b/i;
const fees = /\b(?:creator|creators['’]?|trading|trade|transaction|protocol|launchpad)\s+fees?\b|\bfee\s+(?:revenue|income|proceeds)\b/i;
const buyback = /\bbuy[\s-]?backs?\b|\bbuy(?:s|ing)?\s+back\b|\brepurchas(?:e|es|ing)\b/i;
const burn = /\bburn(?:s|ed|ing)?\b/i;
const futureOrNegative = /\b(?:coming soon|roadmap|planned|upcoming|plan(?:s|ning)? to|will (?:soon |later )?(?:launch|build|use|buy|burn|allocate)|do not|does not|don['’]t|doesn['’]t|no plans?|no (?:token )?scanner|no (?:buybacks?|burns?))\b/i;
const thirdPartyHosts = /(^|\.)(?:x\.com|twitter\.com|t\.me|github\.com|githubusercontent\.com|solscan\.io|solana\.com|dexscreener\.com|geckoterminal\.com|pump\.fun|dextools\.io)$/i;
const notOperating = /\b(?:not yet|not live|not available|coming next|will be|intend to|aim to|want to|under development|in development)\b/i;
const externalScanner = /\b(?:third[ -]party|external|partner['’]s|another (?:project['’]s )?|recommended)\s*(?:token|contract|mint|solana|ca)?[ -]*(?:security |risk )?scanner\b/i;

function publicUrl(raw?: string | null): URL | undefined {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return;
    url.search = "";
    url.hash = "";
    return url;
  } catch { return; }
}

function hostname(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

function publicProfile(raw?: string | null): string | undefined {
  const url = publicUrl(raw);
  if (url && /^(?:x|twitter)\.com$/.test(hostname(url))) {
    return url.pathname.match(/^\/([a-z0-9_]{1,15})\/?$/i)?.[1].toLowerCase();
  }
}

function isMatchingPost(report: BuildCheckReport): boolean {
  const post = report.xPost;
  if (!post?.textContent) return false;
  const handle = post.handle?.replace(/^@/, "").toLowerCase();
  const profiles = [report.chain?.deep?.metadata?.twitterUrl, ...(report.chain?.dexPair?.socials ?? []).map(s => s.url)];
  return Boolean(handle && profiles.some(profile => publicProfile(profile) === handle));
}

function subjectText(subject: InvestigationSubject): string {
  if (subject.kind === "scanner") return "The project offers a token or contract scanner.";
  const share = subject.feeSharePercent;
  return share === undefined
    ? "The project uses fees to buy back and burn its token."
    : "The project uses " + share + "% of fees to buy back and burn its token.";
}

/** Use a short, attributed project statement. Descriptions written by our audit engine are not project promises. */
export function investigableBuildClaims(report: BuildCheckReport): Array<InvestigationSubject & { text: string }> {
  const found = new Map<ClaimInvestigationKind, InvestigationSubject & { text: string }>();
  const consider = (value: string | undefined | null, source: InvestigationSubject["source"], url?: string) => {
    for (const part of (value ?? "").slice(0, 12_000).split(/(?<=[.!?])\s+|[\r\n]+/)) {
      const text = part.replace(/\s+/g, " ").trim();
      if (!text || text.length > 720 || text.endsWith("?") || notOperating.test(text) || futureOrNegative.test(text)) continue;
      if (!found.has("scanner") && scanner.test(text) && !externalScanner.test(text)) {
        found.set("scanner", { kind: "scanner", source, url, text });
      }
      if (fees.test(text) && buyback.test(text) && burn.test(text)) {
        // Keep a percentage only when it is explicitly a share of fees, not supply, a tax, or a burn target.
        const match = text.match(/\b(\d{1,3}(?:\.\d{1,2})?)\s*%\s+(?:of\s+)?(?:all\s+|our\s+|the\s+)?(?:creator|trading|trade|transaction|protocol|launchpad)\s+fees?\b/i);
        const percent = match && Number(match[1]) <= 100 ? Number(match[1]) : undefined;
        if (!found.has("fee-flow")) found.set("fee-flow", { kind: "fee-flow", source, url, text, feeSharePercent: percent });
      }
    }
  };
  if (isMatchingPost(report)) consider(report.xPost?.textContent, "project-post", publicUrl(report.xPost?.url)?.href);
  const websiteUrls = [
    ...(report.target.kind === "website" ? [report.target.normalizedUrl] : []),
    ...(report.chain?.deep?.metadata?.websites ?? []), ...(report.chain?.dexPair?.websites ?? []),
  ].map(publicUrl).filter((url): url is URL => Boolean(url));
  const hosts = new Set(websiteUrls.map(hostname).filter(host => !thirdPartyHosts.test(host)));
  for (const stop of report.browser?.stops ?? []) {
    const page = publicUrl(stop.url);
    if (!page || !hosts.has(hostname(page)) || stop.hasPlaceholderCopy || (stop.statusCode ?? 200) >= 400) continue;
    consider(stop.title, "project-site", page.href);
    consider(stop.textExcerpt, "project-site", page.href);
  }
  consider(report.chain?.deep?.metadata?.description, "token-metadata");
  if (report.investigationSubjects) {
    return report.investigationSubjects.map(subject => {
      const observed = found.get(subject.kind);
      const sameSource = observed && observed.source === subject.source && observed.url === subject.url &&
        observed.feeSharePercent === subject.feeSharePercent;
      return { ...subject, text: sameSource ? observed.text : subjectText(subject) };
    });
  }
  return [...found.values()];
}
