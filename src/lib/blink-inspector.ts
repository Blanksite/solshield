import { assertSafePublicHttpUrl, isBlockedHostname, readPublicBody, requestPublicHttp } from "./buildcheck/url-safety";
export { isPrivateOrReservedIp } from "./buildcheck/url-safety";
import { PublicKey } from "@solana/web3.js";
import {
  analyzeBase64Transaction,
  DeterministicSimulationReport,
  ThreatFlag,
} from "./solana-parser";

const DEFAULT_INSPECT_ACCOUNT = "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV";
const MAX_ACTION_JSON_BYTES = 512 * 1024;

export interface BlinkActionInspectionMeta {
  inspectionMode:
    | "live-action-tx-audited"
    | "live-action-post-blocked"
    | "live-action-get-only"
    | "live-action-unreachable";
  actionUrl: string;
  postUrl?: string;
  title?: string;
  label?: string;
  description?: string;
  disabled?: boolean;
  actionsCount?: number;
  httpGetStatus?: number;
  httpPostStatus?: number;
  failureReason?: string;
}

export interface AuditedBlinkReportBundle {
  report: DeterministicSimulationReport;
  blinkMeta: BlinkActionInspectionMeta;
  txBase64?: string;
}

export class BlinkInspectionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "BlinkInspectionError";
    this.status = status;
  }
}

/**
 * Unwraps `solana-action:` or `dial.to/?action=` URLs and enforces strict HTTPS
 * + anti-SSRF hostname checks.
 */
