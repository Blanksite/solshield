import type { Metadata } from "next";
import BuildCheckWorkbench from "@/components/buildcheck/BuildCheckWorkbench";
import { plainAnswerOf, plainAnswerSummary } from "@/lib/buildcheck/plain-answer";
import { reportName, reportVerdictSlug } from "@/lib/buildcheck/report-presentation";
import {
  getBuildCheckReportPermalink,
  isValidBuildCheckReportId,
} from "@/lib/buildcheck/report-store";
import type { BuildCheckReport } from "@/lib/buildcheck/types";

export const dynamic = "force-dynamic";

const DEFAULT_TITLE =
  "SolShield BuildCheck: does the tech really work?";
const DEFAULT_DESC =
  "Three plain answers about a crypto project, with every source behind them.";

interface PermalinkPageProps {
  params: Promise<{ id: string; slug?: string[] }>;
}

export async function generateMetadata({
  params,
}: PermalinkPageProps): Promise<Metadata> {
  const { id } = await params;
  if (!isValidBuildCheckReportId(id)) {
    return { title: DEFAULT_TITLE, description: DEFAULT_DESC };
  }
  const report = await getBuildCheckReportPermalink(id);
  if (!report) {
    return { title: DEFAULT_TITLE, description: DEFAULT_DESC };
  }

  const answer = plainAnswerOf(report);
  const title = `${reportName(report)}: ${answer.tech.label} · SolShield BuildCheck`;
  const description = plainAnswerSummary(answer);
  const picture = `/buildcheck/picture/${encodeURIComponent(report.id.toLowerCase())}`;

  return {
    title,
    description,
    alternates: {
      canonical: `/buildcheck/c/${encodeURIComponent(report.id.toLowerCase())}/${encodeURIComponent(reportVerdictSlug(report))}`,
    },
    openGraph: { title, description, images: [{ url: picture, width: 1200, height: 630, alt: description }] },
    twitter: { card: "summary_large_image", title, description, images: [picture] },
  };
}

export default async function BuildCheckPermalinkPage({
  params,
}: PermalinkPageProps) {
  const { id } = await params;
  let initialReport: BuildCheckReport | null = null;
  let initialReportMissingId: string | undefined;

  if (isValidBuildCheckReportId(id)) {
    initialReport = await getBuildCheckReportPermalink(id);
    if (!initialReport) {
      initialReportMissingId = id;
    }
  } else {
    initialReportMissingId = id;
  }

  return (
    <BuildCheckWorkbench
      initialReport={initialReport}
      initialReportMissingId={initialReportMissingId}
    />
  );
}
