import { NextRequest } from "next/server";
import { buildGuardErrorResponse, checkDistributedFreshRateLimit, guardApiRoute } from "../../../lib/api-guard";
import { corsJson, corsOptionsResponse } from "../../../lib/cors";
import {
  deriveWatchdogStatus,
  detectProjectMutations,
  makeWatchedProjectId,
  normalizeGithubRepoSlug,
  normalizeWebsiteTarget,
  probeProjectWatchdogSnapshot,
  type WatchedProjectRecord,
} from "../../../lib/project-watchdog";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../lib/bounded-json";
import { clientNetworkPrefix } from "../../../lib/client-network";
import { MAX_PROJECTS_PER_SYNC, readMonitoredProjects, saveMonitoredProjects, WatchdogStorageUnavailable } from "../../../lib/watchdog-storage";
import { isWatchdogSyncKey, WATCH_SYNC_KEY_HEADER } from "../../../lib/watch-sync-key";
import {
  buildShieldTierLimitPayload,
  type ResolvedShieldTier,
} from "../../../lib/shield-tier";
import {
  isValidWatchedChain,
  type WatchWalletChain,
} from "../../../lib/wallet-watch-client";
import { normalizeWatchedAddress } from "../../../lib/wallet-watch-tracker";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

function buildWatchdogTierInfo(resolved: ResolvedShieldTier, used: number) {
  return {
    id: resolved.tier.id,
    label: resolved.tier.label,
    balanceUi: resolved.balanceUi,
    walletLinked: Boolean(resolved.walletAddress),
    maxWatchedProjects: resolved.tier.maxWatchedProjects,
    used,
    eip7702DriftAlerts: resolved.tier.eip7702DriftAlerts,
    rateMultiplier: resolved.rateMultiplier,
    nextTier: resolved.nextTier
      ? {
          id: resolved.nextTier.id,
          label: resolved.nextTier.label,
          minTokens: resolved.nextTier.minTokens,
          maxWatchedProjects: resolved.nextTier.maxWatchedProjects,
        }
      : null,
    upgradeUrl: "/shield",
  };
}

function storageError(req: NextRequest, error: unknown) {
  if (!(error instanceof WatchdogStorageUnavailable)) throw error;
  return corsJson({ ok: false, error: "Watchdog storage is temporarily unavailable." }, {
    status: 503, req, policy: "web", headers: { "Cache-Control": "private, no-store" },
  });
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const guarded = await guardApiRoute(req, {
    profile: "web-tool",
    kind: "read",
  });
  if (!guarded.ok) return buildGuardErrorResponse(guarded);

  const syncKey = req.headers.get(WATCH_SYNC_KEY_HEADER)?.trim() || "";
  const headers = { ...guarded.rateHeaders, "Cache-Control": "private, no-store" };
  if (!isWatchdogSyncKey(syncKey)) {
    return corsJson(
      { ok: false, error: "A valid Watchdog sync key is required." },
      { status: 400, req, policy: "web", headers }
    );
  }

  try {
    const projects = await readMonitoredProjects(syncKey);
    const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, projects.length);
    return corsJson({ ok: true, projects, tierInfo }, { req, policy: "web", headers });
  } catch (error) { return storageError(req, error); }
}

export async function POST(req: NextRequest) {
  try { return await updateWatchdog(req); }
  catch (error) { return storageError(req, error); }
}

