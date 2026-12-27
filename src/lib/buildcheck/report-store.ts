import { createCacheKeyHash, getCachedEntry, setCachedEntry, type CacheLookupResult } from "../scan-cache";
import { getUpstashConfig, runUpstashCommand } from "../upstash-rest";
import { archiveBuildCheckReport, getArchivedBuildCheckReport } from "./archive-store";
import { normalizeSavedBuildVerdict } from "./evidence";
import { recordTokenHistoryReference } from "./token-history-index";
import { publicBrowserNavigationLog, publicInteractiveProbes } from "./browser-receipts";
import type { BuildCheckReport } from "./types";

export const BUILDCHECK_REPORT_NAMESPACE = "buildcheck-report";
export const BUILDCHECK_REPORT_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
export const BUILDCHECK_REPORT_TTL_MS = BUILDCHECK_REPORT_TTL_SEC * 1000;
export const BUILDCHECK_REPORT_ID_RE = /^bc_[a-z0-9_-]{4,36}$/i;

export const MAX_REDIS_REPORT_BYTES = 450_000;

function redisReportKey(id: string): string {
  return `solshield:buildcheck:report:${id.toLowerCase()}`;
}

interface SharedBuildCheckReference {
  reportId: string;
  cachedAt: string;
  expiresAt: string;
}

function sharedReportKey(cacheKey: string): string {
  return `solshield:buildcheck:reuse:v4:${createCacheKeyHash(cacheKey)}`;
}

export async function storeSharedBuildCheckReference(
  cacheKey: string,
  reference: SharedBuildCheckReference
): Promise<void> {
  const remainingMs = Date.parse(reference.expiresAt) - Date.now();
  if (remainingMs <= 0 || !Number.isFinite(remainingMs)) return;
  const ttlSeconds = Math.ceil(remainingMs / 1000);
  await runUpstashCommand([
    "SET", sharedReportKey(cacheKey), JSON.stringify(reference), "EX", ttlSeconds,
  ]);
}

function readSharedReference(raw: unknown): SharedBuildCheckReference | null {
  if (typeof raw !== "string") return null;
  try {
    const reference = JSON.parse(raw) as Partial<SharedBuildCheckReference> | null;
    if (!reference || !isValidBuildCheckReportId(reference.reportId) ||
        typeof reference.expiresAt !== "string" || typeof reference.cachedAt !== "string") {
      return null;
    }
    const expiresAt = Date.parse(reference.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
        !Number.isFinite(Date.parse(reference.cachedAt))) return null;
    return { reportId: reference.reportId, cachedAt: reference.cachedAt, expiresAt: reference.expiresAt };
  } catch {
    return null;
  }
}

export async function getSharedBuildCheckCacheEntry(
  cacheKeys: string[]
): Promise<CacheLookupResult<BuildCheckReport> | null> {
  const entries = await runUpstashCommand<unknown[]>(["MGET", ...cacheKeys.map(sharedReportKey)]);
  if (!Array.isArray(entries)) return null;
  for (const [index, cacheKey] of cacheKeys.entries()) {
    const reference = readSharedReference(entries[index]);
    if (!reference) continue;
    const value = await getBuildCheckReportPermalink(reference.reportId);
    if (value && Date.parse(reference.expiresAt) > Date.now()) {
      return { value, cacheKey, cachedAt: reference.cachedAt, expiresAt: reference.expiresAt };
    }
  }
  return null;
}

/**
 * Validates that a shareable BuildCheck report ID matches `bc_<slug>` and is safe for key construction.
 */
export function isValidBuildCheckReportId(
  id: string | null | undefined
): id is string {
  return typeof id === "string" && BUILDCHECK_REPORT_ID_RE.test(id.trim());
}

/**
 * Strips heavy base64 screenshots and oversize raw excerpts while preserving
 * all forensic scores, claims-vs-proof rows, chain/holders/dev telemetry, and stops metadata
 * so reports fit comfortably in distributed Redis storage for `/buildcheck?report=<id>`.
 */
export function compactBuildCheckReportForPermalink(
  report: BuildCheckReport
): BuildCheckReport {
  const stops = Array.isArray(report.browser?.stops)
    ? report.browser.stops.map((stop) => ({
        ...stop,
        screenshotBase64: "",
        textExcerpt:
          typeof stop.textExcerpt === "string"
            ? stop.textExcerpt.slice(0, 1800)
            : "",
        apiPayloads: Array.isArray(stop.apiPayloads)
          ? stop.apiPayloads.slice(0, 4).map((p) => ({
              ...p,
              jsonExcerpt:
                typeof p.jsonExcerpt === "string"
                  ? p.jsonExcerpt.slice(0, 900)
                  : "",
            }))
          : undefined,
      }))
    : [];

  return {
    ...report,
    browser: {
      ...report.browser,
      stops,
      inspectedApiPayloads: Array.isArray(report.browser?.inspectedApiPayloads)
        ? report.browser.inspectedApiPayloads.slice(0, 6).map((p) => ({
            ...p,
            jsonExcerpt:
              typeof p.jsonExcerpt === "string"
                ? p.jsonExcerpt.slice(0, 900)
                : "",
          }))
        : undefined,
    },
  };
}

