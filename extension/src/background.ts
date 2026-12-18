import {
  ApprovalReceipts,
  approvalFingerprint,
  importApprovalMacKey,
  signApprovalReceipt,
} from "./approval-receipts";
import {
  evaluateDomainSafety,
  normalizeHostname,
} from "../../src/lib/domain-guard";
import {
  buildExtensionVerdict,
  inspectOffchainSignMessage,
  RemoteAuditSnapshot,
} from "../../src/lib/extension-verdict";
import { analyzeBase64Transaction } from "../../src/lib/solana-parser";
import { createSolTransferReviewCode } from "../../src/lib/solana-transfer-review";
import { assessClaimOnly } from "./claim-only-policy";
import {
  DEFAULT_SETTINGS,
  InterceptRequestPayload,
  PopupStateSnapshot,
  ProviderProtectionStatus,
  ReviewDetails,
  SolShieldSettings,
  VerdictHistoryEntry,
} from "./types";

const SETTINGS_KEY = "solshield_settings";
const HISTORY_KEY = "solshield_history";
const MAX_HISTORY_ENTRIES = 20;
const DOMAIN_CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedDomainReputation {
  expiresAt: number;
  data: NonNullable<RemoteAuditSnapshot["domainReputation"]>;
}

const domainRepCache = new Map<string, CachedDomainReputation>();
const tabProviderStatus = new Map<number, ProviderProtectionStatus>();
const changingClaimOnly = new Set<number>();

function claimOnlyKey(tabId: number) {
  return `solshield_claim_only_${tabId}`;
}

async function isClaimOnly(tabId: number) {
  const key = claimOnlyKey(tabId);
  return (await chrome.storage.session.get(key))[key] === true;
}

function webOrigin(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabProviderStatus.delete(tabId);
  void chrome.storage.session.remove(claimOnlyKey(tabId)).catch(() => undefined);
});

function base64ToBytes(base64: string): Uint8Array {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return new Uint8Array(0);
  }
}

async function getSettings(): Promise<SolShieldSettings> {
  const stored = await chrome.storage.local.get([SETTINGS_KEY]);
  const raw = stored[SETTINGS_KEY] as Partial<SolShieldSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    trustedDomains: Array.isArray(raw?.trustedDomains)
      ? raw.trustedDomains
      : DEFAULT_SETTINGS.trustedDomains,
    blockedDomains: Array.isArray(raw?.blockedDomains)
      ? raw.blockedDomains
      : DEFAULT_SETTINGS.blockedDomains,
  };
}

async function saveSettings(partial: Partial<SolShieldSettings>): Promise<SolShieldSettings> {
  const current = await getSettings();
  const next: SolShieldSettings = {
    ...current,
    ...partial,
  };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  domainRepCache.clear();
  return next;
}

async function getHistory(): Promise<VerdictHistoryEntry[]> {
  const stored = await chrome.storage.local.get([HISTORY_KEY]);
  const arr = stored[HISTORY_KEY];
  return Array.isArray(arr) ? (arr as VerdictHistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES) : [];
}

async function appendHistory(entry: VerdictHistoryEntry): Promise<void> {
  const existing = await getHistory();
  const next = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
  await chrome.storage.local.set({ [HISTORY_KEY]: next });
}