async function updateWatchdog(req: NextRequest) {
  const guarded = await guardApiRoute(req, {
    profile: "web-tool",
    kind: "fresh",
  });
  if (!guarded.ok) return buildGuardErrorResponse(guarded);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 16 * 1024);
  } catch (error) {
    return corsJson(
      { ok: false, error: "Invalid JSON payload." },
      { status: error instanceof JsonBodyTooLargeError ? 413 : 400, req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  const syncKey = String(body.syncKey || "").trim();
  const action = String(body.action || "add");

  if (!isWatchdogSyncKey(syncKey)) {
    return corsJson(
      { ok: false, error: "Missing or invalid Watchdog syncKey." },
      { status: 400, req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  const existing = await readMonitoredProjects(syncKey);

  if (action === "remove") {
    const id = String(body.id || "").trim();
    const updated = existing.filter((p) => p.id !== id);
    await saveMonitoredProjects(syncKey, updated);
    const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, updated.length);
    return corsJson(
      { ok: true, projects: updated, tierInfo },
      { req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  if (action === "probe" || action === "probe_all") {
    const targetId = String(body.id || "").trim();
    const updated: WatchedProjectRecord[] = [];
    for (const proj of existing) {
      if (action === "probe" && proj.id !== targetId) {
        updated.push(proj);
        continue;
      }
      const freshSnap = await probeProjectWatchdogSnapshot({
        contractAddress: proj.contractAddress,
        chain: proj.chain,
        websiteUrl: proj.websiteUrl,
        githubRepo: proj.githubRepo,
      });
      const newMutations = detectProjectMutations(proj.baseline, freshSnap);
      const status = deriveWatchdogStatus(freshSnap, newMutations);
      updated.push({
        ...proj,
        latest: freshSnap,
        mutations: newMutations,
        status,
      });
    }
    await saveMonitoredProjects(syncKey, updated);
    const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, updated.length);
    return corsJson(
      { ok: true, projects: updated, tierInfo },
      { req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  if (action !== "add") {
    return corsJson(
      { ok: false, error: "Unsupported Watchdog action." },
      { status: 400, req, policy: "web", headers: guarded.rateHeaders }
    );
  }
  const rawAddr =
    typeof body.contractAddress === "string" ? body.contractAddress.trim() : "";
  const rawChain =
    typeof body.chain === "string" && isValidWatchedChain(body.chain)
      ? body.chain
      : undefined;
  const normAddr = rawAddr ? normalizeWatchedAddress(rawAddr, rawChain) : null;
  const websiteUrl = normalizeWebsiteTarget(
    typeof body.websiteUrl === "string" ? body.websiteUrl : null
  );
  const githubRepo = normalizeGithubRepoSlug(
    typeof body.githubRepo === "string" ? body.githubRepo : null
  );

  if ((!normAddr || !normAddr.valid) && !websiteUrl && !githubRepo) {
    return corsJson(
      {
        ok: false,
        error:
          "Provide at least one valid target: Contract Address (Solana/0x), Website URL, or GitHub owner/repo.",
      },
      { status: 400, req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  const chain: WatchWalletChain = normAddr?.valid
    ? normAddr.chain
    : rawChain || "robinhood";
  const contractAddress = normAddr?.valid ? normAddr.address : null;
  const id = makeWatchedProjectId({
    contractAddress,
    chain,
    websiteUrl,
    githubRepo,
  });

  const label =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 64)
      : githubRepo ||
        (contractAddress
          ? `${contractAddress.slice(0, 6)}...${contractAddress.slice(-4)}`
          : websiteUrl?.replace(/^https?:\/\//i, "").slice(0, 32) || "Project");

  const reportId =
    typeof body.reportId === "string" && body.reportId.trim()
      ? body.reportId.trim().slice(0, 48)
      : null;

  const duplicate = existing.find((project) => project.id === id);
  if (duplicate) {
    const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, existing.length);
    return corsJson({ ok: true, project: duplicate, projects: existing, tierInfo }, {
      req, policy: "web", headers: { ...guarded.rateHeaders, "Cache-Control": "private, no-store" },
    });
  }

  const tierMaxProjects = Math.min(
    MAX_PROJECTS_PER_SYNC,
    guarded.shieldTier.tier.maxWatchedProjects
  );
  if (existing.length >= tierMaxProjects) {
    const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, existing.length);
    if (tierMaxProjects >= MAX_PROJECTS_PER_SYNC) {
      return corsJson(
        { ok: false, error: `Watchdog list is full (${MAX_PROJECTS_PER_SYNC} max).`, tierInfo },
        { status: 409, req, policy: "web", headers: guarded.rateHeaders }
      );
    }
    const payload = buildShieldTierLimitPayload({
      resource: "watched_projects",
      currentCount: existing.length,
      limit: tierMaxProjects,
      resolved: guarded.shieldTier,
    });
    return corsJson(
      { ...payload, tierInfo },
      { status: 403, req, policy: "web", headers: guarded.rateHeaders }
    );
  }

  if (!existing.length) {
    const network = clientNetworkPrefix(guarded.clientIp);
    if (network === "unknown" && guarded.authMode !== "api-key") {
      return corsJson({ ok: false, error: "New watchlists are temporarily unavailable." }, {
        status: 503, req, policy: "web", headers: guarded.rateHeaders,
      });
    }
    const allocation = await checkDistributedFreshRateLimit("watchdog-create", network, guarded.authMode);
    if (!allocation.allowed) {
      return corsJson({ ok: false, error: "New watchlist limit reached. Try again later." }, {
        status: 429, req, policy: "web", headers: allocation.headers,
      });
    }
  }

  const baselineSnap = await probeProjectWatchdogSnapshot({
    contractAddress,
    chain,
    websiteUrl,
    githubRepo,
  });

  const record: WatchedProjectRecord = {
    id,
    label,
    contractAddress,
    chain,
    websiteUrl,
    githubRepo,
    reportId,
    addedAt: new Date().toISOString(),
    status: deriveWatchdogStatus(baselineSnap, []),
    baseline: baselineSnap,
    latest: baselineSnap,
    mutations: [],
  };

  const deduped = [record, ...existing.filter((p) => p.id !== id)].slice(
    0,
    tierMaxProjects
  );
  await saveMonitoredProjects(syncKey, deduped);
  const tierInfo = buildWatchdogTierInfo(guarded.shieldTier, deduped.length);

  return corsJson(
    { ok: true, project: record, projects: deduped, tierInfo },
    { req, policy: "web", headers: guarded.rateHeaders }
  );
}
