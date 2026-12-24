"use client";

import { BuildEvidence, useBuildText } from "@/components/buildcheck/BuildTechnicalText";
import { TokenAvatar } from "./TokenAvatar";
import { formatHolderPercentage, holderMetric, holderMetricText } from "../../lib/holder-concentration";
import { assessmentLabel, buildAssessment, caSource, caSourceUrl, claimSummary, primaryClaim, reportVerdictSlug, stakingDepositAmount, shownBuildScore, shownBuildScoreText } from "../../lib/buildcheck/report-presentation";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { buildCheckCopy } from "@/lib/buildcheck/interface-copy";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileJson2,
  FileWarning,
  Flame,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Monitor,
  Network,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  BlurText,
  ClickSpark,
  CobaltSphere3D,
  CountUp,
  DecryptedText,
  InteractiveDotGrid,
  Magnet,
  ShinyText,
  SpotlightCard,
  StarBorder,
  TiltedCard,
} from "@/components/reactbits";
import type {
  BuildCheckReport,
  BuildCheckStreamEvent,
} from "@/lib/buildcheck/types";
import { formatSolShieldDispatchText } from "@/lib/buildcheck/proof-dispatch";
import {
  formatCompactUsd,
  toScannedTokenExtraFromReport,
} from "@/lib/buildcheck/war-room-metrics";
import {
  clearLocalScannedTokens,
  mergeScannedTokenLists,
  normalizeScannedTokenProgram,
  readLocalScannedTokens,
  saveLocalScannedToken,
  type ScannedTokenSummary,
} from "@/lib/scanned-token-types";
import { AskBuildCheckPanel } from "./AskBuildCheckPanel";
import { AuditLedgerSection } from "./AuditLedgerSection";
import { BrowserInvestigationLog } from "./BrowserInvestigationLog";
import { ClaimsReceiptsPanel } from "./ClaimsReceiptsPanel";
import { DevHistoryPanel } from "./DevHistoryPanel";
import { generateBuildCheckEvidencePng } from "./evidence-card-canvas";
import { MarketTelemetryPanel } from "./MarketTelemetryPanel";
import { MindsharePulsePanel } from "./MindsharePulsePanel";
import { MobileSection } from "./MobileSection";
import { ProofDispatchCard } from "./ProofDispatchCard";
import { RobinhoodAuditCard } from "./RobinhoodAuditCard";
import { RugAutopsyPanel } from "./RugAutopsyPanel";
import { ShieldedSwapPanel } from "./ShieldedSwapPanel";
import { SniperCabalGraph } from "./SniperCabalGraph";
import { TradingViewTokenChart } from "./TradingViewTokenChart";
import { WalletsToWatchPanel } from "./WalletsToWatchPanel";
import { WhoIsSellingPanel } from "./WhoIsSellingPanel";
import { WarRoomDualAxisStrip } from "./WarRoomDualAxisStrip";
import { stakingUsageLabel, summarizeBuildCheckEvidence } from "@/lib/buildcheck/evidence";
import { identifyReportToken } from "@/lib/buildcheck/report-token";
import {
  readLocalWatchedWallets,
  WATCHLIST_CHANGED_EVENT,
  type WatchWalletChain,
} from "@/lib/wallet-watch-client";

interface StreamFrameItem {
  url: string;
  title: string;
  stepLabel: string;
  imageBase64: string;
  xhrCount: number;
  elapsedMs: number;
}

interface StreamLogEntry {
  id: string;
  elapsedMs: number;
  title: string;
  detail: string;
  phase: "parse" | "browser" | "collectors" | "venice" | "done" | "error";
}

interface CollectorBadgeState {
  github: { status: "idle" | "ok" | "warn" | "error"; text: string };
  chain: { status: "idle" | "ok" | "warn" | "error"; text: string };
  domain: { status: "idle" | "ok" | "warn" | "error"; text: string };
  xpost: { status: "idle" | "ok" | "warn" | "error"; text: string };
  social: { status: "idle" | "ok" | "warn" | "error"; text: string };
}

const INITIAL_COLLECTORS: CollectorBadgeState = {
  github: { status: "idle", text: "Waiting" },
  chain: { status: "idle", text: "Waiting" },
  domain: { status: "idle", text: "Waiting" },
  xpost: { status: "idle", text: "Waiting" },
  social: { status: "idle", text: "Waiting" },
};

function buildCollectorsFromReport(
  report: BuildCheckReport | null
): CollectorBadgeState {
  if (!report) return INITIAL_COLLECTORS;
  return {
    github: report.github
      ? {
          status: report.github.exists ? "ok" : "warn",
          text: report.github.exists
            ? `${report.github.fullName} · ${report.github.stars}★`
            : report.github.error || "Not verified",
        }
      : { status: "idle", text: "Not present" },
    chain: report.chain?.tokenReport
      ? {
          status: report.chain.tokenReport.riskScore < 50 ? "ok" : "warn",
          text: `${report.chain.tokenReport.symbol || "SPL"} · ${report.chain.tokenReport.classification} (${report.chain.tokenReport.riskScore}/100)`,
        }
      : { status: "idle", text: "Not present" },
    domain: report.domain
      ? {
          status: (report.componentScores.domainProof ?? 0) >= 60 ? "ok" : "warn",
          text:
            report.domain.domainAgeDays !== null
              ? `${report.domain.hostname} · ${report.domain.domainAgeDays}d`
              : report.domain.hostname,
        }
      : { status: "idle", text: "Not present" },
    xpost: report.xPost
      ? {
          status: report.xPost.textContent ? "ok" : "warn",
          text: report.xPost.handle
            ? `@${report.xPost.handle}`
            : report.xPost.methodUsed,
        }
      : { status: "idle", text: "Not present" },
    social: report.social
      ? {
          status:
            report.social.totalPostsSampled > 0 || report.social.officialProfile
              ? report.social.quadrant === "NARRATIVE_OVERHEAT"
                ? "warn"
                : "ok"
              : report.social.source === "unavailable"
                ? "warn"
                : "ok",
          text:
            report.social.totalPostsSampled > 0
              ? `${report.social.mindshareScore}/100 · ${report.social.kolCount} KOLs · ${report.social.totalPostsSampled} posts`
              : report.social.officialProfile
                ? `@${report.social.officialProfile.username} · 0 mentions`
                : "Pre-discovery",
        }
      : { status: "idle", text: "On-demand · Click to scan" },
  };
}

function buildLogsFromReport(
  report: BuildCheckReport | null
): StreamLogEntry[] {
  if (!report) return [];
  const entries: StreamLogEntry[] = [
    {
      id: "perm_0",
      elapsedMs: 0,
      title: `Loaded BuildCheck Report ${report.id}`,
      detail: `Target: ${report.target.rawInput}`,
      phase: "parse",
    },
  ];
  for (const stop of report.browser?.stops || []) {
    entries.push({
      id: `perm_stop_${entries.length}`,
      elapsedMs: stop.loadTimeMs || 0,
      title: stop.stepLabel || "Browser Stop",
      detail: `${stop.title || stop.url} · ${stop.xhrCount} XHR`,
      phase: "browser",
    });
  }
  entries.push({
    id: `perm_verdict_${entries.length}`,
    elapsedMs: report.elapsedMs || 0,
    title: `${assessmentLabel(report) ?? report.verdict} (${shownBuildScoreText(report)})`,
    detail: report.headline,
    phase: "done",
  });
  return entries;
}

export interface BuildCheckWorkbenchProps {
  initialReport?: BuildCheckReport | null;
  initialTarget?: string;
  initialReportMissingId?: string;
  /** False when this server has no browser, so scans can only read a site's HTML. */
  browserAvailable?: boolean;
}