const PUBLIC_FIELDS = [
  "plain", "productTry", "usage", "id", "createdAt", "elapsedMs", "target", "evidenceVersion", "evidenceCoverage",
  "authenticityScore", "verdict", "headline", "contradictionCallout", "executiveSummary",
  "inferenceMode", "inferenceIssue", "projectLink", "modelsUsed", "inferenceUsage", "visionSummary", "privacyAttestation",
  "componentScores", "claimsVsProof", "verifiedSignals", "keyRedFlags", "browser",
  "investigationSubjects", "claimInvestigations",
  "github", "chain", "domain", "xPost", "social", "robinhood", "stakingUsage", "escrowUsage", "contractOrigin", "claimReceipt", "coverScreenshotPath",
] as const satisfies ReadonlyArray<keyof BuildCheckReport>;

function stripUrlCredentialsAndParameters(value: string): string {
  return value.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    try {
      const url = new URL(candidate);
      url.username = "";
      url.password = "";
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      return "[invalid URL]";
    }
  });
}

function sanitizePublishedValues(value: unknown): unknown {
  if (typeof value === "string") return stripUrlCredentialsAndParameters(value);
  if (Array.isArray(value)) return value.map(sanitizePublishedValues);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, sanitizePublishedValues(entry)])
    );
  }
  return value;
}

export function projectPublicBuildCheckReport(original: BuildCheckReport): BuildCheckReport {
  const report = normalizeSavedBuildVerdict(original);
  const allowed = Object.fromEntries(PUBLIC_FIELDS.map((key) => [key, report[key]]));
  const target = report.target;
  return sanitizePublishedValues({
    ...allowed,
    target: {
      kind: target.kind,
      mintAddress: target.mintAddress,
      contractAddress: target.contractAddress,
      chainFamily: target.chainFamily,
      githubOwnerRepo: target.githubOwnerRepo,
      xHandle: target.xHandle,
      xTweetId: target.xTweetId,
      normalizedUrl: target.normalizedUrl,
      hostname: target.hostname,
      rawInput: target.mintAddress || target.normalizedUrl || target.hostname || "",
    },
    browser: {
      ...report.browser,
      stops: (report.browser?.stops ?? []).map((stop) => ({
        url: stop.url,
        title: stop.title,
        stepLabel: stop.stepLabel,
        screenshotBase64: "",
        textExcerpt: "",
        outboundGithub: stop.outboundGithub,
        outboundX: stop.outboundX,
        outboundSolanaAddresses: stop.outboundSolanaAddresses,
        outboundEvmAddresses: stop.outboundEvmAddresses,
        networkHosts: stop.networkHosts,
        xhrCount: stop.xhrCount,
        loadTimeMs: stop.loadTimeMs,
        hasPlaceholderCopy: stop.hasPlaceholderCopy,
        statusCode: typeof stop.statusCode === "number" ? stop.statusCode : undefined,
        ...(stop.interactiveProbes?.length
          ? { interactiveProbes: publicInteractiveProbes(stop.interactiveProbes) }
          : {}),
      })),
      navigationLog: publicBrowserNavigationLog(report.browser?.navigationLog),
      inspectedApiPayloads: undefined,
    },
    xPost: report.xPost && { ...report.xPost, textContent: null },
  }) as BuildCheckReport;
}