export function parseSafeBlinkActionUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new BlinkInspectionError(
      "Blink URL must be a valid non-empty URL under 2048 characters.",
      400
    );
  }

  let candidate = trimmed;
  if (candidate.toLowerCase().startsWith("solana-action:")) {
    candidate = candidate.slice("solana-action:".length);
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new BlinkInspectionError("Malformed Blink / Solana Action URL.", 400);
  }

  // Support dial.to interstitial wrapper links: https://dial.to/?action=solana-action:...
  if (
    (parsed.hostname === "dial.to" || parsed.hostname.endsWith(".dial.to")) &&
    parsed.searchParams.get("action")
  ) {
    const inner = parsed.searchParams.get("action")!;
    return parseSafeBlinkActionUrl(inner);
  }

  if (parsed.protocol !== "https:") {
    throw new BlinkInspectionError(
      "Only HTTPS Solana Action URLs are permitted for inspection.",
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw new BlinkInspectionError(
      "Blink URLs containing embedded credentials are rejected.",
      400
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    throw new BlinkInspectionError("Local, private or reserved hosts are blocked by SolShield SSRF policy.", 400);
  }

  return parsed;
}

async function checkActionDestination(url: URL): Promise<void> {
  try {
    await assertSafePublicHttpUrl(url.href);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Blocked")) throw new BlinkInspectionError(err.message, 400);
    throw err;
  }
}

async function readBoundedJson(res: Response): Promise<Record<string, unknown>> {
  const bytes = await readPublicBody(res, MAX_ACTION_JSON_BYTES);
  return JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
}

async function fetchActionJson(
  fetchImpl: typeof fetch | undefined,
  url: string,
  init: RequestInit,
  timeoutMs = 8500
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await (fetchImpl ?? requestPublicHttp)(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      throw new Error("Action redirects are not supported.");
    }
    const json = await readBoundedJson(res).catch(() => null);
    return { status: res.status, json };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for ${init.method ?? "GET"} ${url}`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function buildDiagnosticBlinkReport(params: {
  actionUrl: string;
  title?: string;
  description?: string;
  threatCode: ThreatFlag["code"];
  threatTitle: string;
  threatDescription: string;
  severity: "MEDIUM" | "HIGH" | "CRITICAL";
  score: number;
  account: string;
}): DeterministicSimulationReport {
  return {
    sourceType: "BLINK_URL",
    feePayer: params.account,
    recentBlockhash: "",
    instructions: [],
    balanceDeltas: [],
    threatFlags: [
      {
        code: params.threatCode,
        severity: params.severity,
        title: params.threatTitle,
        description: params.threatDescription,
      },
    ],
    deterministicRiskScore: params.score,
    deterministicClassification:
      params.score >= 70 ? "CRITICAL" : params.score >= 30 ? "WARNING" : "SAFE",
    hasUnverifiedTransferHook: false,
    estimatedSpendLamports: 0,
  };
}

/**
 * Fetches live Solana Action GET metadata and POST transaction payload under strict
 * SSRF + timeout guards, then decompiles any returned transaction via `analyzeBase64Transaction`.
 */
export async function inspectLiveBlinkUrl(params: {
  blinkUrl: string;
  account?: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
  postTimeoutMs?: number;
}): Promise<AuditedBlinkReportBundle> {
  const fetchImpl = params.fetchImpl;
  const skipDnsCheck = params.skipDnsCheck ?? Boolean(params.fetchImpl);

  const actionUrl = parseSafeBlinkActionUrl(params.blinkUrl);
  if (!skipDnsCheck) {
    try {
      await checkActionDestination(actionUrl);
    } catch (err: unknown) {
      if (err instanceof BlinkInspectionError && err.status === 400) {
        throw err;
      }
      // DNS lookup failure means destination host cannot be reached safely.
      const reason =
        err instanceof Error ? err.message : "DNS resolution failed.";
      return {
        report: buildDiagnosticBlinkReport({
          actionUrl: actionUrl.toString(),
          threatCode: "BLINK_ENDPOINT_UNVERIFIED",
          threatTitle: "Unreachable Solana Action Endpoint",
          threatDescription: `Could not resolve or reach ${actionUrl.hostname} (${reason}). Never blindly trust unreachable Blink action URLs.`,
          severity: "HIGH",
          score: 55,
          account: DEFAULT_INSPECT_ACCOUNT,
        }),
        blinkMeta: {
          inspectionMode: "live-action-unreachable",
          actionUrl: actionUrl.toString(),
          failureReason: reason,
        },
      };
    }
  }

  let inspectAccount = DEFAULT_INSPECT_ACCOUNT;
  if (params.account) {
    try {
      inspectAccount = new PublicKey(params.account).toBase58();
    } catch {
      inspectAccount = DEFAULT_INSPECT_ACCOUNT;
    }
  }

  let getStatus = 0;
  let getJson: Record<string, unknown> | null = null;
  try {
    const res = await fetchActionJson(fetchImpl, actionUrl.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    getStatus = res.status;
    getJson = res.json;
  } catch (err: unknown) {
    const reason =
      err instanceof Error ? err.message : "Live HTTP GET fetch failed.";
    return {
      report: buildDiagnosticBlinkReport({
        actionUrl: actionUrl.toString(),
        threatCode: "BLINK_ENDPOINT_UNVERIFIED",
        threatTitle: "Blink Action Endpoint Unreachable",
        threatDescription: `Live Action GET to ${actionUrl.toString()} failed (${reason}). Unverified or offline Blink endpoints are treated as elevated risk.`,
        severity: "HIGH",
        score: 55,
        account: inspectAccount,
      }),
      blinkMeta: {
        inspectionMode: "live-action-unreachable",
        actionUrl: actionUrl.toString(),
        failureReason: reason,
      },
    };
  }

  if (getStatus < 200 || getStatus >= 300 || !getJson) {
    const reason = `HTTP ${getStatus || "error"} from Action GET`;
    return {
      report: buildDiagnosticBlinkReport({
        actionUrl: actionUrl.toString(),
        threatCode: "BLINK_ENDPOINT_UNVERIFIED",
        threatTitle: "Invalid or Rejected Action Metadata",
        threatDescription: `${actionUrl.toString()} responded with ${reason} or invalid Action JSON.`,
        severity: "MEDIUM",
        score: 45,
        account: inspectAccount,
      }),
      blinkMeta: {
        inspectionMode: "live-action-unreachable",
        actionUrl: actionUrl.toString(),
        httpGetStatus: getStatus,
        failureReason: reason,
      },
    };
  }

  const title = typeof getJson.title === "string" ? getJson.title : undefined;
  const label = typeof getJson.label === "string" ? getJson.label : undefined;
  const description =
    typeof getJson.description === "string" ? getJson.description : undefined;
  const disabled = Boolean(getJson.disabled);
  const links =
    getJson.links && typeof getJson.links === "object"
      ? (getJson.links as { actions?: Array<{ href?: string; label?: string }> })
      : undefined;
  const actionsList = Array.isArray(links?.actions) ? links.actions : [];

  // Choose first concrete POST href or fall back to base action URL.
  let postUrl = actionUrl.toString();
  const candidateAction = actionsList.find(
    (item) => typeof item?.href === "string" && item.href.trim().length > 0
  );
  if (candidateAction?.href) {
    const materializedHref = candidateAction.href.replace(/\{amount\}/gi, "1");
    if (!/\{[^}]+\}/.test(materializedHref)) {
      const resolvedUrl = new URL(materializedHref, actionUrl.origin);
      const checkedPostUrl = parseSafeBlinkActionUrl(resolvedUrl.toString());
      if (!skipDnsCheck) {
        await checkActionDestination(checkedPostUrl);
      }
      postUrl = checkedPostUrl.toString();
    }
  }

  try {
    const postRes = await fetchActionJson(
      fetchImpl,
      postUrl,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ account: inspectAccount }),
      },
      params.postTimeoutMs ?? 18_000
    );

    const txBase64 =
      postRes.json && typeof postRes.json.transaction === "string"
        ? postRes.json.transaction
        : null;

    if (postRes.status >= 200 && postRes.status < 300 && txBase64) {
      const report = analyzeBase64Transaction(txBase64);
      report.sourceType = "BLINK_URL";
      return {
        report,
        txBase64,
        blinkMeta: {
          inspectionMode: "live-action-tx-audited",
          actionUrl: actionUrl.toString(),
          postUrl,
          title,
          label,
          description,
          disabled,
          actionsCount: actionsList.length,
          httpGetStatus: getStatus,
          httpPostStatus: postRes.status,
        },
      };
    }

    const errorObj = postRes.json?.error;
    const errorMessage =
      errorObj &&
      typeof errorObj === "object" &&
      "message" in errorObj &&
      typeof (errorObj as { message?: unknown }).message === "string"
        ? (errorObj as { message: string }).message
        : null;
    const remoteErr: string =
      errorMessage ||
      (typeof postRes.json?.message === "string" ? postRes.json.message : null) ||
      `HTTP ${postRes.status}`;

    return {
      report: buildDiagnosticBlinkReport({
        actionUrl: actionUrl.toString(),
        title,
        description,
        threatCode: "BLINK_ENDPOINT_UNVERIFIED",
        threatTitle:
          postRes.status === 403
            ? "Action Rejected Transaction Build (403)"
            : "Action POST Did Not Return Transaction Payload",
        threatDescription: `Solana Action POST to ${postUrl} returned ${remoteErr}.`,
        severity: postRes.status === 403 ? "HIGH" : "MEDIUM",
        score: postRes.status === 403 ? 65 : 40,
        account: inspectAccount,
      }),
      blinkMeta: {
        inspectionMode:
          postRes.status === 403
            ? "live-action-post-blocked"
            : "live-action-get-only",
        actionUrl: actionUrl.toString(),
        postUrl,
        title,
        label,
        description,
        disabled,
        actionsCount: actionsList.length,
        httpGetStatus: getStatus,
        httpPostStatus: postRes.status,
        failureReason: remoteErr,
      },
    };
  } catch (err: unknown) {
    const reason =
      err instanceof Error ? err.message : "Action POST request failed.";
    return {
      report: buildDiagnosticBlinkReport({
        actionUrl: actionUrl.toString(),
        title,
        description,
        threatCode: "BLINK_ENDPOINT_UNVERIFIED",
        threatTitle: "Could Not Retrieve Action Transaction Payload",
        threatDescription: `Fetched Action GET (${title ?? actionUrl.hostname}), but POST ${postUrl} failed: ${reason}.`,
        severity: "MEDIUM",
        score: 40,
        account: inspectAccount,
      }),
      blinkMeta: {
        inspectionMode: "live-action-get-only",
        actionUrl: actionUrl.toString(),
        postUrl,
        title,
        label,
        description,
        disabled,
        actionsCount: actionsList.length,
        httpGetStatus: getStatus,
        failureReason: reason,
      },
    };
  }
}
