import type { DomainEvaluation } from "../../src/lib/domain-guard";

export const icons = {
  good: "M5 12l4 4L19 6",
  warn: "M12 7v6m0 4v.1",
  bad: "M6 6l12 12M18 6 6 18",
  neutral: "M5 12h14",
};

export function domainLabel(domain: DomainEvaluation | null) {
  switch (domain?.status) {
    case "VERIFIED": return { text: domain.closestVerifiedBrand ? `Verified domain · ${domain.closestVerifiedBrand}` : "Verified domain", tone: "good" } as const;
    case "DEV_LOCAL": return { text: "Local development site", tone: "neutral" } as const;
    case "SUSPICIOUS": return { text: "Suspicious domain", tone: "warn" } as const;
    case "TYPOSQUAT_CRITICAL": return { text: "High-risk domain", tone: "bad" } as const;
    case "UNVERIFIED": return { text: "Unverified domain", tone: "warn" } as const;
    default: return { text: "No domain to check", tone: "neutral" } as const;
  }
}

export function escapeHtml(raw: string): string {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