function serializeWithinSizeBudget(report: BuildCheckReport): string {
  let current = compactBuildCheckReportForPermalink(report);
  let raw = JSON.stringify(current);
  if (Buffer.byteLength(raw, "utf8") <= MAX_REDIS_REPORT_BYTES) {
    return raw;
  }

  // Secondary trim if target returned huge dev history or text blobs
  current = {
    ...current,
    browser: {
      ...current.browser,
      stops: current.browser.stops.map((stop) => ({
        ...stop,
        textExcerpt: stop.textExcerpt.slice(0, 400),
        apiPayloads: undefined,
      })),
      inspectedApiPayloads: undefined,
    },
    chain: current.chain?.deep
      ? {
          ...current.chain,
          deep: {
            ...current.chain.deep,
            holders: {
              ...current.chain.deep.holders,
              nodes: current.chain.deep.holders.nodes.slice(0, 15),
              walletsToWatch: (current.chain.deep.holders.walletsToWatch || []).slice(0, 16),
            },
            devHistory: {
              ...current.chain.deep.devHistory,
              launchedTokens:
                current.chain.deep.devHistory.launchedTokens.slice(0, 10),
              recentTxs: current.chain.deep.devHistory.recentTxs.slice(0, 10),
            },
          },
        }
      : current.chain,
  };
  raw = JSON.stringify(current);
  if (Buffer.byteLength(raw, "utf8") <= MAX_REDIS_REPORT_BYTES) {
    return raw;
  }

  // Pass 3: Strict Redis budget trim (drop heavy graph nodes & long excerpts while preserving verdict/proof)
  current = {
    ...current,
    executiveSummary: current.executiveSummary.slice(0, 800),
    visionSummary: current.visionSummary ? current.visionSummary.slice(0, 600) : null,
    claimsVsProof: current.claimsVsProof.slice(0, 8),
    browser: {
      ...current.browser,
      stops: current.browser.stops.slice(0, 4).map((stop) => ({
        ...stop,
        screenshotBase64: "",
        textExcerpt: "",
        apiPayloads: [],
      })),
      inspectedApiPayloads: [],
    },
    chain: current.chain
      ? {
          ...current.chain,
          deep: current.chain.deep
            ? {
                ...current.chain.deep,
                holders: {
                  ...current.chain.deep.holders,
                  nodes: [],
                  walletsToWatch: (current.chain.deep.holders.walletsToWatch || []).slice(0, 10),
                  clusters: (current.chain.deep.holders.clusters || [])
                    .slice(0, 5)
                    .map((cluster) => ({
                      ...cluster,
                      wallets: (cluster.wallets || []).slice(0, 3),
                    })),
                },
                devHistory: {
                  ...current.chain.deep.devHistory,
                  launchedTokens: (
                    current.chain.deep.devHistory.launchedTokens || []
                  ).slice(0, 5),
                  recentTxs: (current.chain.deep.devHistory.recentTxs || []).slice(0, 6),
                },
              }
            : null,
        }
      : null,
    social: current.social
      ? {
          ...current.social,
          topVoices: current.social.topVoices.slice(0, 8).map((p) => ({
            ...p,
            text: p.text.slice(0, 360),
          })),
          posts: current.social.posts.slice(0, 15).map((p) => ({
            ...p,
            text: p.text.slice(0, 360),
          })),
        }
      : current.social,
  };
  raw = JSON.stringify(current);
  if (Buffer.byteLength(raw, "utf8") <= MAX_REDIS_REPORT_BYTES) {
    return raw;
  }

  // Pass 4: Extreme emergency trim so oversized targets still persist in Redis
  current = {
    ...current,
    browser: {
      ...current.browser,
      stops: current.browser.stops.slice(0, 2),
    },
    chain: current.chain
      ? {
          ...current.chain,
          deep: current.chain.deep
            ? {
                ...current.chain.deep,
                holders: {
                  ...current.chain.deep.holders,
                  nodes: [],
                  clusters: [],
                  walletsToWatch: (current.chain.deep.holders.walletsToWatch || []).slice(0, 6),
                },
              }
            : null,
        }
      : null,
    xPost: current.xPost
      ? {
          ...current.xPost,
          textContent: current.xPost.textContent?.slice(0, 400) ?? null,
        }
      : null,
    social: current.social
      ? {
          ...current.social,
          topVoices: current.social.topVoices.slice(0, 4).map((p) => ({
            ...p,
            text: p.text.slice(0, 240),
          })),
          posts: current.social.posts.slice(0, 5).map((p) => ({
            ...p,
            text: p.text.slice(0, 240),
          })),
          topicCatalog: [],
          dailyBuckets: [],
        }
      : current.social,
  };
  raw = JSON.stringify(current);
  return raw;
}

/**
 * Compacts and size-bounds a BuildCheck report so external callers (such as bots)
 * always post payloads strictly within the Redis permalink storage budget.
 */
export function compactBuildCheckReportWithinBudget(
  report: BuildCheckReport
): BuildCheckReport {
  return JSON.parse(serializeWithinSizeBudget(report)) as BuildCheckReport;
}

/**
 * Persists a compact BuildCheck report by its `report.id` across local scan cache
 * and Upstash Redis (when configured) so permalink URLs resolve across instances.
 */
