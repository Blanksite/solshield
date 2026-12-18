import { NextRequest } from "next/server";
import {
  buildGuardErrorResponse,
  buildShieldTierHeaders,
  buildShieldTierRateOptions,
  checkDistributedFreshRateLimit,
  checkRouteRateLimit,
  getClientIp,
  guardApiRoute,
} from "../../../lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../lib/bounded-json";
import { corsJson, corsOptionsResponse } from "../../../lib/cors";
import {
  buildShieldTierLimitPayload,
  resolveRequestShieldTier,
  type ResolvedShieldTier,
} from "../../../lib/shield-tier";
import {
  executeLeansolShadowSimulation,
  LEANSOL_PINNED_SHA256,
  LEANSOL_PINNED_VERSION,
  LEANSOL_PROXY_HOP_HEADER,
  remoteLeansolLabel,
  resolveLeansolBinaryPath,
  resolveRemoteLeansolWorkerOrigin,
  resolveVerifiedPolicyGuardSoPath,
} from "../../../lib/leansol-simulator";
import {
  findLeansolPresetById,
  SOLSHIELD_POLICY_SBPF_SHA256,
  type LeansolSandboxAccount,
} from "../../../lib/leansol-presets";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

function buildLeanSimTierInfo(resolved: ResolvedShieldTier) {
  return {
    id: resolved.tier.id,
    label: resolved.tier.label,
    walletLinked: Boolean(resolved.walletAddress),
    rateMultiplier: resolved.rateMultiplier,
    presetsFree: true,
    customReplayLimitPer15m: 5 * resolved.rateMultiplier,
    nextTier: resolved.nextTier
      ? {
          id: resolved.nextTier.id,
          label: resolved.nextTier.label,
          minTokens: resolved.nextTier.minTokens,
        }
      : null,
    upgradeUrl: "/shield",
  };
}

export async function GET(req: NextRequest) {
  const shieldTier = await resolveRequestShieldTier(req);
  const tierHeaders = buildShieldTierHeaders(shieldTier);
  const tierInfo = buildLeanSimTierInfo(shieldTier);
  const rl = checkRouteRateLimit(
    "web-tool",
    "read",
    getClientIp(req),
    "web-session",
    Date.now(),
    buildShieldTierRateOptions("web-session", shieldTier)
  );
  const mergedHeaders = { ...rl.headers, ...tierHeaders };
  if (!rl.allowed) {
    return corsJson(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      { status: 429, req, headers: mergedHeaders }
    );
  }

  const bin = resolveLeansolBinaryPath();
  if (bin) {
    return corsJson(
      {
        available: true,
        executionOrigin: "local-linux-x86_64",
        policyGuardReady: Boolean(resolveVerifiedPolicyGuardSoPath()),
        policyGuardSha256: SOLSHIELD_POLICY_SBPF_SHA256,
        engine: "MidTermDev/lean-Solana-client (leansol tx)",
        pinnedVersion: LEANSOL_PINNED_VERSION,
        pinnedSha256: LEANSOL_PINNED_SHA256,
        platform: process.platform,
        arch: process.arch,
        tierInfo,
      },
      { status: 200, req, headers: mergedHeaders }
    );
  }

  const remoteOrigin = resolveRemoteLeansolWorkerOrigin(
    req.nextUrl.hostname,
    req.headers.get(LEANSOL_PROXY_HOP_HEADER) === "1"
  );
  const apiSecret = process.env.SOLSHIELD_API_SECRET?.trim();
  if (remoteOrigin && apiSecret) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const upstream = await fetch(`${remoteOrigin}/api/simulate-lean`, {
        headers: { [LEANSOL_PROXY_HOP_HEADER]: "1" },
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (upstream.ok) {
        const data = (await upstream.json()) as {
          available?: boolean;
          policyGuardReady?: boolean;
        };
        if (data.available) {
          return corsJson(
            {
              available: true,
              executionOrigin: remoteLeansolLabel(remoteOrigin),
              policyGuardReady: Boolean(data.policyGuardReady),
              policyGuardSha256: SOLSHIELD_POLICY_SBPF_SHA256,
              engine: "MidTermDev/lean-Solana-client (leansol tx)",
              pinnedVersion: LEANSOL_PINNED_VERSION,
              pinnedSha256: LEANSOL_PINNED_SHA256,
              platform: process.platform,
              arch: process.arch,
              tierInfo,
            },
            { status: 200, req, headers: mergedHeaders }
          );
        }
      }
    } catch {
      // Fall through to unavailable response
    }
  }

  return corsJson(
    {
      available: false,
      executionOrigin: "unavailable",
      policyGuardReady: false,
      policyGuardSha256: SOLSHIELD_POLICY_SBPF_SHA256,
      engine: "MidTermDev/lean-Solana-client (leansol tx)",
      pinnedVersion: LEANSOL_PINNED_VERSION,
      pinnedSha256: LEANSOL_PINNED_SHA256,
      platform: process.platform,
      arch: process.arch,
      tierInfo,
    },
    { status: 200, req, headers: mergedHeaders }
  );
}

