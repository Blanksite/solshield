import { isBrowserConfigured } from "../../lib/buildcheck/browser-agent";
import type { Metadata } from "next";
import { plainAnswerOf, plainAnswerSummary } from "@/lib/buildcheck/plain-answer";
import { reportName } from "@/lib/buildcheck/report-presentation";
import BuildCheckWorkbench from "@/components/buildcheck/BuildCheckWorkbench";
import {
  getBuildCheckReportPermalink,
  isValidBuildCheckReportId,
} from "@/lib/buildcheck/report-store";
import type { BuildCheckReport } from "@/lib/buildcheck/types";

export const dynamic = "force-dynamic";

const DEFAULT_TITLE = "SolShield BuildCheck: does the tech really work?";
const DEFAULT_DESC =
  "Paste a coin address, website, GitHub link or X post. Get three plain answers: does the tech work, is this its coin, and can the coin hurt you.";
const DEFAULT_PICTURE = { url: "/og-buildcheck.jpg", width: 1200, height: 630, alt: "Does the tech work? Is this its coin? Can this coin hurt you?" };
const DEFAULT_METADATA: Metadata = {
  title: DEFAULT_TITLE, description: DEFAULT_DESC,
  openGraph: { title: DEFAULT_TITLE, description: DEFAULT_DESC, images: [DEFAULT_PICTURE] },
  twitter: { card: "summary_large_image", title: DEFAULT_TITLE, description: DEFAULT_DESC, images: [DEFAULT_PICTURE.url] },
};

interface BuildCheckPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function readSingleParam(
  params: Record<string, string | string[] | undefined> | undefined,
  key: string
): string {
  const raw = params?.[key];
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0].trim();
  return "";
}

export async function generateMetadata({
  searchParams,
}: BuildCheckPageProps): Promise<Metadata> {
  const resolved = searchParams ? await searchParams : undefined;
  const reportId = readSingleParam(resolved, "report");
  if (!isValidBuildCheckReportId(reportId)) {
    return DEFAULT_METADATA;
  }

  const report = await getBuildCheckReportPermalink(reportId);
  if (!report) {
    return DEFAULT_METADATA;
  }

  const answer = plainAnswerOf(report);
  const title = `${reportName(report)}: ${answer.tech.label} · SolShield BuildCheck`;
  const description = plainAnswerSummary(answer);
  const picture = `/buildcheck/picture/${encodeURIComponent(report.id.toLowerCase())}`;
  return {
    title, description,
    openGraph: { title, description, images: [{ url: picture, width: 1200, height: 630, alt: description }] },
    twitter: { card: "summary_large_image", title, description, images: [picture] },
  };
}

export default async function BuildCheckPage({
  searchParams,
}: BuildCheckPageProps) {
  const resolved = searchParams ? await searchParams : undefined;
  const reportId = readSingleParam(resolved, "report");
  const initialTarget = readSingleParam(resolved, "target") || undefined;

  let initialReport: BuildCheckReport | null = null;
  let initialReportMissingId: string | undefined;

  if (reportId) {
    if (isValidBuildCheckReportId(reportId)) {
      initialReport = await getBuildCheckReportPermalink(reportId);
      if (!initialReport) {
        initialReportMissingId = reportId;
      }
    } else {
      initialReportMissingId = reportId;
    }
  }

  return (
    <BuildCheckWorkbench
      initialReport={initialReport}
      initialTarget={initialTarget}
      initialReportMissingId={initialReportMissingId}
      browserAvailable={isBrowserConfigured()}
    />
  );
}