export async function saveBuildCheckReportPermalink(
  report: BuildCheckReport,
  explicitCoverBase64?: string
): Promise<{ id: string; storedInRedis: boolean; archived: boolean; seoPath: string }> {
  if (report.shareable === false) throw new Error("Private BuildCheck reports cannot be published.");
  const id = report?.id?.trim();
  if (!isValidBuildCheckReportId(id)) {
    throw new Error("Invalid BuildCheck report ID.");
  }

  const cleanId = id.trim();
  const normalizedId = cleanId.toLowerCase();
  const rawCoverBase64 =
    (typeof explicitCoverBase64 === "string" && explicitCoverBase64.length > 32
      ? explicitCoverBase64
      : undefined) ||
    report.browser?.stops?.find(
      (s) => typeof s.screenshotBase64 === "string" && s.screenshotBase64.length > 32
    )?.screenshotBase64;

  let compact = projectPublicBuildCheckReport({
    ...report,
    id: cleanId,
  });

  const archiveResult = await archiveBuildCheckReport(compact, rawCoverBase64);
  if (archiveResult.coverUrl) {
    compact = {
      ...compact,
      coverScreenshotPath: archiveResult.coverUrl,
    };
  }
  const seoPath = `/buildcheck/c/${encodeURIComponent(normalizedId)}/${encodeURIComponent(archiveResult.slug)}`;

  await setCachedEntry(
    BUILDCHECK_REPORT_NAMESPACE,
    normalizedId,
    compact,
    BUILDCHECK_REPORT_TTL_MS
  );

  let storedInRedis = false;
  try {
    const payload = serializeWithinSizeBudget(compact);
    const payloadBytes = Buffer.byteLength(payload, "utf8");
    if (payloadBytes <= MAX_REDIS_REPORT_BYTES) {
      const res = await runUpstashCommand<string>(
        ["SET", redisReportKey(normalizedId), payload, "EX", BUILDCHECK_REPORT_TTL_SEC],
        3500
      );
      storedInRedis = res === "OK";
      if (!storedInRedis && Boolean(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) {
        console.warn(
          `[ReportStore] Redis SET for ${normalizedId} (${payloadBytes} bytes) returned:`,
          res
        );
      }
    } else {
      console.warn(
        `[ReportStore] Report ${normalizedId} (${payloadBytes} bytes) exceeded Redis size limit (${MAX_REDIS_REPORT_BYTES}); skipped Redis save.`
      );
    }
  } catch (err) {
    console.warn(
      `[ReportStore] Failed saving ${normalizedId} to Redis:`,
      err instanceof Error ? err.message : err
    );
    storedInRedis = false;
  }

  if (storedInRedis) await recordTokenHistoryReference(compact, BUILDCHECK_REPORT_TTL_SEC);
  return { id: normalizedId, storedInRedis, archived: archiveResult.archived, seoPath };
}

/**
 * Retrieves a persisted BuildCheck report by `report.id` from local cache,
 * Upstash Redis, or permanent SQLite archive (survives Redis 7-day TTL).
 */
export async function getBuildCheckReportPermalink(
  rawId: string
): Promise<BuildCheckReport | null> {
  if (!isValidBuildCheckReportId(rawId)) return null;
  const normalizedId = rawId.trim().toLowerCase();

  const cached = await getCachedEntry<BuildCheckReport>(
    BUILDCHECK_REPORT_NAMESPACE,
    normalizedId
  );
  // Another server may have tried the product since this copy was kept, so an untried copy is only trusted briefly.
  const settled = !getUpstashConfig() || Boolean(cached?.value.productTry) || Date.now() - Date.parse(cached?.cachedAt ?? "") < 60_000;
  if (cached?.value && settled) {
    return cached.value.shareable === false ? null : projectPublicBuildCheckReport(cached.value);
  }

  try {
    const raw = await runUpstashCommand<string>(
      ["GET", redisReportKey(normalizedId)],
      3500
    );
    if (raw && typeof raw === "string") {
      const parsed = JSON.parse(raw) as Partial<BuildCheckReport>;
      if (
        parsed &&
        typeof parsed === "object" &&
        typeof parsed.id === "string" &&
        parsed.target &&
        parsed.shareable !== false &&
        typeof parsed.authenticityScore === "number"
      ) {
        const report = projectPublicBuildCheckReport(parsed as BuildCheckReport);
        await setCachedEntry(
          BUILDCHECK_REPORT_NAMESPACE,
          normalizedId,
          report,
          BUILDCHECK_REPORT_TTL_MS
        );
        return report;
      }
    }
  } catch {
    // Fall through to permanent archive lookup
  }
  if (cached?.value) return cached.value.shareable === false ? null : projectPublicBuildCheckReport(cached.value);

  const archived = await getArchivedBuildCheckReport(normalizedId);
  if (archived && archived.shareable !== false) {
    const projected = projectPublicBuildCheckReport(archived);
    await setCachedEntry(
      BUILDCHECK_REPORT_NAMESPACE,
      normalizedId,
      projected,
      BUILDCHECK_REPORT_TTL_MS
    );
    return projected;
  }

  return null;
}