export default function BuildCheckWorkbench({
  initialReport = null,
  initialTarget,
  initialReportMissingId,
  browserAvailable = true,
}: BuildCheckWorkbenchProps = {}) {
  const { bt, locale } = useBuildText();
  const { lang } = useSiteLanguage();
  const copy = buildCheckCopy[lang];
  const [input, setInput] = useState(
    initialReport?.target?.rawInput || initialTarget || ""
  );
  const [veniceApiKey, setVeniceApiKey] = useState("");
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [enableBrowser, setEnableBrowser] = useState(true);

  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    initialReportMissingId
      ? `Shared BuildCheck report "${initialReportMissingId}" was not found or expired. Paste a CA or link below to run a fresh live scan.`
      : null
  );
  const [logs, setLogs] = useState<StreamLogEntry[]>(() =>
    buildLogsFromReport(initialReport)
  );
  const [frames, setFrames] = useState<StreamFrameItem[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState(0);
  const [collectors, setCollectors] = useState<CollectorBadgeState>(() =>
    buildCollectorsFromReport(initialReport)
  );
  const [report, setReport] = useState<BuildCheckReport | null>(initialReport);
  // The first two warnings the headline sentence does not already say.
  const bannerWarnings = report
    ? (report.keyRedFlags ?? []).filter((flag) => flag !== primaryClaim(report)?.evidence).slice(0, 2)
    : [];
  // A configured browser can still be offline, and the latest report shows what really ran.
  const browserLive = enableBrowser && browserAvailable && report?.browser?.mode !== "http-fallback";
  const buildScore = report ? shownBuildScore(report) : null;
  const evidenceSummary = report ? summarizeBuildCheckEvidence(report) : null;

  const [isExportingPng, setIsExportingPng] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [copiedCa, setCopiedCa] = useState(false);
  const [guestChecksUsed, setGuestChecksUsed] = useState(0);
  const [recentTokens, setRecentTokens] = useState<ScannedTokenSummary[]>([]);
  const [showResultLedger, setShowResultLedger] = useState(false);
  const [watchedCount, setWatchedCount] = useState(0);
  const [forensicTab, setForensicTab] = useState<
    "proof" | "ask" | "mindshare" | "robinhood" | "holders" | "wallets" | "autopsy" | "dev" | "browser" | "telemetry"
  >("proof");
  const [isScanningMindshare, setIsScanningMindshare] = useState(false);
  const [mindshareScanError, setMindshareScanError] = useState<string | null>(null);

  useEffect(() => {
    const refreshWatchCount = () => {
      setWatchedCount(readLocalWatchedWallets().length);
    };
    refreshWatchCount();
    window.addEventListener(WATCHLIST_CHANGED_EVENT, refreshWatchCount);
    return () => window.removeEventListener(WATCHLIST_CHANGED_EVENT, refreshWatchCount);
  }, []);

  const handleScanMindshare = async () => {
    if (!report || isScanningMindshare) return;
    setIsScanningMindshare(true);
    setMindshareScanError(null);

    try {
      let veniceKey = veniceApiKey.trim();
      if (!veniceKey) {
        try {
          const stored = sessionStorage.getItem("solshield_venice_key");
          if (stored) veniceKey = stored.trim();
        } catch {
          // Ignore session storage errors
        }
      }

      const res = await fetch("/api/buildcheck/mindshare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          reportId: report.id,
          target: report.target,
          chain: report.chain,
          github: report.github,
          domain: report.domain,
          xPost: report.xPost,
          browserXUrls: report.browser?.discoveredXUrls,
          veniceApiKey: veniceKey || undefined,
          report,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok || !data.social) {
        throw new Error(data.error || `Failed to fetch X Mindshare (HTTP ${res.status})`);
      }

      const updatedReport: BuildCheckReport = {
        ...report,
        social: data.social,
      };

      setReport(updatedReport);
      setCollectors(buildCollectorsFromReport(updatedReport));
      void import("@/lib/buildcheck/local-report-cache").then((m) =>
        m.saveLocalBuildCheckReport(updatedReport)
      );
    } catch (err) {
      setMindshareScanError(
        err instanceof Error ? err.message : "Failed to scan X Mindshare."
      );
    } finally {
      setIsScanningMindshare(false);
    }
  };

  const abortRef = useRef<AbortController | null>(null);
  const forensicPanelRef = useRef<HTMLDivElement | null>(null);
  const didAutoInitRef = useRef(false);

  const loadRecentScannedTokens = async () => {
    const localList = readLocalScannedTokens();
    setRecentTokens(localList);
    try {
      let res = await fetch("/api/scanned-tokens?limit=40", {
        cache: "no-store",
      });
      if (res.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", {
          method: "HEAD",
          credentials: "same-origin",
        }).catch(() => undefined);
        res = await fetch("/api/scanned-tokens?limit=40", {
          cache: "no-store",
        });
      }
      const data = await res.json();
      if (data?.ok && Array.isArray(data.tokens)) {
        setRecentTokens(mergeScannedTokenLists(localList, data.tokens, 40));
      }
    } catch {
      // Keep local list on transient network failure
    }
  };

  const syncUrlWithReportId = (reportId: string) => {
    if (typeof window === "undefined" || !reportId) return;
    try {
      const url = new URL(window.location.href);
      if (url.pathname.toLowerCase().startsWith(`/buildcheck/c/${reportId.toLowerCase()}`)) {
        return;
      }
      url.searchParams.delete("target");
      url.searchParams.set("report", reportId);
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    } catch {
      // Ignore history API restrictions
    }
  };

  async function loadPermalinkReport(reportId: string, fallbackTarget?: string) {
    const cleanId = reportId.trim();
    if (!cleanId) return;
    setErrorMsg(null);
    setIsRunning(true);
    let handoffToLiveScan = false;

    const hydrateReport = (loaded: BuildCheckReport) => {
      setReport(loaded);
      setShowResultLedger(false);
      setInput(loaded.target.rawInput);
      setFrames([]);
      setCollectors(buildCollectorsFromReport(loaded));
      setLogs(buildLogsFromReport(loaded));
      syncUrlWithReportId(loaded.id);
    };

    try {
      let res = await fetch(
        `/api/buildcheck/report?id=${encodeURIComponent(cleanId)}`,
        { cache: "no-store" }
      );
      if (res.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", {
          method: "HEAD",
          credentials: "same-origin",
        }).catch(() => undefined);
        res = await fetch(
          `/api/buildcheck/report?id=${encodeURIComponent(cleanId)}`,
          { cache: "no-store" }
        );
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        report?: BuildCheckReport;
        error?: string;
      };
      const cacheMod = await import("@/lib/buildcheck/local-report-cache");
      if (res.ok && data.ok && data.report) {
        cacheMod.saveLocalBuildCheckReport(data.report);
        hydrateReport(data.report);
        return;
      }

      const cachedLocal = cacheMod.readLocalBuildCheckReport(cleanId);
      if (cachedLocal) {
        hydrateReport(cachedLocal);
        return;
      }

      const activeMint =
        report?.chain?.mintAddress || report?.target?.mintAddress || undefined;
      const resolvedFallback =
        fallbackTarget?.trim() ||
        activeMint ||
        (await cacheMod.resolveFallbackMintForReport(cleanId, recentTokens));

      if (resolvedFallback) {
        setErrorMsg(null);
        handoffToLiveScan = true;
        void runCheck(resolvedFallback, { bypassBusyCheck: true });
        return;
      }

      setErrorMsg(
        data.error ||
          `Shared BuildCheck report "${cleanId}" was not found or expired. Paste a CA or link below to run a fresh live scan.`
      );
    } catch {
      try {
        const cacheMod = await import("@/lib/buildcheck/local-report-cache");
        const cachedLocal = cacheMod.readLocalBuildCheckReport(cleanId);
        if (cachedLocal) {
          hydrateReport(cachedLocal);
          return;
        }
        const resolvedFallback =
          fallbackTarget?.trim() ||
          (await cacheMod.resolveFallbackMintForReport(cleanId, recentTokens));
        if (resolvedFallback) {
          setErrorMsg(null);
          handoffToLiveScan = true;
          void runCheck(resolvedFallback, { bypassBusyCheck: true });
          return;
        }
      } catch {
        // Ignore cache recovery errors
      }
      setErrorMsg("Failed to load shared BuildCheck report.");
    } finally {
      if (!handoffToLiveScan) {
        setIsRunning(false);
      }
    }
  }

  useEffect(() => {
    try {
      const savedKey = window.sessionStorage.getItem("solshield_venice_api_key");
      if (savedKey) setVeniceApiKey(savedKey);
      const savedGuest = Number(
        window.localStorage.getItem("solshield_buildcheck_runs") || "0"
      );
      if (Number.isFinite(savedGuest)) setGuestChecksUsed(savedGuest);
    } catch {
      // Storage unavailable
    }
    void loadRecentScannedTokens();

    if (didAutoInitRef.current) return;
    didAutoInitRef.current = true;

    if (initialReport) {
      void import("@/lib/buildcheck/local-report-cache").then((m) =>
        m.saveLocalBuildCheckReport(initialReport)
      );
      syncUrlWithReportId(initialReport.id);
      return;
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const reportParam = params.get("report")?.trim();
      const targetParam = (initialTarget || params.get("target") || "").trim();
      if (initialReportMissingId) {
        void (async () => {
          try {
            const cacheMod = await import("@/lib/buildcheck/local-report-cache");
            const cachedLocal =
              cacheMod.readLocalBuildCheckReport(initialReportMissingId);
            if (cachedLocal) {
              setReport(cachedLocal);
              setShowResultLedger(false);
              setErrorMsg(null);
              setInput(cachedLocal.target.rawInput);
              setFrames([]);
              setCollectors(buildCollectorsFromReport(cachedLocal));
              setLogs(buildLogsFromReport(cachedLocal));
              syncUrlWithReportId(cachedLocal.id);
              return;
            }
            const fallbackMint =
              targetParam ||
              (await cacheMod.resolveFallbackMintForReport(initialReportMissingId));
            if (fallbackMint) {
              setErrorMsg(null);
              void runCheck(fallbackMint, { bypassBusyCheck: true });
            }
          } catch {
            // Keep existing SSR missing-report banner
          }
        })();
      } else if (reportParam) {
        void loadPermalinkReport(reportParam, targetParam || undefined);
      } else if (targetParam) {
        void runCheck(targetParam);
      }
    } catch {
      // Ignore query parse failures
    }
  }, []);

  useEffect(() => {
    if (frames.length > 0) {
      setSelectedFrameIdx(frames.length - 1);
    }
  }, [frames.length]);

  const handleSaveKey = (val: string) => {
    setVeniceApiKey(val);
    try {
      if (val.trim()) {
        window.sessionStorage.setItem("solshield_venice_api_key", val.trim());
      } else {
        window.sessionStorage.removeItem("solshield_venice_api_key");
      }
    } catch {
      // Ignore storage failures
    }
  };

  async function runCheck(
    overrideTarget?: string,
    options?: { forceRefresh?: boolean; bypassBusyCheck?: boolean }
  ) {
    const query = (overrideTarget ?? input).trim();
    if (!query || (isRunning && !options?.bypassBusyCheck)) return;
    if (overrideTarget) setInput(overrideTarget);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setErrorMsg(null);
    setReport(null);
    setLogs([]);
    setFrames([]);
    setSelectedFrameIdx(0);
    setCollectors(INITIAL_COLLECTORS);
    setForensicTab("proof");

    try {
      const requestBody = JSON.stringify({
        input: query,
        veniceApiKey: veniceApiKey.trim() || undefined,
        enableBrowser,
        forceRefresh: options?.forceRefresh === true ? true : undefined,
      });

      let response = await fetch("/api/buildcheck/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: requestBody,
      });

      // Seamlessly refresh guard cookie once if tab stayed open past 12h or pre-deploy
      if (response.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", {
          method: "HEAD",
          credentials: "same-origin",
        }).catch(() => undefined);
        response = await fetch("/api/buildcheck/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: requestBody,
        });
      }

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error ||
            `Request failed (${response.status})`
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const trimmed = rawLine.trim();
          if (!trimmed) continue;
          const payloadStr = trimmed.startsWith("data:")
            ? trimmed.slice(5).trim()
            : trimmed;
          if (!payloadStr) continue;
          let event: BuildCheckStreamEvent;
          try {
            event = JSON.parse(payloadStr) as BuildCheckStreamEvent;
          } catch {
            continue;
          }

          if (event.type === "step") {
            setLogs((prev) => [
              ...prev,
              {
                id: `step_${prev.length}`,
                elapsedMs: event.elapsedMs,
                title: event.title,
                detail: event.detail,
                phase: event.phase,
              },
            ]);
          } else if (event.type === "frame") {
            setFrames((prev) => [
              ...prev,
              {
                url: event.url,
                title: event.title,
                stepLabel: event.stepLabel,
                imageBase64: event.imageBase64,
                xhrCount: event.xhrCount,
                elapsedMs: event.elapsedMs,
              },
            ]);
          } else if (event.type === "collector") {
            setCollectors((prev) => ({
              ...prev,
              [event.collector]: {
                status: event.status,
                text: event.summary,
              },
            }));
          } else if (event.type === "verdict") {
            setReport(event.report);
            setShowResultLedger(false);
            if (event.report.shareable !== false) {
              syncUrlWithReportId(event.report.id);
              void import("@/lib/buildcheck/local-report-cache").then((m) =>
                m.saveLocalBuildCheckReport(event.report)
              );
            }
            if (event.report.shareable !== false && event.report.chain?.tokenReport) {
              saveLocalScannedToken(
                event.report.chain.tokenReport,
                "buildcheck",
                40,
                toScannedTokenExtraFromReport(event.report)
              );
              void loadRecentScannedTokens();
            }
            setGuestChecksUsed((prev) => {
              const next = prev + 1;
              try {
                window.localStorage.setItem(
                  "solshield_buildcheck_runs",
                  String(next)
                );
              } catch {
                // Ignore
              }
              return next;
            });
          } else if (event.type === "error") {
            setErrorMsg(event.message);
            setLogs((prev) => [
              ...prev,
              {
                id: `err_${prev.length}`,
                elapsedMs: event.elapsedMs,
                title: "Investigation halted",
                detail: event.message,
                phase: "error",
              },
            ]);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to run BuildCheck."
        );
      }
    } finally {
      setIsRunning(false);
    }
  }

  async function handleExportPng() {
    if (!report) return;
    setIsExportingPng(true);
    try {
      const dataUrl = await generateBuildCheckEvidencePng(report, lang);
      const link = document.createElement("a");
      link.download = `solshield-buildcheck-${report.id}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      setErrorMsg("Unable to generate PNG evidence card.");
    } finally {
      setIsExportingPng(false);
    }
  }

  async function handleCopyXPost() {
    if (!report) return;
    const shareOrigin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://sol-shield.xyz";
    const text = formatSolShieldDispatchText(report, {
      appPublicUrl: shareOrigin,
      maskAddresses: false,
      includeUrl: true,
    });

    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard denied
    }
  }

  async function handleCopyShareLink() {
    if (!report || report.shareable === false) return;
    const shareOrigin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://sol-shield.xyz";
    const slug = reportVerdictSlug(report);
    const shareUrl = `${shareOrigin}/buildcheck/c/${encodeURIComponent(report.id.toLowerCase())}/${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 2000);
    } catch {
      // Clipboard denied
    }
  }

  async function handleCopyCa(mint: string) {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedCa(true);
      setTimeout(() => setCopiedCa(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  const activeFrame = frames[selectedFrameIdx] || null;
  const isTokenReport = Boolean(report?.chain?.mintAddress);
  const showCompactHeaderSearch = Boolean(report && !isRunning);

  const tokenMeta = report?.chain?.deep?.metadata;
  const tokenMarket = report?.chain?.deep?.market;
  const matchedDirectoryEntry = report?.chain?.mintAddress
    ? recentTokens.find((t) => t.mintAddress === report.chain?.mintAddress) ?? null
    : null;
  const tokenName =
    tokenMeta?.name || report?.chain?.tokenReport?.name || "Solana Token";
  const tokenSymbol =
    tokenMeta?.symbol ||
    report?.chain?.tokenReport?.symbol ||
    report?.chain?.mintAddress.slice(0, 5) ||
    "TOKEN";
  const websiteLink =
    tokenMeta?.websites?.[0] || report?.chain?.dexPair?.websites?.[0] || null;
  const twitterLink = tokenMeta?.twitterUrl || null;
  const devBurnsCount =
    report?.chain?.deep?.devHistory.recentTxs.filter(
      (t) => !t.err && t.action === "burn"
    ).length ?? 0;

  const historyAvailable = report && identifyReportToken(report);
  const previousHolderScan = matchedDirectoryEntry?.scoreHistory?.filter(point =>
    report && point.reportId && point.reportId !== report.id && Date.parse(point.scannedAt) < Date.parse(report.createdAt)
  ).sort((a,b) => Date.parse(b.scannedAt) - Date.parse(a.scannedAt))[0]?.reportId;
  const featuredClaim = report && primaryClaim(report);
  const source = report && caSource(report);
  const contractSource = source && report?.contractOrigin
    ? bt("CA from " + bt(report.contractOrigin.location) + source.slice(("CA from " + report.contractOrigin.location).length))
    : source;
  const sourceLink = report && caSourceUrl(report);
  const assessment = report ? buildAssessment(report) : null;
  const verdictStyle = {
    ...{
      slate: { badge: "bg-slate-500/15 text-slate-200 border-slate-500/40", scoreText: "text-slate-200", barColor: "bg-slate-400", Icon: AlertTriangle },
      rose: { badge: "bg-red-500/15 text-red-300 border-red-500/45", scoreText: "text-red-400", barColor: "bg-red-400", Icon: ShieldAlert },
      emerald: { badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40", scoreText: "text-emerald-400", barColor: "bg-emerald-400", Icon: ShieldCheck },
      amber: { badge: "bg-amber-500/15 text-amber-300 border-amber-500/40", scoreText: "text-amber-300", barColor: "bg-amber-400", Icon: AlertTriangle },
    }[assessment?.tone ?? "rose"],
    label: assessment?.label ?? "High Fabrication Risk",
  };

  const renderBrowserStageCard = (colSpanClass = "lg:col-span-7") => (
    <div
      className={`${colSpanClass} rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-hidden shadow-[0_16px_48px_rgba(0,0,0,0.4)]`}
    >
      <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#090B10] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isRunning ? "bg-emerald-400 animate-pulse" : "bg-white/20"
              }`}
            />
            <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
            <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
          </div>
          <div className="ml-2 px-2.5 py-1 rounded bg-[#07080D] border border-white/[0.08] text-xs font-mono text-slate-300 truncate flex-1 min-w-0">
            {activeFrame?.url || bt(browserAvailable && enableBrowser ? "Agent preparing Chromium session..." : "Reading the public pages...")}
          </div>
        </div>

        {frames.length > 1 && (
          <div className="flex items-center gap-1 shrink-0">
            {frames.map((fr, idx) => (
              <button
                key={`${fr.url}_${idx}`}
                type="button"
                onClick={() => setSelectedFrameIdx(idx)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                  idx === selectedFrameIdx
                    ? "border-[#2934FF] bg-[#2934FF]/25 text-white"
                    : "border-white/10 text-slate-400 hover:text-white"
                }`}
              >{bt("Stop ")}{idx + 1}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="aspect-video w-full bg-[#07090F] relative flex items-center justify-center overflow-hidden">
        {activeFrame ? (
          <img
            key={activeFrame.url}
            src={`data:image/jpeg;base64,${activeFrame.imageBase64}`}
            alt={bt(`Live browser observation of ${activeFrame.url}`)}
            className="w-full h-full object-contain rb-fade-up"
          />
        ) : !isRunning && report && report.coverScreenshotPath ? (
          <div className="w-full h-full relative group">
            <img
              src={report.coverScreenshotPath}
              alt={bt(`Archived capture of ${report.browser?.stops?.[0]?.url || report.id}`)}
              className="w-full h-full object-contain"
            />
            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
              <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur border border-[#2934FF]/40 text-[11px] font-mono text-[#93C5FD]">{bt("Archived Capture · ")}{report.id}
              </span>
              <button
                type="button"
                onClick={() => runCheck(report.target.rawInput, { forceRefresh: true })}
                disabled={isRunning}
                className="pointer-events-auto px-2.5 py-1 rounded-md bg-black/75 hover:bg-black/90 border border-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{copy.again}</span>
              </button>
            </div>
          </div>
        ) : !isRunning && report ? (
          <div className="p-6 w-full h-full flex flex-col justify-between gap-4 overflow-y-auto">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-md bg-[#2934FF]/15 border border-[#2934FF]/35 text-[11px] font-mono text-[#93C5FD]">{bt("Shared Forensic Permalink · ")}{report.id}
                </span>
                <button
                  type="button"
                  onClick={() => runCheck(report.target.rawInput, { forceRefresh: true })}
                  disabled={isRunning}
                  className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{copy.refreshBrowser}</span>
                </button>
              </div>
              <p className="text-xs text-slate-400">{bt("Screenshots are omitted in shareable permalink storage. Recorded browser telemetry (")}{report.browser?.totalXhrObserved ?? 0}{bt(" XHR observed):")}</p>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {(report.browser?.stops || []).length > 0 ? (
                report.browser.stops.map((stop, idx) => (
                  <div
                    key={`${stop.url}-${idx}`}
                    className="rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[#93C5FD] truncate">
                        {stop.stepLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {stop.xhrCount} XHR · {stop.loadTimeMs}ms
                      </span>
                    </div>
                    <p className="text-slate-200 truncate">{stop.title || stop.url}</p>
                    <p className="font-mono text-[11px] text-slate-500 truncate">{stop.url}</p>
                  </div>
                ))
              ) : (
                <p className="text-xs font-mono text-slate-500">{bt("Target audited via Chain, GitHub, and Domain API telemetry (")}{report.browser?.mode || "http-fallback"}).
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center px-6 py-10 space-y-3 max-w-md relative z-10">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-16 rb-scanline bg-gradient-to-b from-transparent via-[#2934FF]/35 to-transparent"
            />
            <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
              <span className="absolute inset-0 rounded-full border border-[#2934FF]/50 animate-ping" />
              <CobaltSphere3D className="w-11 h-11" />
            </div>
            <p className="text-sm font-medium text-white">
              {!enableBrowser
                ? bt("Collecting on-chain, GitHub & domain telemetry...")
                : browserAvailable
                  ? bt("Opening target inside headless Chromium...")
                  : bt("Reading the public pages...")}
            </p>
            {browserAvailable && <p className="text-xs text-slate-400">{bt("Live DOM frames and network activity appear here as each stop completes.")}</p>}
          </div>
        )}

        {activeFrame && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2.5 py-1 rounded-md bg-[#07090F]/92 border border-white/15 text-[11px] font-mono text-slate-200 truncate inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate">{activeFrame.stepLabel}</span>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[#07090F]/92 border border-[#2934FF]/40 text-[11px] font-mono text-[#93C5FD] shrink-0">
              {activeFrame.xhrCount}{bt(" XHR calls observed")}</span>
          </div>
        )}
      </div>
    </div>
  );

  const renderAgentFeedCard = (colSpanClass = "lg:col-span-5") => (
    <div
      className={`${colSpanClass} rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-hidden shadow-[0_16px_48px_rgba(0,0,0,0.4)] divide-y divide-white/[0.07]`}
    >
      <div className="px-4 py-3 flex items-center justify-between bg-[#090B10]">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Terminal className="w-4 h-4 text-[#93C5FD]" />
          <span>{copy.activity}</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-400 inline-flex items-center gap-1.5">
          {isRunning && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#60A5FA] animate-pulse" />
          )}
          <span>
            {report
              ? report.cache?.hit
                ? bt("Cached Scan (Reused)")
                : bt(`Done in ${(report.elapsedMs / 1000).toFixed(1)}s`)
              : isRunning
                ? bt("Streaming...")
                : bt("Idle")}
          </span>
        </span>
      </div>

      {/* 5 Collector Pills */}
      <div className="p-3.5 grid grid-cols-2 gap-2">
        {[
          { key: "github" as const, label: "GitHub", Icon: Code2, span: "" },
          {
            key: "chain" as const,
            label:
              report?.chain?.chainFamily === "evm" ||
              report?.chain?.mintAddress?.startsWith("0x") ||
              input.trim().startsWith("0x")
                ? report?.chain?.networkName || "EVM Chain"
                : "Solana Chain",
            Icon: Coins,
            span: "",
          },
          { key: "domain" as const, label: "Domain RDAP", Icon: Globe, span: "" },
          { key: "xpost" as const, label: "X / Claim", Icon: Activity, span: "" },
          {
            key: "social" as const,
            label: "X Mindshare & KOLs",
            Icon: Radio,
            span: "col-span-2",
          },
        ].map(({ key, label, Icon, span }) => {
          const st = collectors[key];
          const tone =
            st.status === "ok"
              ? "border-emerald-500/35 bg-emerald-500/[0.07] text-emerald-300"
              : st.status === "warn"
                ? "border-amber-500/35 bg-amber-500/[0.07] text-amber-300"
                : "border-white/[0.08] bg-[#080A0F] text-slate-400";
          const canOpenSocial = key === "social" && Boolean(report?.social);
          return (
            <div
              key={key}
              onClick={
                canOpenSocial
                  ? () => {
                      setForensicTab("mindshare");
                      forensicPanelRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    }
                  : undefined
              }
              className={`${span} px-2.5 py-2 rounded-lg border transition-colors ${tone} ${
                canOpenSocial ? "cursor-pointer hover:border-[#5D82FF]/60" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{bt(label)}</span>
                </span>
                {st.status !== "idle" && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      st.status === "ok" ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                )}
              </div>
              <div className="mt-1 text-[11px] font-mono truncate opacity-85">
                {st.text}
              </div>
            </div>
          );
        })}
      </div>

      {/* Step Feed */}
      <div className="p-4 h-72 overflow-y-auto space-y-3">
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">
            {copy.init}
          </p>
        ) : (
          logs.map((entry) => (
            <div key={entry.id} className="text-xs space-y-0.5 rb-fade-up">
              <div className="flex items-center gap-2">
                <span className="font-mono tabular-nums text-[11px] text-[#93C5FD]">
                  +{(entry.elapsedMs / 1000).toFixed(1)}s
                </span>
                <span className="font-medium text-white"><BuildEvidence text={entry.title} /></span>
              </div>
              <p className="text-slate-400 pl-10 break-all"><BuildEvidence text={entry.detail} /></p>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const renderForensicTabPanel = () => {
    if (!report) return null;
    return (
      <div
        ref={forensicPanelRef}
        className="rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-hidden scroll-mt-20"
      >
        {/* Unified Forensic Tab Switcher */}
        <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#090B10] flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setForensicTab("proof")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              forensicTab === "proof"
                ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
            }`}
          >
            <FileJson2 className="w-3.5 h-3.5" />
            <span>{copy.claims}</span>
          </button>

          <button
            type="button"
            data-testid="tab-x-mindshare"
            onClick={() => setForensicTab("mindshare")}
            className={`min-h-[44px] px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
              forensicTab === "mindshare"
                ? "bg-[#2934FF] text-white border border-[#60A5FA]/70 shadow-[0_6px_20px_rgba(41,52,255,0.34)]"
                : "bg-[#2934FF]/14 text-[#E0EAFF] hover:bg-[#2934FF]/24 border border-[#5D82FF]/45"
            }`}
          >
            <Radio className="w-4 h-4 text-[#93C5FD] shrink-0" />
            <span>{copy.social}</span>
            {report.social ? (
              <span className="px-2 py-0.5 rounded-md bg-black/30 border border-white/15 text-[#BFD0FF] font-mono text-[11px] tabular-nums">
                {report.social.mindshareScore}/100 · {report.social.kolCount} KOLs
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/25 text-[#93C5FD] font-mono text-[10px]">
                {copy.request}
              </span>
            )}
          </button>

          {/* Robinhood Listing & Forensics Tab — only shown for EVM contracts or Robinhood-relevant verdicts */}
          {(Boolean(report.chain?.evmSecurity) ||
            (Boolean(report.robinhood) && report.robinhood?.status !== "NOT_LISTED")) && (
            <button
              type="button"
              data-testid="tab-robinhood"
              onClick={() => setForensicTab("robinhood")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                forensicTab === "robinhood"
                  ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                  : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {report.chain?.evmSecurity
                  ? copy.evm
                  : copy.listing}
              </span>
              {((report.robinhood && report.robinhood.status === "IMPOSTOR_ALERT") ||
                report.chain?.evmSecurity?.verdict === "CRITICAL") && (
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              )}
              {report.robinhood &&
                report.robinhood.status === "OFFICIAL_LISTED" &&
                report.chain?.evmSecurity?.verdict !== "CRITICAL" && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              {report.robinhood &&
                report.robinhood.status === "ROBINHOOD_CHAIN_NATIVE" &&
                report.chain?.evmSecurity?.verdict !== "CRITICAL" && (
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                )}
            </button>
          )}

          {report.chain?.deep?.holders && (
            <button
              type="button"
              onClick={() => setForensicTab("holders")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                forensicTab === "holders"
                  ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                  : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>
                {copy.clusters} ({report.chain.deep.holders.score})
              </span>
            </button>
          )}

          {report.chain?.deep?.holders && (
            <button
              type="button"
              data-testid="tab-wallets-to-watch"
              onClick={() => setForensicTab("wallets")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                forensicTab === "wallets"
                  ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                  : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-[#84A7FF]" />
              <span>{copy.wallets}</span>
              {(report.chain.deep.holders.walletsToWatch?.length ?? 0) > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-white/[0.08] border border-white/15 font-mono text-[10px] tabular-nums text-[#BFD0FF]">
                  {report.chain.deep.holders.walletsToWatch!.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="tab-rug-autopsy"
            onClick={() => setForensicTab("autopsy")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              forensicTab === "autopsy"
                ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
            }`}
          >
            <FileWarning className="w-3.5 h-3.5 text-rose-400" />
            <span>{copy.autopsy}</span>
          </button>

          <button
            type="button"
            data-testid="tab-ask-buildcheck"
            onClick={() => setForensicTab("ask")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              forensicTab === "ask"
                ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#84A7FF]" />
            <span>{copy.askTitle}</span>
          </button>

          {report.chain?.deep?.devHistory && (
            <button
              type="button"
              onClick={() => setForensicTab("dev")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                forensicTab === "dev"
                  ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                  : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{copy.devhistory}</span>
              {devBurnsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]">
                  {devBurnsCount}B
                </span>
              )}
            </button>
          )}

          {(report.browser.stops.length > 0 || (report.browser.navigationLog?.length ?? 0) > 0) && (
            <button
              type="button"
              onClick={() => setForensicTab("browser")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                forensicTab === "browser"
                  ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                  : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{copy.browser}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setForensicTab("telemetry")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              forensicTab === "telemetry"
                ? "bg-[#2934FF]/22 text-white border border-[#2934FF]/50"
                : "text-slate-400 hover:text-white border border-transparent hover:bg-white/[0.04]"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{bt("GitHub Code & Tech Logs")}</span>
          </button>
        </div>

        {/* Tab Contents */}
        {forensicTab === "mindshare" && (
          <MindsharePulsePanel
            social={report.social}
            symbol={tokenSymbol}
            onScanMindshare={handleScanMindshare}
            isScanningMindshare={isScanningMindshare}
            scanError={mindshareScanError}
          />
        )}

        {forensicTab === "robinhood" && (
          <div className="p-5">
            <RobinhoodAuditCard
              robinhood={report.robinhood || report.chain?.robinhood}
              evmSecurity={report.chain?.evmSecurity}
              tokenSymbol={report.chain?.tokenReport?.symbol || tokenSymbol}
              tokenName={report.chain?.tokenReport?.name}
              address={report.chain?.mintAddress || report.target.mintAddress}
            />
          </div>
        )}

        {forensicTab === "holders" && report.chain?.deep?.holders && (
          <div className="p-5">
            <SniperCabalGraph
              mintAddress={report.chain.mintAddress}
              symbol={tokenSymbol}
              networkName={report.chain.networkName}
              holders={report.chain.deep.holders}
              onOpenWalletsToWatch={() => setForensicTab("wallets")}
            />
          </div>
        )}

        {forensicTab === "wallets" && report.chain?.deep?.holders && (
          <div className="p-5">
            <WalletsToWatchPanel
              mintAddress={report.chain.mintAddress}
              symbol={tokenSymbol}
              networkName={report.chain.networkName}
              chainFamily={report.chain.chainFamily}
              holders={report.chain.deep.holders}
              devAddress={report.chain.deep.devHistory?.devAddress}
            />
          </div>
        )}

        {forensicTab === "dev" && report.chain?.deep?.devHistory && (
          <div className="p-5">
            <DevHistoryPanel
              devHistory={report.chain.deep.devHistory}
              symbol={tokenSymbol}
              chainKey={
                (report.chain.deep.holders?.walletsToWatch?.[0]?.chainKey as
                  | WatchWalletChain
                  | undefined) ||
                (report.chain.evmSecurity?.chainKey as WatchWalletChain | undefined) ||
                (report.chain.mintAddress.startsWith("0x") ? "robinhood" : "solana")
              }
              tokenAddress={report.chain.mintAddress}
            />
          </div>
        )}

        {forensicTab === "browser" && (
          <div className="divide-y divide-white/10">
            <BrowserInvestigationLog browser={report.browser} />
            {activeFrame && (
              <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {renderBrowserStageCard("lg:col-span-7")}
                {renderAgentFeedCard("lg:col-span-5")}
              </div>
            )}
          </div>
        )}

        {forensicTab === "autopsy" && (
          <div className="p-5">
            <RugAutopsyPanel report={report} />
          </div>
        )}

        {forensicTab === "ask" && (
          <div className="p-5">
            <AskBuildCheckPanel report={report} veniceApiKey={veniceApiKey} />
          </div>
        )}

        {forensicTab === "proof" && (
          <div className="divide-y divide-white/[0.06]">
            {/* Claims vs Receipts Tracker */}
            <ClaimsReceiptsPanel
              report={report}
              onMonitorProject={() => {
                const params = new URLSearchParams();
                if (tokenSymbol) params.set("label", tokenSymbol);
                const ca =
                  report.chain?.mintAddress ||
                  report.target.contractAddress ||
                  report.target.mintAddress;
                if (ca) params.set("ca", ca);
                const chainKey =
                  report.chain?.evmSecurity?.chainKey ||
                  (ca?.startsWith("0x") ? "robinhood" : "solana");
                params.set("chain", chainKey);
                const web =
                  report.browser?.stops?.[0]?.url ||
                  report.chain?.deep?.metadata?.websites?.[0] ||
                  "";
                if (web) params.set("web", web);
                if (report.github?.fullName) params.set("repo", report.github.fullName);
                params.set("report", report.id);
                window.location.href = `/watchdog?${params.toString()}`;
              }}
            />

            {/* Verified Signals & Red Flags */}
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]">
              <div className="p-5 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{copy.proof}</span>
                </h4>
                {report.verifiedSignals.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    {copy.noProof}
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {report.verifiedSignals.map((sig, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-emerald-400 mt-0.5">•</span>
                        <span><BuildEvidence text={sig} /></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="p-5 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-rose-300 inline-flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <span>{copy.flags}</span>
                </h4>
                {report.keyRedFlags.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    {copy.noFlag}
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {report.keyRedFlags.map((flag, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-rose-400 mt-0.5">•</span>
                        <span><BuildEvidence text={flag} /></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Tech Architecture & Codebase Forensics */}
            {report.github && report.github.exists && (
              <div className="p-5 space-y-3 border-t border-white/[0.06]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-[#84A7FF]" />
                    <span className="text-sm font-semibold text-white">{bt("Tech Architecture & Open Source Codebase")}</span>
                  </div>
                  <a
                    href={report.github.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 text-xs text-[#93C5FD] hover:text-white font-mono transition-colors"
                  >
                    <span>{report.github.fullName}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
                  <div className="p-3 rounded-lg bg-[#080A0F] border border-white/[0.07] space-y-1">
                    <div className="text-slate-400 text-[11px]">{bt("Primary Languages")}</div>
                    <div className="text-white font-semibold truncate">
                      {report.github.topLanguages.join(", ") || bt("N/A")}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#080A0F] border border-white/[0.07] space-y-1">
                    <div className="text-slate-400 text-[11px]">{bt("Recent Commits")}</div>
                    <div className="text-white font-semibold">
                      {report.github.recentCommitCount} commits
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#080A0F] border border-white/[0.07] space-y-1">
                    <div className="text-slate-400 text-[11px]">{bt("Burst Ratio (Rushed)")}</div>
                    <div
                      className={`font-semibold ${
                        report.github.burstCommitRatio > 0.6
                          ? "text-amber-300"
                          : "text-emerald-300"
                      }`}
                    >
                      {Math.round(report.github.burstCommitRatio * 100)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#080A0F] border border-white/[0.07] space-y-1">
                    <div className="text-slate-400 text-[11px]">{bt("Repo Age & Stars")}</div>
                    <div className="text-white font-semibold">
                      {report.github.ageDays ?? bt("N/A")}{bt("d · ")}{report.github.stars}★
                    </div>
                  </div>
                </div>

                {report.github.topLevelFiles.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#080A0F] border border-white/[0.07] text-xs font-mono space-y-1">
                    <div className="text-slate-400 text-[11px]">{bt("Key Tech Manifests & Files")}</div>
                    <div className="text-slate-200 flex flex-wrap gap-1.5 pt-0.5">
                      {report.github.topLevelFiles.map((file) => (
                        <span
                          key={file}
                          className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[11px] text-slate-300"
                        >
                          {file}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {report.github.leanAudit?.detected && (
                  <div
                    data-testid="lean4-audit-card"
                    className={`p-3.5 rounded-lg border text-xs font-mono space-y-2.5 ${
                      report.github.leanAudit.status === "ZERO_SORRY_PROVED"
                        ? "bg-emerald-500/[0.06] border-emerald-500/35"
                        : report.github.leanAudit.status === "CUSTOM_AXIOM_BYPASS"
                          ? "bg-rose-500/[0.07] border-rose-500/35"
                          : "bg-amber-500/[0.06] border-amber-500/35"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-300" />
                        <span className="text-white font-semibold font-sans text-xs">{bt("Lean 4 Formal Verification Audit")}</span>
                        {report.github.leanAudit.toolchain && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-slate-300">
                            {report.github.leanAudit.toolchain}
                          </span>
                        )}
                        {report.github.leanAudit.aristotleAudit?.verified && (
                          <span
                            data-testid="aristotle-verified-badge"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-bold text-cyan-200"
                          >
                            {bt("Harmonic Aristotle Verified")} ·{" "}
                            {report.github.leanAudit.aristotleAudit.verifiedModuleCount}/
                            {report.github.leanAudit.aristotleAudit.moduleCount} (
                            {report.github.leanAudit.aristotleAudit.totalProvedProperties}{" "}
                            {bt("Proved")})
                          </span>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                          report.github.leanAudit.status === "ZERO_SORRY_PROVED"
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                            : report.github.leanAudit.status === "CUSTOM_AXIOM_BYPASS"
                              ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                        }`}
                      >
                        {report.github.leanAudit.status === "ZERO_SORRY_PROVED"
                          ? bt("ZERO-SORRY PROVED")
                          : report.github.leanAudit.status === "CUSTOM_AXIOM_BYPASS"
                            ? bt("CUSTOM AXIOM BYPASS")
                            : report.github.leanAudit.status === "INCOMPLETE_PROOFS"
                              ? bt("INCOMPLETE (SORRY FOUND)")
                              : bt("SCAFFOLD ONLY")}
                      </span>
                    </div>

                    <p className="font-sans text-xs text-slate-200 leading-relaxed">
                      <BuildEvidence text={report.github.leanAudit.summary} />
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="p-2 rounded bg-[#080A0F]/90 border border-white/[0.06]">
                        <div className="text-slate-400 text-[10px]">{bt("Theorems / Lemmas")}</div>
                        <div className="text-white font-semibold tabular-nums">
                          {report.github.leanAudit.theoremCount + report.github.leanAudit.lemmaCount}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-[#080A0F]/90 border border-white/[0.06]">
                        <div className="text-slate-400 text-[10px]">sorry / admit</div>
                        <div
                          className={`font-semibold tabular-nums ${
                            report.github.leanAudit.sorryCount + report.github.leanAudit.admitCount === 0
                              ? "text-emerald-300"
                              : "text-amber-300"
                          }`}
                        >
                          {report.github.leanAudit.sorryCount + report.github.leanAudit.admitCount}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-[#080A0F]/90 border border-white/[0.06]">
                        <div className="text-slate-400 text-[10px]">{bt("Custom Axioms")}</div>
                        <div
                          className={`font-semibold tabular-nums ${
                            report.github.leanAudit.customAxiomCount === 0
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }`}
                        >
                          {report.github.leanAudit.customAxiomCount}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-[#080A0F]/90 border border-white/[0.06]">
                        <div className="text-slate-400 text-[10px]">{bt("Lean CI Workflow")}</div>
                        <div
                          className={`font-semibold ${
                            report.github.leanAudit.hasLeanCiWorkflow
                              ? "text-emerald-300"
                              : "text-slate-300"
                          }`}
                        >
                          {report.github.leanAudit.hasLeanCiWorkflow ? bt("Detected") : bt("Not found")}
                        </div>
                      </div>
                    </div>

                    {report.github.leanAudit.solanaLinkage.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] text-slate-400 uppercase">{bt("Linkage:")}</span>
                        {report.github.leanAudit.solanaLinkage.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 text-[10px] text-[#93C5FD]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {report.github.leanAudit.aristotleAudit?.detected && (
                      <div className="p-2.5 rounded-lg bg-cyan-500/[0.06] border border-cyan-400/25 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-cyan-200 font-semibold">
                            {bt("Harmonic Aristotle Rust Kernels")}
                          </span>
                          <span className="text-slate-300">
                            {report.github.leanAudit.aristotleAudit.verifiedModuleCount}/
                            {report.github.leanAudit.aristotleAudit.moduleCount} ·{" "}
                            <span className="text-emerald-300">
                              {report.github.leanAudit.aristotleAudit.totalProvedProperties}{" "}
                              {bt("Proved")}
                            </span>
                            {" · "}
                            <span
                              className={
                                report.github.leanAudit.aristotleAudit.totalRefutedProperties === 0
                                  ? "text-emerald-300"
                                  : "text-rose-300"
                              }
                            >
                              {report.github.leanAudit.aristotleAudit.totalRefutedProperties}{" "}
                              {bt("Refuted")}
                            </span>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {report.github.leanAudit.aristotleAudit.modules.map((mod) => (
                            <a
                              key={mod.projectUrl}
                              href={mod.projectUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] transition-colors ${
                                mod.verified
                                  ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-200 hover:border-emerald-400"
                                  : "bg-amber-500/10 border-amber-500/35 text-amber-200 hover:border-amber-400"
                              }`}
                            >
                              <span>{mod.name}</span>
                              <span className="text-slate-300">
                                {mod.provedCount} {bt("Proved")}
                                {mod.refutedCount > 0 ? ` / ${mod.refutedCount} ${bt("Refuted")}` : ""}
                              </span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {(report.github.leanAudit.hygieneWarnings?.length ?? 0) > 0 && (
                      <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 space-y-1">
                        {report.github.leanAudit.hygieneWarnings!.map((w, idx) => (
                          <div key={idx}>{w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Inspected Browser XHR API Payloads */}
            {(report.browser.inspectedApiPayloads?.length ||
              (report.browser.pageErrorsCount ?? 0) > 0) && (
              <div className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#93C5FD]">{bt("Inspected Site XHR / JSON Payloads (")}{report.browser.inspectedApiPayloads?.length || 0})
                  </span>
                  {(report.browser.pageErrorsCount ?? 0) > 0 && (
                    <span className="px-2 py-0.5 rounded border border-rose-500/35 bg-rose-500/15 font-mono text-[11px] text-rose-300">
                      {report.browser.pageErrorsCount}{bt(" Browser Console Errors")}</span>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                  {(report.browser.inspectedApiPayloads || []).slice(0, 6).map((p, i) => (
                    <div
                      key={`${p.url}-${i}`}
                      className="p-3 rounded-lg border border-white/[0.07] bg-[#080A0F] space-y-1.5 overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 text-slate-300">
                        <span className="truncate">{p.url}</span>
                        <span className="text-emerald-400 shrink-0 tabular-nums">
                          HTTP {p.status}
                        </span>
                      </div>
                      <pre className="text-[11px] text-slate-400 whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                        {p.jsonExcerpt}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {forensicTab === "telemetry" && (
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono text-slate-300">
            {report.visionSummary && (
              <div className="md:col-span-2 p-4 rounded-xl bg-[#080A0F] border border-white/[0.07] space-y-1.5">
                <div className="text-[#93C5FD] uppercase">{bt("Venice Vision UI Audit (")}{report.modelsUsed[0]})
                </div>
                <p className="font-sans text-sm text-slate-200 leading-relaxed">
                  <BuildEvidence text={report.visionSummary} />
                </p>
              </div>
            )}

            {report.github && (
              <div className="p-4 rounded-xl bg-[#080A0F] border border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#93C5FD]">{bt("GITHUB FORENSICS")}</span>
                  <a
                    href={report.github.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    <span>{copy.repo}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div>{bt("Repo: ")}{report.github.fullName}</div>
                <div>{bt("Fork: ")}{report.github.isFork ? bt(`Yes (${report.github.forkParent})`) : bt("No")}{bt(" · Age: ")}{report.github.ageDays ?? bt("N/A")}d
                </div>
                <div>{bt("Commits (sampled): ")}{report.github.recentCommitCount}{bt(" · Burst ratio:")}{" "}
                  {Math.round(report.github.burstCommitRatio * 100)}%
                </div>
                <div>{bt("Languages: ")}{report.github.topLanguages.join(", ") || bt("N/A")}
                </div>
                <div className="text-slate-400 break-all">{bt("Files: ")}{report.github.topLevelFiles.join(", ") || bt("None")}
                </div>
              </div>
            )}

            {report.chain && (
              <div className="p-4 rounded-xl bg-[#080A0F] border border-white/[0.07] space-y-2">
                <div className="text-[#93C5FD]">
                  {report.chain.chainFamily === "evm" || report.chain.mintAddress.startsWith("0x")
                    ? (report.chain.networkName || "EVM").toUpperCase()
                    : "SOLANA"}{" "}{bt("ON-CHAIN CONTRACT & DEX")}</div>
                <div className="break-all">
                  {report.chain.chainFamily === "evm" || report.chain.mintAddress.startsWith("0x")
                    ? bt("Contract")
                    : bt("Mint")}
                  : {report.chain.mintAddress}
                </div>
                {contractSource && <div>{sourceLink ? <a href={sourceLink} target="_blank" rel="noopener noreferrer" className="text-blue-300 underline">{contractSource}</a> : contractSource}</div>}
                {report.chain.tokenReport && (
                  <>
                    <div>{bt("Program: ")}{report.chain.tokenReport.tokenProgram}{bt(" · Symbol:")}{" "}
                      {report.chain.tokenReport.symbol || bt("N/A")}
                    </div>
                    {report.chain.chainFamily !== "evm" && !report.chain.mintAddress.startsWith("0x") && (
                      <div>{bt("MintAuth: ")}{report.chain.tokenReport.mintAuthority || bt("Revoked")}{bt(" · FreezeAuth: ")}{report.chain.tokenReport.freezeAuthority || bt("Revoked")}
                      </div>
                    )}
                    {report.chain.tokenReport.isToken2022 && (
                      <section className="my-3 rounded-lg border border-slate-700 p-3">
                        <h4 className="mb-2 font-semibold text-white">{bt("Token-2022 transfer controls")}</h4>
                        {report.chain.tokenReport.permanentDelegate && <div className="mb-2">
                          <p>{bt("The permanent delegate can transfer or burn tokens from any account for this mint.")}</p>
                          <a className="break-all font-mono text-blue-300 underline" target="_blank" rel="noreferrer"
                            href={`https://explorer.solana.com/address/${encodeURIComponent(report.chain.tokenReport.permanentDelegate)}`}>
                            {report.chain.tokenReport.permanentDelegate}
                          </a>
                        </div>}
                        {report.chain.tokenReport.transferHookProgramId && <div className="mb-2">
                          <p>{bt("Token transfers invoke this program, which can require additional checks or reject a transfer.")}</p>
                          <a className="break-all font-mono text-blue-300 underline" target="_blank" rel="noreferrer"
                            href={`https://explorer.solana.com/address/${encodeURIComponent(report.chain.tokenReport.transferHookProgramId)}`}>
                            {report.chain.tokenReport.transferHookProgramId}
                          </a>
                        </div>}
                        {!report.chain.tokenReport.permanentDelegate && !report.chain.tokenReport.transferHookProgramId &&
                          <p>{bt("This scan found no active permanent delegate or transfer hook.")}</p>}
                        <a className="text-blue-300 underline" target="_blank" rel="noreferrer"
                          href={`https://explorer.solana.com/address/${encodeURIComponent(report.chain.tokenReport.mintAddress)}`}>
                          {bt("View mint account evidence")}
                        </a>
                      </section>
                    )}
                    <div>
                      {holderMetricText(report.chain.tokenReport)} · {holderMetricText(report.chain.tokenReport, 10)}
                      <br /><BuildEvidence text={holderMetric(report.chain.tokenReport).detail} />
                      {report.chain.tokenReport.holderSnapshot && (
                        <>
                          <br />{report.chain.tokenReport.holderSnapshot.sampledAccounts}{bt(" token accounts sampled")}{" · "}{report.chain.tokenReport.holderSnapshot.block != null ? bt(`RPC block ${report.chain.tokenReport.holderSnapshot.block}`)
                            : report.chain.tokenReport.holderSnapshot.source === "indexer" ? bt("Indexer, slot unavailable")
                            : `RPC${report.chain.tokenReport.holderSnapshot.slot === null ? ", slot unavailable" : " slot " + report.chain.tokenReport.holderSnapshot.slot}`}
                          {report.chain.tokenReport.holderSnapshot.excluded.length > 0 && (
                            <details className="mt-2">
                              <summary className="cursor-pointer">{bt("Accounts excluded from holder ranks")}</summary>
                              <ul className="space-y-1 mt-2">{report.chain.tokenReport.holderSnapshot.excluded.map(row =>
                                <li key={row.address} className="break-all">{row.protocol ?? row.kind} · {formatHolderPercentage(row.pctOfSupply)} · {row.address}</li>)}</ul>
                            </details>
                          )}
                          {report.chain.tokenReport.holderSnapshot.sampledAccounts > 0 && (
                            <>{bt(" · Before exclusions, top 5 accounts held ")}{formatHolderPercentage(report.chain.tokenReport.holderSnapshot.rawTop5Pct)}
                              {bt(" and top 10 held ")}{formatHolderPercentage(report.chain.tokenReport.holderSnapshot.rawTop10Pct)}{bt(" of total supply.")}</>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
                {report.chain.dexPair && (
                  <div>
                    DEX ({report.chain.dexPair.dexId}{bt("): Liq $")}{report.chain.dexPair.liquidityUsd.toLocaleString(locale)} · FDV{" "}
                    {report.chain.dexPair.fdv
                      ? `$${report.chain.dexPair.fdv.toLocaleString(locale)}`
                      : bt("N/A")}
                  </div>
                )}
              </div>
            )}

            {report.domain && (
              <div className="p-4 rounded-xl bg-[#080A0F] border border-white/[0.07] space-y-2">
                <div className="text-[#93C5FD]">{bt("DOMAIN & BROWSER ENGINE")}</div>
                <div>{bt("Host: ")}{report.domain.hostname}</div>
                <div>{bt("Status: ")}{bt(report.domain.domainEval.status)}{bt(" · Risk Score:")}{" "}
                  {report.domain.domainEval.riskScore}/100
                </div>
                <div>{bt("RDAP Registration: ")}{report.domain.rdapCreatedAt || bt("Unavailable")}{" "}
                  {report.domain.domainAgeDays !== null
                    ? `(${report.domain.domainAgeDays}d)`
                    : ""}
                </div>
                <div>{bt("Runner: ")}{report.browser.executableLabel}{bt(" · Total XHR:")}{" "}
                  {report.browser.totalXhrObserved}{bt(" · Errors:")}{" "}
                  {report.browser.pageErrorsCount ?? 0}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <ClickSpark sparkColor="#60A5FA" sparkRadius={24} sparkCount={8} sparkSize={9}>
      <div className="solshield-subpage relative min-h-screen bg-[#07080D] text-[#F8F8FA] selection:bg-[#2934FF] selection:text-white overflow-x-hidden">
        {/* Subtle Backdrop DotGrid — isolated behind opaque panels */}
        <div className="pointer-events-none fixed inset-0 z-0 opacity-40">
          <InteractiveDotGrid />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 -top-40 h-[460px] z-0"
          style={{
            background:
              "radial-gradient(62% 56% at 50% 0%, rgba(41, 52, 255, 0.2) 0%, rgba(79, 70, 229, 0.06) 48%, rgba(7, 8, 13, 0) 100%)",
          }}
        />

        {/* Sticky Top Bar (with inline compact re-search when results are loaded) */}
        <header className="border-b border-white/[0.08] bg-[#0A0C12]/92 backdrop-blur-xl sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 shrink-0">
              <Magnet padding={20} magnetStrength={4.5}>
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden lg:inline">SolShield</span>
                </Link>
              </Magnet>
              <span className="text-white/20 hidden sm:inline">/</span>
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/logo.png?v=2"
                  alt={bt("SolShield Logo")}
                  className="w-7 h-7 rounded-md border border-white/15 shrink-0"
                />
                <span className="font-semibold tracking-tight text-sm sm:text-base truncate">
                  BuildCheck
                </span>
              </div>
              <Link
                href="/wallet-detox"
                className={`${showCompactHeaderSearch ? "hidden 2xl:inline-flex" : "hidden xl:inline-flex"} items-center px-2.5 py-1 rounded-md text-xs text-emerald-300/90 hover:text-white border border-emerald-500/25 hover:border-emerald-400/50 bg-emerald-500/[0.06] transition-colors`}
              >
                Wallet Detox
              </Link>
              <Link
                href="/dev-lineage"
                className={`${showCompactHeaderSearch ? "hidden 2xl:inline-flex" : "hidden xl:inline-flex"} items-center px-2.5 py-1 rounded-md text-xs text-purple-300/90 hover:text-white border border-purple-500/25 hover:border-purple-400/50 bg-purple-500/[0.06] transition-colors`}
              >
                Dev Lineage
              </Link>
              <Link
                href="/wallets"
                className={`${showCompactHeaderSearch ? "hidden 2xl:inline-flex" : "hidden xl:inline-flex"} items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-[#BFD0FF] hover:text-white border border-[#2934FF]/35 hover:border-[#2934FF]/60 bg-[#2934FF]/12 transition-colors`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{copy.watchlist}{watchedCount > 0 ? ` (${watchedCount})` : ""}</span>
              </Link>
            </div>

            {/* Inline Header Search Bar (visible after scan so cockpit stays at top) */}
            {showCompactHeaderSearch && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCheck();
                }}
                className="hidden md:flex flex-1 min-w-[14rem] max-w-md items-center gap-1.5 bg-[#07080D] border border-white/[0.1] focus-within:border-[#2934FF]/70 rounded-lg px-2.5 py-1.5"
              >
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={copy.placeholder}
                  className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none min-w-0"
                />
                <button
                  type="submit"
                  disabled={isRunning || !input.trim()}
                  title={`${copy.run} · Venice AI`}
                  className="px-2.5 py-1 rounded bg-[#2934FF] hover:bg-[#1E28E6] text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-40"
                >
                  {copy.scan} · Venice AI
                </button>
              </form>
            )}

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEnableBrowser((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  browserLive
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    : "border-white/12 bg-white/5 text-slate-300"
                }`}
                title={enableBrowser && !browserLive ? bt("The live browser is unavailable. Scans read each site's HTML.") : copy.toggle}
                aria-pressed={enableBrowser}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    browserLive ? "bg-emerald-400" : "bg-slate-500"
                  }`}
                />
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {browserLive ? copy.browserOn : enableBrowser ? bt("HTML only") : copy.apiOnly}
                </span>
              </button>

              <Link
                href="/buildcheck/feed"
                className={`${showCompactHeaderSearch ? "hidden xl:inline-flex" : "hidden lg:inline-flex"} items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-slate-300 hover:text-white transition-colors whitespace-nowrap`}
              >
                <Layers className="w-3.5 h-3.5 text-[#84A7FF]" />
                <span>{copy.feed}</span>
              </Link>
              <Link
                href="/buildcheck/pulse"
                className={`${showCompactHeaderSearch ? "hidden xl:inline-flex" : "hidden lg:inline-flex"} items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-slate-300 hover:text-white transition-colors whitespace-nowrap`}
              >
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                <span>Pulse</span>
              </Link>
              <Link
                href="/buildcheck/deployers"
                className="hidden 2xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-slate-300 hover:text-white transition-colors whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5 text-[#84A7FF]" />
                <span>{copy.deployers}</span>
              </Link>

              <button
                type="button"
                onClick={() => setShowKeyInput((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  veniceApiKey.trim()
                    ? "border-[#2934FF]/60 bg-[#2934FF]/20 text-white"
                    : "border-white/12 bg-white/5 text-slate-300 hover:border-white/25"
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">
                  {veniceApiKey.trim() ? copy.keyActive : "BYOK"}
                </span>
                <span className="hidden sm:inline">
                  {veniceApiKey.trim() ? copy.keyActive : "Venice BYOK"}
                </span>
              </button>

              <ThemeToggleButton />
            </div>
          </div>

          {showKeyInput && (
            <div className="border-t border-white/10 bg-[#0D1017] px-4 sm:px-6 py-3 rb-fade-up">
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <p className="text-xs text-slate-300">{bt("Optional BYOK Venice API key (stored only in browser")}{" "}
                  <code className="font-mono text-[#93C5FD]">sessionStorage</code>{bt("). Enables live")}{" "}
                  <code className="font-mono text-[#93C5FD]">
                    qwen-3-8-27b
                  </code>{" "}{bt("screenshot vision +")}{" "}
                  <code className="font-mono text-[#93C5FD]">deepseek-v4-1-flash</code>{" "}{bt("zero-retention reasoning.")}</p>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="password"
                    value={veniceApiKey}
                    onChange={(e) => handleSaveKey(e.target.value)}
                    placeholder="vn_..."
                    className="w-56 px-3 py-1.5 rounded-md text-xs font-mono bg-[#07080D] border border-white/15 text-white focus:outline-none focus:border-[#2934FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyInput(false)}
                    className="px-3 py-1.5 rounded-md text-xs bg-white/10 hover:bg-white/15 text-white cursor-pointer"
                  >
                    {copy.done}
                  </button>
                </div>
              </div>
            </div>
          )}
        </header>

        <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          {/* Mobile Search Strip when Result View is Active */}
          {showCompactHeaderSearch && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runCheck();
              }}
              className="flex md:hidden items-center gap-2 p-1.5 rounded-xl bg-[#0D1017] border border-white/[0.1]"
            >
              <Search className="w-4 h-4 text-slate-400 ml-2 shrink-0" />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={copy.placeholder}
                className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none min-w-0"
              />
              <button
                type="submit"
                disabled={isRunning || !input.trim()}
                className="px-3 py-2 rounded-lg bg-[#2934FF] text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {copy.scan}
              </button>
            </form>
          )}

          {/* MODE 1 & 2 HERO + SEARCH STAGE (Shown on Idle or Live Streaming) */}
          {(!report || isRunning) && (
            <section className="space-y-5 pt-2">
              <div className="max-w-3xl space-y-3">
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-[#93C5FD]">
                  <CobaltSphere3D className="w-4 h-4 shrink-0" />
                  <DecryptedText
                    text={copy.label}
                    speed={24}
                    maxIterations={10}
                    animateOn="both"
                    className="tracking-wider font-semibold"
                  />
                  <span className="text-white/25">·</span>
                  <ShinyText
                    text={
                      guestChecksUsed === 0
                        ? copy.guest
                        : `${copy.session} · ${guestChecksUsed}`
                    }
                    speedSec={4}
                  />
                </div>

                <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.12] text-white">
                  <BlurText text={copy.hero1} delay={18} />{" "}
                  <BlurText
                    text={copy.hero2}
                    delay={28}
                    className="text-[#84A7FF] drop-shadow-[0_0_24px_rgba(41,52,255,0.35)]"
                  />
                </h1>

                <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-[65ch]">
                  {copy.heroNote}
                </p>
              </div>

              <StarBorder
                active={isRunning}
                speed={isRunning ? "2.1s" : "6.5s"}
                color={isRunning ? "#60A5FA" : "#2934FF"}
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runCheck();
                  }}
                  className="bg-[#0D1017] p-2 flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <div className="relative flex-1 flex items-center min-w-0">
                    <Search className="w-4 h-4 text-slate-400 ml-3 shrink-0" />
                    <input
                      type="text"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={copy.placeholder}
                      className="w-full px-3 py-3 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none min-w-0"
                    />
                  </div>
                  <Magnet padding={28} magnetStrength={5}>
                    <button
                      type="submit"
                      disabled={isRunning || !input.trim()}
                      aria-label={`${copy.run} · Venice AI`}
                      className="px-5 py-2.5 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] disabled:opacity-45 disabled:cursor-not-allowed text-white transition-all inline-flex items-center justify-center gap-2.5 shrink-0 cursor-pointer shadow-[0_0_24px_rgba(41,52,255,0.4)]"
                    >
                      {isRunning ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span className="flex flex-col items-start leading-tight text-left">
                            <span className="text-sm font-semibold">{copy.running}</span>
                            <span className="text-[10px] font-mono font-medium text-blue-100/80 tracking-wide">
                              {copy.powered}
                            </span>
                          </span>
                        </>
                      ) : (
                        <>
                          <Activity className="w-4 h-4 shrink-0" />
                          <span className="flex flex-col items-start leading-tight text-left">
                            <span className="text-sm font-semibold">{copy.run}</span>
                            <span className="text-[10px] font-mono font-medium text-blue-100/80 tracking-wide">
                              {copy.powered}
                            </span>
                          </span>
                        </>
                      )}
                    </button>
                  </Magnet>
                </form>
              </StarBorder>
            </section>
          )}

          {errorMsg && (
            <div className="p-4 rounded-xl border border-red-500/40 bg-[#1B0D11] text-red-200 text-sm flex items-start gap-2.5 rb-fade-up">
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span><BuildEvidence text={errorMsg} /></span>
            </div>
          )}

          {/* MODE 1 IDLE LANDING CAPABILITIES (Replaces giant empty Waiting box) */}
          {!isRunning && !report && (
            <Link href="/buildcheck/compare?example=shield" className="inline-flex items-center gap-1 text-sm text-blue-300 hover:underline">
              {copy.compare} <ExternalLink size={14}/>
            </Link>
          )}
          {!isRunning && !report && (
            <section className="rounded-xl border border-white/[0.08] bg-[#0D1017] divide-y md:divide-y-0 md:divide-x divide-white/[0.07] grid grid-cols-1 md:grid-cols-3">
              <div className="p-5 space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-[#93C5FD]">
                  <Network className="w-4 h-4" />
                  <span>{copy.feature1}</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {copy.desc1}
                </p>
              </div>
              <div className="p-5 space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-300">
                  <Monitor className="w-4 h-4" />
                  <span>{copy.feature2}</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {copy.desc2}
                </p>
              </div>
              <div className="p-5 space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-amber-300">
                  <Layers className="w-4 h-4" />
                  <span>{copy.feature3}</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {copy.desc3}
                </p>
              </div>
            </section>
          )}

          {/* RECENTLY SCANNED TOKENS (Real Audits Only — Zero Dummy Presets) */}
          {!isRunning && !report && recentTokens.length > 0 && (
            <AuditLedgerSection
              tokens={recentTokens}
              onOpenPermalink={(reportId, fallbackTarget) =>
                void loadPermalinkReport(reportId, fallbackTarget)
              }
              onRunAudit={(mintAddress) => void runCheck(mintAddress)}
              onRefresh={() => void loadRecentScannedTokens()}
              onClearLocal={() => {
                clearLocalScannedTokens();
                void loadRecentScannedTokens();
              }}
            />
          )}

          {/* MODE 2 LIVE STREAMING OBSERVATION STAGE */}
          {isRunning && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start rb-fade-up">
              {renderBrowserStageCard("lg:col-span-7")}
              {renderAgentFeedCard("lg:col-span-5")}
            </section>
          )}

          {/* MODE 3 RESULT COCKPIT */}
          {report && !isRunning && (
            <div className="space-y-5 rb-fade-up">
              {/* Executive Identity + Verdict Cockpit */}
              <SpotlightCard
                spotlightColor={
                  report.verdict === "VERIFIED_BUILD"
                    ? "rgba(16, 185, 129, 0.12)"
                    : report.verdict === "UNPROVEN_HYPE"
                      ? "rgba(245, 158, 11, 0.12)"
                      : "rgba(239, 68, 68, 0.14)"
                }
                className="rounded-xl border border-white/[0.09] bg-[#0D1017] overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.45)]"
              >
                <div className="divide-y divide-white/[0.07]">
                  {/* Token Identity Strip (if Solana Mint) */}
                  {isTokenReport && report.chain && (
                    <div className="px-5 py-4 bg-[#090B10] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <TokenAvatar imageUrl={tokenMeta?.imageUrl} symbol={tokenSymbol} />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base sm:text-lg font-semibold text-white truncate">
                              {tokenName}
                            </h2>
                            <span className="font-mono text-xs font-semibold text-[#84A7FF]">
                              ${tokenSymbol}
                            </span>
                            {tokenMeta?.launchpad && (
                              <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono text-[10px] text-slate-300">
                                {tokenMeta.launchpad}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => void handleCopyCa(report.chain!.mintAddress)}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#07080D] border border-white/[0.08] hover:border-white/25 font-mono text-[11px] text-slate-300 cursor-pointer transition-colors"
                              title={copy.copyAddress}
                            >
                              <span>
                                {report.chain.mintAddress.slice(0, 6)}...
                                {report.chain.mintAddress.slice(-5)}
                              </span>
                              {copiedCa ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3 text-slate-500" />
                              )}
                            </button>

                            {historyAvailable && (
                              <Link href={"/buildcheck/history?report=" + encodeURIComponent(report.id)}
                                className="text-blue-300 underline underline-offset-2">
                                {copy.history}
                              </Link>
                            )}

                            {report.shareable !== false && report.chain.tokenReport && (
                              <Link href={"/buildcheck/compare?to=" + encodeURIComponent(report.id) +
                                (previousHolderScan ? "&from=" + encodeURIComponent(previousHolderScan) : "")}
                                className="text-blue-300 underline underline-offset-2">
                                {copy.compareHist}
                              </Link>
                            )}
                            {websiteLink && (
                              <a
                                href={websiteLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
                              >
                                <Globe className="w-3 h-3 text-[#84A7FF]" />
                                <span>{copy.website}</span>
                              </a>
                            )}
                            {twitterLink && (
                              <a
                                href={twitterLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
                              >
                                <ExternalLink className="w-3 h-3 text-[#84A7FF]" />
                                <span>X</span>
                              </a>
                            )}
                            <a
                              href={
                                report.chain.chainFamily === "evm" || report.chain.mintAddress.startsWith("0x")
                                  ? (report.robinhood?.blockscoutUrl || `https://etherscan.io/token/${report.chain.mintAddress}`)
                                  : `https://solscan.io/token/${report.chain.mintAddress}`
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
                            >
                              <ExternalLink className="w-3 h-3 text-[#84A7FF]" />
                              <span>
                                {report.chain.chainFamily === "evm" || report.chain.mintAddress.startsWith("0x")
                                  ? (report.chain.networkName?.includes("Robinhood") ? "Blockscout" : bt("Explorer"))
                                  : "Solscan"}
                              </span>
                            </a>
                          </div>
                        </div>
                      </div>

                      {tokenMarket && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-5 text-xs shrink-0">
                          <div>
                            <div className="text-[11px] text-slate-400">{bt("Market Cap")}</div>
                            <div className="font-mono tabular-nums font-semibold text-white">
                              {formatCompactUsd(tokenMarket.marketCapUsd, locale)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">{bt("Price")}</div>
                            <div className="font-mono tabular-nums font-semibold text-white">
                              {formatCompactUsd(tokenMarket.priceUsd, locale)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">{bt("Liquidity")}</div>
                            <div className="font-mono tabular-nums font-semibold text-white">
                              {formatCompactUsd(tokenMarket.liquidityUsd, locale)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">{bt("24h Vol")}</div>
                            <div className="font-mono tabular-nums font-semibold text-white">
                              {formatCompactUsd(tokenMarket.volume24hUsd, locale)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">{bt("24h Change")}</div>
                            <div
                              className={`font-mono tabular-nums font-semibold ${
                                tokenMarket.priceChange24h === null
                                  ? "text-slate-300"
                                  : tokenMarket.priceChange24h >= 0
                                    ? "text-emerald-400"
                                    : "text-rose-400"
                              }`}
                            >
                              {tokenMarket.priceChange24h !== null
                                ? `${tokenMarket.priceChange24h >= 0 ? "+" : ""}${tokenMarket.priceChange24h.toFixed(1)}%`
                                : "—"}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Verdict Banner Strip */}
                  <TiltedCard rotateAmplitude={1.2} scaleOnHover={1.002} showGlare={true}>
                    <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                      <div className="space-y-2 max-w-2xl">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-xs font-mono uppercase tracking-wider border inline-flex items-center gap-1.5 ${verdictStyle.badge}`}
                          >
                            <verdictStyle.Icon className="w-3.5 h-3.5" />
                            <span>{bt(verdictStyle.label)}</span>
                          </span>
                          <span className="text-xs font-mono text-slate-400">
                            {report.inferenceMode === "venice-live-api"
                              ? `Venice AI · ${report.modelsUsed.join(" + ")}`
                              : bt("Deterministic Proof Engine")}
                          </span>
                          {report.cache?.hit && (
                            <span
                              title={bt(`Reused shared scan cached at ${report.cache.cachedAt}`)}
                              className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-emerald-500/12 border border-emerald-500/30 text-emerald-300"
                            >
                              {copy.cached}
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg sm:text-xl font-semibold text-white">
                          <BuildEvidence text={report.headline} />
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          <BuildEvidence text={featuredClaim ? claimSummary(featuredClaim) : report.executiveSummary} />
                        </p>
                        {featuredClaim && <div className="text-xs text-slate-400"><BuildEvidence text={featuredClaim.claim} /> · {bt(featuredClaim.status)} · {bt(featuredClaim.source?.label)}</div>}
                        {bannerWarnings.length > 0 && (
                          <ul className="space-y-1 text-xs sm:text-sm text-amber-200">
                            {bannerWarnings.map((warning) => (
                              <li key={warning} className="flex items-start gap-2">
                                <AlertTriangle aria-hidden="true" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                <span><BuildEvidence text={warning} /></span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {report.claimReceipt && <a className="text-xs text-blue-300 underline" target="_blank" rel="noopener noreferrer"
                          href={"https://solscan.io/tx/" + encodeURIComponent(report.claimReceipt.signature)}>{bt("View project-linked transaction · slot ")}{report.claimReceipt.slot}
                        </a>}
                        {evidenceSummary && (
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                            <span><strong>{copy.risk}</strong> {bt(evidenceSummary.tokenRiskLabel)}{evidenceSummary.tokenRiskReason ? ` · ${bt(evidenceSummary.tokenRiskReason)}` : ""}</span>
                            <span><strong>{copy.coverage}</strong> {evidenceSummary.observed}/4 · {bt(evidenceSummary.browserLabel)}</span>
                            {evidenceSummary.missing.length > 0 && (
                              <span className="basis-full text-slate-400">{copy.missing}: {evidenceSummary.missing.join(", ")}</span>
                            )}
                            {!report.evidenceVersion && (
                              <span className="basis-full text-slate-400">{copy.previous}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col lg:items-end gap-3 lg:shrink-0">
                        <span className="text-xs font-medium text-slate-300">{copy.integrity}</span>
                        <div className="flex items-baseline gap-1.5">
                          {buildScore === null ? (
                            <span className="text-lg font-semibold text-slate-200">{bt("Not scored")}</span>
                          ) : (
                            <>
                              <CountUp
                                to={buildScore}
                                durationMs={850}
                                className={`text-4xl sm:text-5xl font-mono tabular-nums font-bold ${verdictStyle.scoreText}`}
                              />
                              <span className="text-base font-mono text-slate-500">
                                / 100
                              </span>
                            </>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {report.social && (
                            <button
                              type="button"
                              data-testid="verdict-mindshare-cta"
                              onClick={() => {
                                setForensicTab("mindshare");
                                forensicPanelRef.current?.scrollIntoView({
                                  behavior: "smooth",
                                  block: "start",
                                });
                              }}
                              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#0284C7] to-[#2934FF] hover:brightness-110 border border-[#60A5FA]/55 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-[0_8px_22px_rgba(2,132,199,0.28)] cursor-pointer transition-all"
                            >
                              <Radio className="w-4 h-4 shrink-0" />
                              <span>{bt("X Mindshare (")}{report.social.mindshareScore}/100)
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleExportPng}
                            disabled={isExportingPng}
                            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {isExportingPng
                                ? bt("Rendering PNG...")
                                : bt("Download X Evidence Card")}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyShareLink}
                            disabled={report.shareable === false}
                            title={report.shareable === false ? bt("Private scan") : undefined}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/12 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {copiedShareLink ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>{bt("Link Copied")}</span>
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5" />
                                <span>{report.shareable === false ? bt("Private scan") : bt("Copy Share Link")}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => runCheck(report.target.rawInput, { forceRefresh: true })}
                            disabled={isRunning}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/12 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{copy.again}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyXPost}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/12 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {copiedSummary ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>{bt("Copied Summary")}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{bt("Copy X Verdict")}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </TiltedCard>

                  {/* Dual-Axis Forensic Profile + Deployer Track Record */}
                  <WarRoomDualAxisStrip report={report} />

                  {report.stakingUsage && (
                    <section aria-label={bt("Solana staking evidence")} className="border-y border-white/10 bg-[#0e1220] px-5 py-5 sm:px-7">
                      <p className="font-mono text-xs uppercase tracking-wider text-slate-400">{bt("Solana mainnet · Staking evidence")}</p>
                      <h3 className="mt-2 text-lg font-semibold text-white">{bt(stakingUsageLabel(report.stakingUsage))}</h3>
                      <p className="mt-1 text-sm text-slate-300"><BuildEvidence text={report.stakingUsage.detail} /></p>
                      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
                        <span>{bt("Transactions inspected · ")}{report.stakingUsage.inspected}</span>
                        {report.stakingUsage.checkedAt && <span>{bt("Checked · ")}{report.stakingUsage.checkedAt}</span>}
                        {report.stakingUsage.receipt?.amountRaw && (
                          <span>{bt("Amount deposited · ")}{stakingDepositAmount(report.stakingUsage.receipt, locale, { tokens: bt("tokens"), base: bt("base units") })}</span>
                        )}
                        {report.stakingUsage.receipt?.blockTime && (
                          <span>{bt("Deposit time · ")}{new Date(report.stakingUsage.receipt.blockTime * 1000).toLocaleString(locale, { timeZone: "UTC", timeZoneName: "short" })}</span>
                        )}
                        {report.stakingUsage.receipt?.sourceAccount && (
                          <a className="text-sky-300 underline" target="_blank" rel="noopener noreferrer"
                            href={"https://solscan.io/account/" + encodeURIComponent(report.stakingUsage.receipt.sourceAccount)}>{bt("Source token account")}</a>
                        )}
                        {report.stakingUsage.receipt?.vaultAccount && (
                          <a className="text-sky-300 underline" target="_blank" rel="noopener noreferrer"
                            href={"https://solscan.io/account/" + encodeURIComponent(report.stakingUsage.receipt.vaultAccount)}>{bt("Receiving vault account")}</a>
                        )}
                        {report.stakingUsage.receipt && (
                          <a className="text-sky-300 underline" target="_blank" rel="noopener noreferrer"
                            href={"https://solscan.io/tx/" + encodeURIComponent(report.stakingUsage.receipt.signature)}>{bt("View finalized transaction · slot ")}{report.stakingUsage.receipt.slot.toLocaleString(locale)}
                          </a>
                        )}
                        {report.stakingUsage.programId && (
                          <a className="text-sky-300 underline" target="_blank" rel="noopener noreferrer"
                            href={"https://explorer.solana.com/address/" + encodeURIComponent(report.stakingUsage.programId)}>{bt("View staking program")}</a>
                        )}
                      </div>
                    </section>
                  )}

                  {/* 4/5 Pillar Scores Strip */}
                  <div
                    className={`grid grid-cols-2 ${
                      report.componentScores.holdersProof !== undefined &&
                      report.componentScores.holdersProof !== null
                        ? "sm:grid-cols-5"
                        : "sm:grid-cols-4"
                    } divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] bg-[#0A0C12]`}
                  >
                    {[
                      { label: "Code Proof", val: report.componentScores.codeProof },
                      { label: "On-Chain Proof", val: report.componentScores.chainProof },
                      ...(report.componentScores.holdersProof !== undefined &&
                      report.componentScores.holdersProof !== null
                        ? [
                            {
                              label: "Holders & Cabal",
                              val: report.componentScores.holdersProof,
                            },
                          ]
                        : []),
                      { label: "Domain & Web", val: report.componentScores.domainProof },
                      { label: "Claim Alignment", val: buildScore === null ? null : report.componentScores.claimAlignment },
                    ].map((item) => {
                      const pct = item.val !== null ? Math.max(0, Math.min(100, item.val)) : 0;
                      const barTone =
                        item.val === null
                          ? "bg-white/10"
                          : item.val >= 75
                            ? "bg-emerald-400"
                            : item.val >= 50
                              ? "bg-amber-400"
                              : "bg-rose-400";
                      return (
                        <div key={item.label} className="px-4 py-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-400">{bt(item.label)}</span>
                            <span className="font-mono tabular-nums font-semibold text-white">
                              {item.val !== null ? `${item.val}/100` : bt("N/A")}
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full ${barTone} transition-all duration-700`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* X Mindshare & KOL Discourse Pulse Quick Strip */}
                  {report.social ? (
                    <div
                      data-testid="mindshare-overview-strip"
                      className="px-5 py-4 border-t border-[#5D82FF]/25 bg-gradient-to-r from-[#0B1120] via-[#090D18] to-[#0B101D] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
                          <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-[0.08em] text-[#93C5FD] font-bold">
                            <Radio className="w-4 h-4" />
                            <span>{bt("X Mindshare Architecture")}</span>
                            <span className="text-white tabular-nums">
                              {report.social.mindshareScore}/100
                            </span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                              report.social.quadrant === "CONVICTION_RUNNER"
                                ? "bg-emerald-500/12 text-emerald-300 border-emerald-500/35"
                                : report.social.quadrant === "UNDERVALUED_BUILDER"
                                  ? "bg-[#2934FF]/18 text-[#93C5FD] border-[#5D82FF]/40"
                                  : report.social.quadrant === "NARRATIVE_OVERHEAT"
                                    ? "bg-rose-500/12 text-rose-300 border-rose-500/35"
                                    : report.social.quadrant === "CONTESTED_DISCOURSE"
                                      ? "bg-amber-500/12 text-amber-300 border-amber-500/35"
                                      : "bg-white/[0.05] text-slate-300 border-white/15"
                            }`}
                          >
                            {bt(report.social.quadrantLabel)}
                          </span>
                        </div>

                        <div className="text-slate-300 font-mono text-xs tabular-nums">
                          {report.social.totalPostsSampled > 0
                            ? `${report.social.kolCount} KOLs · ${report.social.sentimentBreakdown.bullishPct}% bull / ${report.social.sentimentBreakdown.skepticalPct}% skeptical / ${report.social.sentimentBreakdown.shillNoisePct}% promo · ${report.social.totalPostsSampled} live posts across topics & cohorts`
                            : report.social.officialProfile
                              ? bt(`@${report.social.officialProfile.username} (${report.social.officialProfile.followersCount.toLocaleString(locale)} followers) · 0 recent mentions`)
                              : bt("Pre-discovery on X")}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid="jump-mindshare-tab"
                        onClick={() => {
                          setForensicTab("mindshare");
                          forensicPanelRef.current?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                        }}
                        className="min-h-[46px] px-5 py-2.5 rounded-xl border border-[#60A5FA]/60 bg-[#2934FF] hover:bg-[#1E28E6] text-xs sm:text-sm font-semibold text-white inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(41,52,255,0.34)] cursor-pointer transition-all shrink-0"
                      >
                        <Radio className="w-4 h-4 shrink-0" />
                        <span>{bt("Open X Mindshare & Treemap →")}</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      data-testid="mindshare-overview-strip"
                      className="px-5 py-3.5 border-t border-[#5D82FF]/20 bg-gradient-to-r from-[#0B1120] via-[#090D18] to-[#0B101D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-slate-300 min-w-0">
                        <Radio className="w-4 h-4 text-[#60A5FA] shrink-0" />
                        <span className="font-semibold text-white">{bt("X Mindshare & KOL Discourse:")}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-blue-500/12 border border-blue-500/30 text-blue-300">{bt("On-Demand")}</span>
                        <span className="text-slate-400 text-[11px] hidden md:inline">{bt("— Scan finished fast without social lag. Click to analyze live X threads & KOLs.")}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setForensicTab("mindshare");
                            forensicPanelRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-white border border-white/10 text-xs font-medium transition-colors cursor-pointer"
                        >{bt("View Tab")}</button>
                        <button
                          type="button"
                          onClick={handleScanMindshare}
                          disabled={isScanningMindshare}
                          className="px-3.5 py-1.5 rounded-lg bg-[#2934FF] hover:bg-[#3D49FF] disabled:bg-[#2934FF]/40 text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-[0_2px_12px_rgba(41,52,255,0.3)] cursor-pointer"
                        >
                          {isScanningMindshare ? (
                            <>
                              <Sparkles className="w-3.5 h-3.5 animate-spin text-[#93C5FD]" />
                              <span>{bt("Scanning X...")}</span>
                            </>
                          ) : (
                            <>
                              <Radio className="w-3.5 h-3.5 text-[#93C5FD]" />
                              <span>{bt("Scan Mindshare Now")}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Robinhood Forensics & Listing Status Strip — hidden for standard unlisted non-Robinhood assets */}
                  {report.robinhood && report.robinhood.status !== "NOT_LISTED" && (
                    <div
                      data-testid="robinhood-overview-strip"
                      className={`px-5 py-3.5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                        report.robinhood.status === "IMPOSTOR_ALERT"
                          ? "border-red-500/40 bg-gradient-to-r from-red-950/40 via-[#0A0D14] to-red-950/30"
                          : report.robinhood.status === "TICKER_CLONE_WARNING"
                            ? "border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-[#0A0D14] to-amber-950/30"
                            : report.robinhood.status === "OFFICIAL_LISTED"
                              ? "border-emerald-500/40 bg-gradient-to-r from-emerald-950/40 via-[#0A0D14] to-emerald-950/30"
                              : report.robinhood.status === "ROBINHOOD_CHAIN_NATIVE"
                                ? "border-sky-500/40 bg-gradient-to-r from-sky-950/40 via-[#0A0D14] to-sky-950/30"
                                : "border-white/[0.08] bg-[#0A0C12]"
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 text-white">
                            <ShieldCheck className="w-4 h-4 text-emerald-400" />
                            <span>{bt("Robinhood Telemetry:")}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-bold border ${
                              report.robinhood.status === "OFFICIAL_LISTED"
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                                : report.robinhood.status === "IMPOSTOR_ALERT"
                                  ? "bg-red-500/20 text-red-300 border-red-500/50 animate-pulse"
                                  : report.robinhood.status === "TICKER_CLONE_WARNING"
                                    ? "bg-amber-500/20 text-amber-300 border-amber-500/50"
                                    : report.robinhood.status === "ROBINHOOD_CHAIN_NATIVE"
                                      ? "bg-sky-500/20 text-sky-300 border-sky-500/50"
                                      : "bg-white/[0.05] text-slate-400 border-white/10"
                            }`}
                          >
                            {bt(report.robinhood.status.replace(/_/g, " "))}
                          </span>
                          {report.robinhood.tradingPair && (
                            <span className="text-emerald-300 font-mono text-[11px]">
                              ({report.robinhood.tradingPair})
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 line-clamp-1">
                          {report.robinhood.warning || report.robinhood.summary}
                        </p>
                      </div>

                      <button
                        type="button"
                        data-testid="jump-robinhood-tab"
                        onClick={() => {
                          setForensicTab("robinhood");
                          forensicPanelRef.current?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                        }}
                        className="self-start sm:self-auto px-3.5 py-1.5 rounded-lg text-xs font-semibold font-mono text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.15] transition-all cursor-pointer whitespace-nowrap"
                      >{bt("Inspect Robinhood Receipts →")}</button>
                    </div>
                  )}
                </div>
              </SpotlightCard>

              {/* SolShield Proof Dispatch — Original Structured Narrative & Forensic Balance Sheet */}
              <MobileSection title={bt("Summary for sharing")}>
                <ProofDispatchCard report={report} />
              </MobileSection>
              {report.chain?.chainFamily === "solana" && report.chain.deep?.selling && (
                <WhoIsSellingPanel sample={report.chain.deep.selling} symbol={tokenSymbol || undefined} />
              )}

              {/* RESULT BODY — Asymmetric War-Room for Tokens vs Clean Observation+Proof for Repos/Sites */}
              {isTokenReport && report.chain ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left 8 Columns: TradingView Chart + Integrated Forensic Tabs */}
                  <div className="lg:col-span-8 space-y-5 min-w-0">
                    <MobileSection title={bt("Price chart")}>
                    <TradingViewTokenChart
                      mintAddress={report.chain.mintAddress}
                      poolAddress={
                        tokenMarket?.poolAddress || report.chain.dexPair?.pairAddress
                      }
                      pairUrl={report.chain.dexPair?.pairUrl}
                      symbol={tokenSymbol}
                      totalSupply={report.chain.tokenReport?.supplyUi}
                      devTxs={report.chain.deep?.devHistory.recentTxs}
                      chainFamily={
                        report.chain.chainFamily ||
                        (report.chain.mintAddress.startsWith("0x") ? "evm" : "solana")
                      }
                      networkName={
                        report.chain.networkName ||
                        report.robinhood?.networkName ||
                        undefined
                      }
                      quoteSymbol={
                        report.chain.dexPair?.quoteSymbol ||
                        (report.chain.chainFamily === "evm" ||
                        report.chain.mintAddress.startsWith("0x")
                          ? (report.chain.networkName?.toLowerCase().includes("robinhood")
                              ? "ETH"
                              : "USD")
                          : "SOL")
                      }
                    />
                    </MobileSection>
                    {renderForensicTabPanel()}
                  </div>

                  {/* Right 4 Columns Sticky Utility Sidebar: Swap + Pulse + Quick Security Specs */}
                  <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4 min-w-0">

                    <MobileSection title={bt("Market activity")}>
                    {/* Market Telemetry + Delta Since 1st Audit + Audit Checkpoints */}
                    <MarketTelemetryPanel
                      tokenMarket={tokenMarket}
                      dexPair={report.chain.dexPair}
                      directoryEntry={matchedDirectoryEntry}
                      activeReportId={report.id}
                      onSelectReportId={(reportId) =>
                        void loadPermalinkReport(reportId)
                      }
                    />
                    </MobileSection>

                    {/* Token Security & Dev Spec Sheet */}
                    <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-white/[0.06] bg-[#090B10] flex items-center justify-between text-xs font-medium text-white">
                        <span>{bt("Token & Dev Specs")}</span>
                        {report.chain.tokenReport && (
                          <span className="font-mono text-[10px] text-slate-400">
                            {normalizeScannedTokenProgram(
                              report.chain.tokenReport.tokenProgram,
                              report.chain.mintAddress
                            )}
                          </span>
                        )}
                      </div>
                      <div className="divide-y divide-white/[0.06] text-xs px-4">
                        {report.chain.mintAddress.startsWith("0x") ? (
                          <>
                            <div className="py-2.5 flex items-center justify-between gap-2">
                              <span className="text-slate-400">{bt("Contract Standard")}</span>
                              <span className="font-mono text-sky-300">
                                {normalizeScannedTokenProgram(
                                  report.chain.tokenReport?.tokenProgram,
                                  report.chain.mintAddress
                                )}
                              </span>
                            </div>
                            <div className="py-2.5 flex items-center justify-between gap-2">
                              <span className="text-slate-400">{bt("Network / Status")}</span>
                              <span className="font-mono text-emerald-400 text-right">
                                {report.robinhood?.networkName ||
                                  report.chain.networkName ||
                                  report.chain.deep?.metadata?.launchpad ||
                                  bt("EVM Smart Contract")}
                              </span>
                            </div>
                            {report.chain.evmSecurity && (
                              <>
                                <div className="py-2.5 flex items-center justify-between gap-2">
                                  <span className="text-slate-400">{bt("Honeypot / Tax")}</span>
                                  <span
                                    className={`font-mono ${
                                      report.chain.evmSecurity.honeypotStatus === "HONEYPOT"
                                        ? "text-rose-400"
                                        : report.chain.evmSecurity.honeypotStatus === "HIGH_TAX"
                                          ? "text-amber-300"
                                          : report.chain.evmSecurity.honeypotStatus === "SELLABLE"
                                            ? "text-emerald-400"
                                            : "text-sky-300"
                                    }`}
                                  >
                                    {report.chain.evmSecurity.honeypotStatus === "UNVERIFIED"
                                      ? bt("Bytecode Checked")
                                      : `${report.chain.evmSecurity.honeypotStatus}${
                                          report.chain.evmSecurity.sellTaxPct !== null
                                            ? ` (${report.chain.evmSecurity.buyTaxPct ?? 0}%/${report.chain.evmSecurity.sellTaxPct}%)`
                                            : ""
                                        }`}
                                  </span>
                                </div>
                                <div className="py-2.5 flex items-center justify-between gap-2">
                                  <span className="text-slate-400">{bt("Proxy / Owner")}</span>
                                  <span
                                    className={`font-mono ${
                                      report.chain.evmSecurity.isProxy
                                        ? "text-amber-300"
                                        : report.chain.evmSecurity.ownershipRenounced === true
                                          ? "text-emerald-400"
                                          : "text-slate-300"
                                    }`}
                                  >
                                    {report.chain.evmSecurity.isProxy
                                      ? report.chain.evmSecurity.proxyType || bt("Proxy")
                                      : report.chain.evmSecurity.ownershipRenounced === true
                                        ? bt("Immutable · Renounced")
                                        : bt("Non-Proxy")}
                                  </span>
                                </div>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="py-2.5 flex items-center justify-between gap-2">
                              <span className="text-slate-400">{bt("Mint Authority")}</span>
                              <span
                                className={`font-mono ${
                                  report.chain.tokenReport?.mintAuthority === null
                                    ? "text-emerald-400"
                                    : "text-rose-400"
                                }`}
                              >
                                {report.chain.tokenReport?.mintAuthority === null
                                  ? bt("Revoked (Null)")
                                  : bt("Active")}
                              </span>
                            </div>
                            <div className="py-2.5 flex items-center justify-between gap-2">
                              <span className="text-slate-400">{bt("Freeze Authority")}</span>
                              <span
                                className={`font-mono ${
                                  report.chain.tokenReport?.freezeAuthority === null
                                    ? "text-emerald-400"
                                    : "text-rose-400"
                                }`}
                              >
                                {report.chain.tokenReport?.freezeAuthority === null
                                  ? bt("Revoked (Null)")
                                  : bt("Active")}
                              </span>
                            </div>
                          </>
                        )}
                        <div className="py-2.5 flex items-center justify-between gap-2">
                          <span className="text-slate-400"><BuildEvidence text={holderMetric(report.chain.tokenReport).label} /></span>
                          <span className="font-mono tabular-nums text-white">
                            {formatHolderPercentage(holderMetric(report.chain.tokenReport).pct)}
                          </span>
                        </div>
                        {report.chain.deep?.devHistory.devAddress && (
                          <div className="py-2.5 flex items-center justify-between gap-2">
                            <span className="text-slate-400">{bt("Dev Wallet")}</span>
                            <button
                              type="button"
                              onClick={() => setForensicTab("dev")}
                              className="inline-flex items-center gap-1.5 font-mono text-[#84A7FF] hover:text-white cursor-pointer"
                            >
                              <span>
                                {report.chain.deep.devHistory.devAddress.slice(0, 5)}...
                                {report.chain.deep.devHistory.devAddress.slice(-4)}
                              </span>
                              {devBurnsCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-amber-300">
                                  <Flame className="w-3 h-3" />
                                  {devBurnsCount}
                                </span>
                              )}
                            </button>
                          </div>
                        )}
                        <div className="py-2.5 flex items-center justify-between gap-2">
                          <span className="text-slate-400">{bt("Explorers")}</span>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <a
                              href={
                                report.chain.dexPair?.pairUrl ||
                                (report.chain.chainFamily === "evm" ||
                                report.chain.mintAddress.startsWith("0x")
                                  ? `https://dexscreener.com/search?q=${encodeURIComponent(report.chain.mintAddress)}`
                                  : `https://dexscreener.com/solana/${report.chain.mintAddress}`)
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#84A7FF] hover:text-white"
                            >
                              DexScreener
                            </a>
                            <span className="text-white/20">·</span>
                            <a
                              href={
                                report.chain.chainFamily === "evm" ||
                                report.chain.mintAddress.startsWith("0x")
                                  ? (report.robinhood?.blockscoutUrl ||
                                      `https://etherscan.io/token/${report.chain.mintAddress}`)
                                  : `https://solscan.io/token/${report.chain.mintAddress}`
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#84A7FF] hover:text-white"
                            >
                              {report.chain.chainFamily === "evm" ||
                              report.chain.mintAddress.startsWith("0x")
                                ? (report.chain.networkName?.includes("Robinhood")
                                    ? "Blockscout"
                                    : bt("Explorer"))
                                : "Solscan"}
                            </a>
                          </div>
                        </div>
                      </div>
                    </div>
                    <MobileSection title={bt("Shielded Swap")}>
                    <ShieldedSwapPanel
                      mintAddress={report.chain.mintAddress}
                      symbol={tokenSymbol}
                      decimals={report.chain.tokenReport?.decimals ?? 6}
                      priceUsd={tokenMarket?.priceUsd}
                      chainFamily={
                        report.chain.chainFamily ||
                        (report.chain.mintAddress.startsWith("0x") ? "evm" : "solana")
                      }
                      networkName={
                        report.chain.networkName ||
                        report.robinhood?.networkName ||
                        report.chain.deep?.metadata?.launchpad ||
                        undefined
                      }
                      robinhood={report.robinhood || report.chain.robinhood}
                      dexPairUrl={report.chain.dexPair?.pairUrl}
                    />
                    </MobileSection>
                  </aside>
                </div>
              ) : (
                /* Non-Token Repository / Website Audit Layout */
                <div className="space-y-5">
                  {(report.target.kind === "token_ca" || report.target.kind === "evm_contract") &&
                    (report.target.mintAddress || report.target.contractAddress) && (
                      <TradingViewTokenChart mintAddress={(report.target.mintAddress || report.target.contractAddress)!}
                        chainFamily={report.target.chainFamily} networkName={report.robinhood?.networkName} />
                    )}
                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {renderBrowserStageCard("lg:col-span-7")}
                    {renderAgentFeedCard("lg:col-span-5")}
                  </section>
                  {renderForensicTabPanel()}
                </div>
              )}

              {recentTokens.length > 0 && (
                <div className="pt-2 space-y-3">
                  <div className="rounded-xl border border-white/[0.08] bg-[#0D1017] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                      <Coins className="w-3.5 h-3.5 text-[#84A7FF]" />
                      <span>{bt("Verified Audit Ledger (")}{recentTokens.length}{bt(" indexed)")}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowResultLedger((prev) => !prev)}
                      className="px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-slate-200 cursor-pointer transition-colors"
                    >
                      {showResultLedger ? bt("Hide Ledger") : bt("Switch Audited Target")}
                    </button>
                  </div>

                  {showResultLedger && (
                    <AuditLedgerSection
                      tokens={recentTokens}
                      onOpenPermalink={(reportId, fallbackTarget) =>
                        void loadPermalinkReport(reportId, fallbackTarget)
                      }
                      onRunAudit={(mintAddress) => void runCheck(mintAddress)}
                      onRefresh={() => void loadRecentScannedTokens()}
                      onClearLocal={() => {
                        clearLocalScannedTokens();
                        void loadRecentScannedTokens();
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </ClickSpark>
  );
}