async function fetchJsonWithTimeout(
  url: string,
  body: unknown,
  timeoutMs: number
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  } catch (err) {
    if (didTimeout || (err instanceof Error && err.name === "AbortError")) {
      throw new Error("request timed out");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function selectPrimaryTxForDeepAudit(txs: string[]): string | null {
  if (txs.length === 0) return null;
  if (txs.length === 1) return txs[0];
  let bestTx = txs[0];
  let bestScore = -1;
  for (const tx of txs) {
    try {
      const rep = analyzeBase64Transaction(tx);
      if (rep.deterministicRiskScore > bestScore) {
        bestScore = rep.deterministicRiskScore;
        bestTx = tx;
      }
    } catch {
      return tx;
    }
  }
  return bestTx;
}

async function runAudit(payload: InterceptRequestPayload, settings: SolShieldSettings, holdForClaimOnly: boolean) {
  const normalizedHost =
    normalizeHostname(payload.hostname || payload.originUrl) || "unknown.invalid";

  if (!settings.enabled || holdForClaimOnly) {
    const fallbackVerdict = buildExtensionVerdict({
      walletMethod: payload.walletMethod,
      hostname: normalizedHost,
      base64Transactions: payload.base64Transactions,
      evmRequest: payload.evmRequest,
      trustedDomains: settings.trustedDomains,
      blockedDomains: settings.blockedDomains,
      strictMode: false,
    });
    if (holdForClaimOnly) {
      fallbackVerdict.decision = "BLOCK";
      fallbackVerdict.headline = "Stopped by Claim Only";
    }
    return { ok: true, bypass: !holdForClaimOnly, verdict: fallbackVerdict };
  }

  const domainEval = evaluateDomainSafety(normalizedHost, {
    trustedDomains: settings.trustedDomains,
    blockedDomains: settings.blockedDomains,
  });

  const txs = payload.base64Transactions ?? [];
  const messageInspection =
    payload.walletMethod === "signMessage"
      ? inspectOffchainSignMessage(
          base64ToBytes(payload.signMessageBytesBase64 || "")
        )
      : null;

  const baseUrl = settings.apiBaseUrl.replace(/\/+$/, "");

  const needDomainLookup =
    !domainEval.isAllowlisted && domainEval.status !== "DEV_LOCAL";
  const cachedDomainRep = domainRepCache.get(normalizedHost);
  const hasFreshDomainCache =
    cachedDomainRep && cachedDomainRep.expiresAt > Date.now();

  const deepTx = selectPrimaryTxForDeepAudit(txs);
  const needEvmAudit =
    Boolean(payload.evmRequest) &&
    payload.walletMethod !== "eth_requestAccounts" &&
    payload.walletMethod !== "wallet_requestPermissions";
  const needTxAudit = Boolean(deepTx);

  let attempted = false;
  let domainLookupOk = !needDomainLookup || Boolean(hasFreshDomainCache);
  let txAuditOk = !needTxAudit && !needEvmAudit;
  let timedOutOrError: string | null = null;
  let domainReputation: RemoteAuditSnapshot["domainReputation"] =
    hasFreshDomainCache ? cachedDomainRep.data : null;
  let veniceAudit: RemoteAuditSnapshot["veniceAudit"] = null;
  let rpcSimulation: RemoteAuditSnapshot["rpcSimulation"] = null;
  let evmContractWarning: string | null = null;
  let evmContractRiskScore: number | null = null;

  const promises: Promise<void>[] = [];

  if (needDomainLookup && !hasFreshDomainCache) {
    attempted = true;
    promises.push(
      fetchJsonWithTimeout(
        `${baseUrl}/api/domain-reputation`,
        {
          // Dual-Lane Privacy: transmit ONLY bare ASCII hostname
          hostname: normalizedHost,
          trustedDomains: settings.trustedDomains,
          blockedDomains: settings.blockedDomains,
          veniceApiKey: settings.veniceApiKey || undefined,
        },
        5000
      )
        .then((res) => {
          if (res.ok) {
            domainReputation = {
              riskLevel:
                (res.riskLevel as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL") ??
                "MEDIUM",
              riskScore: typeof res.riskScore === "number" ? res.riskScore : 35,
              summary: typeof res.summary === "string" ? res.summary : "",
              sources: Array.isArray(res.sources)
                ? (res.sources as string[])
                : [],
              inferenceMode:
                res.inferenceMode === "venice-live-api"
                  ? "venice-live-api"
                  : "deterministic-fallback",
            };
            domainRepCache.set(normalizedHost, {
              expiresAt: Date.now() + DOMAIN_CACHE_TTL_MS,
              data: domainReputation,
            });
            domainLookupOk = true;
          } else {
            timedOutOrError =
              timedOutOrError ?? "Domain reputation API returned non-ok status";
          }
        })
        .catch((err) => {
          timedOutOrError =
            timedOutOrError ??
            (err instanceof Error
              ? err.message
              : "Domain reputation API unreachable");
        })
    );
  }

  if (needTxAudit && deepTx) {
    attempted = true;
    promises.push(
      fetchJsonWithTimeout(
        `${baseUrl}/api/audit`,
        {
          base64Transaction: deepTx,
          simulateRpc: true,
          network: settings.network,
          inspectTokens: true,
          veniceApiKey: settings.veniceApiKey.trim() || undefined,
        },
        4500
      )
        .then((res) => {
          if (res.ok) {
            veniceAudit =
              (res.veniceAudit as RemoteAuditSnapshot["veniceAudit"]) ?? null;
            rpcSimulation =
              (res.rpcSimulation as RemoteAuditSnapshot["rpcSimulation"]) ??
              null;
            txAuditOk = rpcSimulation?.status === "SIMULATED_OK" && txs.length === 1;
          } else {
            timedOutOrError =
              timedOutOrError ?? "Tx audit/simulation API returned non-ok status";
          }
        })
        .catch((err) => {
          timedOutOrError =
            timedOutOrError ??
            (err instanceof Error
              ? err.message
              : "Tx audit/simulation API unreachable");
        })
    );
  }

  if (needEvmAudit && payload.evmRequest) {
    attempted = true;
    promises.push(
      fetchJsonWithTimeout(
        `${baseUrl}/api/audit`,
        {
          evmRequest: payload.evmRequest,
          veniceApiKey: settings.veniceApiKey.trim() || undefined,
        },
        4200
      )
        .then((res) => {
          if (res.ok) {
            evmContractWarning =
              typeof res.evmContractWarning === "string"
                ? res.evmContractWarning
                : null;
            evmContractRiskScore =
              typeof res.evmContractRiskScore === "number"
                ? res.evmContractRiskScore
                : null;
            txAuditOk = true;
          } else {
            timedOutOrError =
              timedOutOrError ?? "EVM contract audit API returned non-ok status";
          }
        })
        .catch((err) => {
          timedOutOrError =
            timedOutOrError ??
            (err instanceof Error
              ? err.message
              : "EVM audit API unreachable");
        })
    );
  }

  if (promises.length > 0) {
    await Promise.all(promises);
  }

  const verified = domainLookupOk && txAuditOk;

  const verdict = buildExtensionVerdict({
    walletMethod: payload.walletMethod,
    hostname: normalizedHost,
    base64Transactions: txs,
    evmRequest: payload.evmRequest,
    messageInspection,
    signInInput: payload.signInInput ?? null,
    trustedDomains: settings.trustedDomains,
    blockedDomains: settings.blockedDomains,
    strictMode: settings.strictMode,
    remote: {
      attempted,
      verified,
      timedOutOrError,
      veniceAudit,
      rpcSimulation,
      domainReputation,
      evmContractWarning,
      evmContractRiskScore,
    },
  });

  return { ok: true, bypass: false, verdict };
}

async function getPopupState(): Promise<PopupStateSnapshot> {
  const [settings, history, tabs] = await Promise.all([
    getSettings(),
    getHistory(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);

  const activeTab = tabs[0];
  const tabId = typeof activeTab?.id === "number" ? activeTab.id : null;
  const hostname = activeTab?.url ? normalizeHostname(activeTab.url) : null;
  const domainEvaluation = hostname
    ? evaluateDomainSafety(hostname, {
        trustedDomains: settings.trustedDomains,
        blockedDomains: settings.blockedDomains,
      })
    : null;
  const providerStatus =
    tabId !== null ? tabProviderStatus.get(tabId) ?? null : null;

  return {
    settings,
    history,
    activeTab: {
      tabId,
      origin: webOrigin(activeTab?.url),
      claimOnly: tabId !== null && await isClaimOnly(tabId),
      hostname,
      domainEvaluation,
      providerStatus,
    },
  };
}

interface PendingReview {
  payload: ReviewDetails;
  verdict: ReturnType<typeof buildExtensionVerdict>;
  finish: (allow: boolean) => void;
}

const reviews = new Map<string, PendingReview>();
const reviewingTabs = new Set<number>();
const approvals = new ApprovalReceipts();
const reviewPage = chrome.runtime.getURL("review.html");
const popupPage = chrome.runtime.getURL("popup.html");
const optionsPage = chrome.runtime.getURL("options.html");

async function setClaimOnly(message: Record<string, unknown>) {
  const { tabId, origin, enabled } = message;
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || typeof enabled !== "boolean" ||
      typeof origin !== "string" || webOrigin(origin) !== origin) {
    throw new Error("Open the extension on the website you want to review.");
  }
  if (reviewingTabs.has(tabId) || changingClaimOnly.has(tabId)) {
    throw new Error("Finish the pending review or setting change, then try again.");
  }
  changingClaimOnly.add(tabId);
  try {
    if (enabled && !(await getSettings()).enabled) throw new Error("Turn on Browser Guard first.");
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== tabId || webOrigin(tab.url) !== origin) {
      throw new Error("The active site changed. Reopen the extension on the intended tab.");
    }
    const key = claimOnlyKey(tabId);
    if (enabled) await chrome.storage.session.set({ [key]: true });
    else await chrome.storage.session.remove(key);
    return { ok: true };
  } finally {
    changingClaimOnly.delete(tabId);
  }
}

function requestExtensionReview(
  payload: PendingReview["payload"],
  verdict: PendingReview["verdict"]
): Promise<boolean> {
  const id = crypto.randomUUID();
  let windowId: number | undefined;
  return new Promise((resolve) => {
    const closeWindow = () => {
      if (windowId !== undefined) void chrome.windows.remove(windowId).catch(() => undefined);
    };
    const finish = (allow: boolean) => {
      if (!reviews.delete(id)) return;
      clearTimeout(timer);
      chrome.windows.onRemoved.removeListener(onClosed);
      closeWindow();
      resolve(allow && (!payload.claimOnly || payload.claimOnly.status === "match"));
    };
    const onClosed = (closedId: number) => {
      if (closedId === windowId) finish(false);
    };
    const timer = setTimeout(() => finish(false), 75_000);
    reviews.set(id, { payload, verdict, finish });
    chrome.windows.onRemoved.addListener(onClosed);
    void chrome.windows.create({
      url: `${reviewPage}?id=${id}`,
      type: "popup",
      focused: true,
      width: 620,
      height: 780,
    }).then((window) => {
      windowId = window?.id;
      if (!reviews.has(id)) closeWindow();
    }).catch(() => finish(false));
  });
}

async function auditFromTab(
  payload: InterceptRequestPayload,
  sender: chrome.runtime.MessageSender,
  docSecretHex?: unknown
) {
  const tabId = sender.tab?.id;
  if (sender.id !== chrome.runtime.id || tabId === undefined || !sender.documentId || !sender.url ||
      !/^https?:\/\//i.test(sender.url) || typeof payload?.requestId !== "string" ||
      reviewingTabs.has(tabId) || changingClaimOnly.has(tabId) || reviewingTabs.size >= 4) {
    return { ok: false, error: "This tab already has a review or cannot start a SolShield review." };
  }

  const origin = new URL(sender.url);
  const trustedPayload = { ...payload, originUrl: origin.origin, hostname: origin.hostname };
  reviewingTabs.add(tabId);
  try {
    const settings = await getSettings();
    const claimOnly = settings.enabled && await isClaimOnly(tabId) ? assessClaimOnly(trustedPayload) : undefined;
    const held = claimOnly !== undefined && claimOnly.status !== "match";
    const audit = await runAudit(trustedPayload, settings, held);
    const verdict = audit.verdict;
    const isConnect = ["connect", "eth_requestAccounts", "wallet_requestPermissions"].includes(payload.walletMethod);
    const allow = audit.bypass || (!held && isConnect && verdict.decision === "SAFE" && !verdict.timeoutUnverified) ||
      await requestExtensionReview({
        walletName: String(payload.walletName).slice(0, 80),
        walletMethod: payload.walletMethod,
        signInInput: payload.signInInput,
        signMessageBytesBase64: payload.signMessageBytesBase64,
        signMessageFormat: payload.signMessageFormat,
        solTransferReviewCode: payload.base64Transactions?.length === 1 && verdict.localReports.length === 1
          ? createSolTransferReviewCode(payload.base64Transactions[0], verdict.localReports[0].instructions)
          : null,
        claimOnly,
      }, verdict);
    if (!audit.bypass) {
      await appendHistory({
        id: payload.requestId.slice(0, 128),
        timestamp: Date.now(),
        hostname: verdict.domainEvaluation.hostname,
        walletMethod: payload.walletMethod,
        decision: verdict.decision,
        riskScore: verdict.riskScore,
        headline: held ? claimOnly.summary : verdict.headline,
        claimOnlyStatus: claimOnly?.status,
        apiVerified: verdict.apiVerified,
        timeoutUnverified: verdict.timeoutUnverified,
        userAction: allow ? "APPROVED" : "REJECTED",
        txCount: verdict.txCount,
      }).catch(() => undefined);
    }
    if (allow) {
      if (typeof docSecretHex !== "string" || !/^[a-f0-9]{64}$/.test(docSecretHex)) {
        return { ok: false, error: "Document approval channel was not initialized." };
      }
      const fp = await approvalFingerprint(trustedPayload);
      approvals.issue(sender.documentId, payload.requestId, fp);
      if (!approvals.consume(sender.documentId, payload.requestId, fp)) {
        return { ok: false, error: "Approval receipt expired." };
      }
      const macKey = await importApprovalMacKey(docSecretHex, "sign");
      const approvalMac = await signApprovalReceipt(
        macKey,
        sender.documentId,
        payload.requestId,
        fp
      );
      return {
        ok: true,
        allow: true,
        verdict,
        documentId: sender.documentId,
        approvalMac,
      };
    }
    return { ok: true, allow: false, verdict, errorMessage: held ? `Claim Only: ${claimOnly.summary}` : undefined };
  } finally {
    reviewingTabs.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const msg = message as Record<string, unknown>;

  if (msg?.type === "SOLSHIELD_SET_CLAIM_ONLY") {
    if (sender.id !== chrome.runtime.id || sender.url !== popupPage) {
      sendResponse({ ok: false, error: "Use the Browser Guard popup to change Claim Only." });
      return false;
    }
    setClaimOnly(msg).then(sendResponse).catch((err: unknown) =>
      sendResponse({ ok: false, error: err instanceof Error ? err.message : "Could not update Claim Only." }));
    return true;
  }
  if (["SOLSHIELD_GET_POPUP_STATE", "SOLSHIELD_UPDATE_SETTINGS", "SOLSHIELD_CLEAR_HISTORY"].includes(String(msg?.type)) &&
      (sender.id !== chrome.runtime.id || (sender.url !== popupPage && sender.url !== optionsPage))) {
    sendResponse({ ok: false, error: "Open Browser Guard to access these settings." });
    return false;
  }

  if (msg?.type === "SOLSHIELD_PROVIDER_STATUS") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number" && msg.status) {
      tabProviderStatus.set(tabId, msg.status as ProviderProtectionStatus);
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg?.type === "SOLSHIELD_RUN_AUDIT") {
    auditFromTab(msg.payload as InterceptRequestPayload, sender, msg.docSecretHex)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Audit handler failure",
        })
      );
    return true;
  }

  if (msg?.type === "SOLSHIELD_REVIEW_GET" || msg?.type === "SOLSHIELD_REVIEW_FINISH") {
    const id = typeof msg.id === "string" ? msg.id : "";
    const pending = reviews.get(id);
    if (!pending || sender.id !== chrome.runtime.id || sender.url !== `${reviewPage}?id=${id}`) {
      sendResponse({ ok: false });
      return false;
    }
    if (msg.type === "SOLSHIELD_REVIEW_GET") {
      sendResponse({ ok: true, payload: pending.payload, verdict: pending.verdict });
    } else {
      sendResponse({ ok: true });
      pending.finish(msg.allow === true);
    }
    return false;
  }

  if (msg?.type === "SOLSHIELD_GET_POPUP_STATE") {
    getPopupState()
      .then((snapshot) => sendResponse({ ok: true, snapshot }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Popup state error",
        })
      );
    return true;
  }

  if (msg?.type === "SOLSHIELD_UPDATE_SETTINGS" && msg.settings) {
    saveSettings(msg.settings as Partial<SolShieldSettings>)
      .then((updated) => sendResponse({ ok: true, settings: updated }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Failed to save settings",
        })
      );
    return true;
  }

  if (msg?.type === "SOLSHIELD_CLEAR_HISTORY") {
    chrome.storage.local
      .set({ [HISTORY_KEY]: [] })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