export async function POST(req: NextRequest) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 16_384);
  } catch (err) {
    return corsJson(
      {
        error:
          err instanceof JsonBodyTooLargeError
            ? "Transaction payload too large."
            : "Invalid JSON body.",
      },
      {
        status: err instanceof JsonBodyTooLargeError ? 413 : 400,
        req,
        policy: guard.corsPolicy,
        headers: guard.rateHeaders,
      }
    );
  }

  // Optional 1-click preset shorthand (used by bots / API clients / MCP)
  const presetId = typeof body.preset === "string" ? body.preset.trim() : "";
  const matchedPreset = presetId ? findLeansolPresetById(presetId) : null;

  const txBase64 =
    matchedPreset?.txBase64 ??
    (typeof body.txBase64 === "string"
      ? body.txBase64
      : typeof body.transaction === "string"
        ? body.transaction
        : typeof body.signature === "string"
          ? body.signature
          : "");
  const cluster = body.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const compareWithRpc = matchedPreset
    ? false
    : body.compareWithRpc !== false;
  const sandboxAccounts =
    matchedPreset?.sandboxAccounts ??
    (Array.isArray(body.sandboxAccounts)
      ? (body.sandboxAccounts as LeansolSandboxAccount[])
      : undefined);
  const usePolicyGuardProgram =
    matchedPreset?.usePolicyGuardProgram ??
    body.usePolicyGuardProgram === true;

  if (!txBase64.trim()) {
    return corsJson(
      {
        error:
          "Provide a Base64-encoded Solana transaction, a Base58 transaction signature, or a valid `preset` ID.",
      },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }

  // All 7 built-in presets & sandbox simulations stay 100% free.
  // Custom Mainnet/Devnet RPC replays enforce tiered 15-min quotas (5 / 15 / 45 / 100).
  const isCustomReplay =
    !matchedPreset && !(sandboxAccounts && sandboxAccounts.length > 0);
  const tierInfo = buildLeanSimTierInfo(guard.shieldTier);
  let responseHeaders: Record<string, string> = {
    ...guard.rateHeaders,
    "Cache-Control": "private, no-store",
  };

  if (isCustomReplay && guard.authMode !== "api-key") {
    const customRate = await checkDistributedFreshRateLimit(
      "lean-custom-sim",
      guard.clientIp,
      guard.authMode,
      Date.now(),
      buildShieldTierRateOptions(guard.authMode, guard.shieldTier)
    );
    responseHeaders = {
      ...responseHeaders,
      "X-SolShield-CustomSim-Limit": String(customRate.limit),
      "X-SolShield-CustomSim-Remaining": String(customRate.remaining),
    };
    if (!customRate.allowed) {
      const payload = buildShieldTierLimitPayload({
        resource: "lean_custom_sim",
        currentCount: customRate.limit,
        limit: customRate.limit,
        resolved: guard.shieldTier,
        retryAfterSec: customRate.retryAfterSec,
      });
      return corsJson(
        { ...payload, retryAfterSec: customRate.retryAfterSec, tierInfo },
        {
          status: 429,
          req,
          policy: guard.corsPolicy,
          headers: {
            ...responseHeaders,
            ...customRate.headers,
          },
        }
      );
    }
  }

  try {
    const report = await executeLeansolShadowSimulation({
      txBase64,
      cluster,
      compareWithRpc,
      sandboxAccounts,
      usePolicyGuardProgram,
      currentHostname: req.nextUrl.hostname,
      alreadyProxied: req.headers.get(LEANSOL_PROXY_HOP_HEADER) === "1",
    });
    return corsJson(
      { ...report, tierInfo },
      {
        status: 200,
        req,
        policy: guard.corsPolicy,
        headers: responseHeaders,
      }
    );
  } catch (err) {
    return corsJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Lean shadow simulation failed.",
      },
      { status: 400, req, policy: guard.corsPolicy, headers: guard.rateHeaders }
    );
  }
}
