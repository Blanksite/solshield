import type { MetadataRoute } from "next";
import { docHref, docPages } from "@/lib/docs/nav";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://sol-shield.xyz";
  const lastModified = new Date();

  return [
    ...[
      "/tools",
      "/token-audit",
      "/browser-guard",
      "/tx-firewall",
      "/vault",
      "/articles",
      "/evidence/read/staking-rewards",
      "/evidence/read/follow-a-transfer",
      "/evidence/read/token-approvals",
      "/evidence/read/check-a-domain",
    ].map(path => ({ url: baseUrl + path })),
    {
      url: baseUrl,
      lastModified,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/buildcheck`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/buildcheck/feed`,
      lastModified,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/buildcheck/pulse`,
      lastModified,
      changeFrequency: "hourly",
      priority: 0.88,
    },
    {
      url: `${baseUrl}/buildcheck/deployers`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/dev-lineage`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/wallets`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/terminal`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/recipient-check`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/phishing-check`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.88,
    },
    {
      url: `${baseUrl}/wallet-detox`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/wallet-incident`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...docPages.map(({ slug }) => ({
      url: baseUrl + docHref(slug),
      lastModified,
      changeFrequency: "monthly" as const,
      priority: slug === "introduction" ? 0.8 : 0.6,
    })),
    {
      url: `${baseUrl}/proofs`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/methodology`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];
}
