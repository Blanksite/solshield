import type { Metadata } from "next";
import BuildCheckWorkbench from "@/components/buildcheck/BuildCheckWorkbench";
import {
  reportVerdictSlug,
  resolveDisplayVerdict,
  shownBuildScore,
} from "@/lib/buildcheck/report-presentation";
import {
  getBuildCheckReportPermalink,
  isValidBuildCheckReportId,
} from "@/lib/buildcheck/report-store";
import type { BuildCheckReport } from "@/lib/buildcheck/types";

export const dynamic = "force-dynamic";

const DEFAULT_TITLE =
  "SolShield® BuildCheck — Forensic Proof & Browser Audit Report";
const DEFAULT_DESC =
  "Verifiable code, runtime, and on-chain forensic proof report powered by SolShield BuildCheck and Zero-Retention Venice AI.";

interface PermalinkPageProps {
  params: Promise<{ id: string; slug?: string[] }>;
}

function resolveTargetLabel(report: BuildCheckReport): string {
  const sym =
    report.chain?.deep?.metadata?.symbol || report.chain?.tokenReport?.symbol;
  if (sym) return `$${sym.replace(/^\$/, "")}`;
  return (
    report.target.githubOwnerRepo ||
    report.target.hostname ||
    (report.target.xHandle ? `@${report.target.xHandle}` : null) ||
    report.target.rawInput.slice(0, 32)
  );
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

  const label = resolveTargetLabel(report);
  const display = resolveDisplayVerdict(report);
  const canonicalSlug = reportVerdictSlug(report);
  const score = shownBuildScore(report);
  const title = `${display.label}: ${label}${score === null ? "" : ` (${score}/100)`} · SolShield BuildCheck`;
  const description = report.headline || DEFAULT_DESC;

  return {
    title,
    description,
    alternates: {
      canonical: `/buildcheck/c/${encodeURIComponent(report.id.toLowerCase())}/${encodeURIComponent(canonicalSlug)}`,
    },
    openGraph: {
      title,
      description,
      ...(report.coverScreenshotPath
        ? { images: [{ url: report.coverScreenshotPath }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(report.coverScreenshotPath ? { images: [report.coverScreenshotPath] } : {}),
    },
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
