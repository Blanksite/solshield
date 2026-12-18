import type { ExtensionVerdict } from "../../src/lib/extension-verdict";
import { generateHexSecret } from "./approval-receipts";
import {
  detectClipboardOrPoisoningThreat,
  detectMaliciousBookmarkletOrPaste,
  extractWalletAddresses,
  type CopiedAddressRecord,
  type GuardAlert,
} from "./clipboard-bookmarklet-guard";
import type {
  InterceptDecisionResponse,
  InterceptRequestPayload,
  ProviderProtectionStatus,
} from "./types";

const BOOTSTRAP_ATTR = "data-solshield-init";
const BOOTSTRAP_EVENT = "__solshield_bootstrap_v1__";
const MAIN_READY_EVENT = "__solshield_main_ready_v1__";

(() => {
  const WIN = window as unknown as Record<string, unknown>;
  if (WIN.__SOLSHIELD_CONTENT_ACTIVE__) return;
  WIN.__SOLSHIELD_CONTENT_ACTIVE__ = true;

  // Per-document ephemeral secrets created at document_start before any page scripts run.
  const docSecretHex = generateHexSecret(32);
  const portNonce = generateHexSecret(16);

  let activePort: MessagePort | null = null;
  let bootstrapDelivered = false;
  let handshakeAcked = false;

  function openAuthenticatedChannel() {
    if (handshakeAcked) return;
    const channel = new MessageChannel();
    const port1 = channel.port1;
    port1.onmessage = (event: MessageEvent) => {
      void handleInjectedMessage(event.data, port1);
    };
    window.postMessage(
      { source: "SOLSHIELD_PORT_INIT", nonce: portNonce },
      "*",
      [channel.port2]
    );
  }

  function deliverBootstrapAndPort() {
    if (bootstrapDelivered) {
      if (!handshakeAcked) openAuthenticatedChannel();
      return;
    }
    const root = document.documentElement;
    if (!root) return;
    let consumed = false;
    try {
      root.setAttribute(
        BOOTSTRAP_ATTR,
        JSON.stringify({ nonce: portNonce, secretHex: docSecretHex })
      );
      document.dispatchEvent(new Event(BOOTSTRAP_EVENT));
      consumed = !root.hasAttribute(BOOTSTRAP_ATTR);
    } finally {
      root.removeAttribute(BOOTSTRAP_ATTR);
    }
    if (consumed) {
      bootstrapDelivered = true;
      openAuthenticatedChannel();
    }
  }

  document.addEventListener(
    MAIN_READY_EVENT,
    () => {
      deliverBootstrapAndPort();
    },
    true
  );

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== window) return;
    if (event.data?.source === "SOLSHIELD_MAIN_READY" && !handshakeAcked) {
      deliverBootstrapAndPort();
    }
  });

  deliverBootstrapAndPort();

  // --- Browser Guard v0.4.0: Anti-Bookmarklet & Clipboard/Address-Poisoning Shield ---
  const recentCopiedAddresses: CopiedAddressRecord[] = [];
  const MAX_RECENT_COPIED = 15;

  function showGuardAlertBanner(alert: GuardAlert, targetEl?: EventTarget | null) {
    try {
      const existing = document.getElementById("solshield-guard-alert-host");
      if (existing) existing.remove();

      const host = document.createElement("div");
      host.id = "solshield-guard-alert-host";
      host.style.cssText =
        "position:fixed;top:16px;right:16px;z-index:2147483647;max-width:420px;font-family:system-ui,-apple-system,sans-serif;";
      const shadow = host.attachShadow({ mode: "closed" });

      const box = document.createElement("div");
      box.style.cssText =
        "background:#14090c;color:#fee2e2;border:2px solid #ef4444;border-radius:14px;padding:14px 16px;box-shadow:0 18px 45px rgba(0,0,0,0.65);line-height:1.45;font-size:13px;";

      const title = document.createElement("div");
      title.textContent = `🛡 ${alert.headline}`;
      title.style.cssText =
        "font-weight:800;font-size:13px;letter-spacing:0.04em;color:#fca5a5;margin-bottom:6px;";

      const body = document.createElement("div");
      body.textContent = alert.detail;
      body.style.cssText = "color:#fecaca;font-size:12px;margin-bottom:10px;";

      const actions = document.createElement("div");
      actions.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";

      if (
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLTextAreaElement
      ) {
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.textContent = "Clear Field";
        clearBtn.style.cssText =
          "background:#ef4444;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:700;cursor:pointer;";
        clearBtn.addEventListener("click", () => {
          targetEl.value = "";
          targetEl.dispatchEvent(new Event("input", { bubbles: true }));
          host.remove();
        });
        actions.appendChild(clearBtn);
      }

      const dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.textContent = "Dismiss";
      dismissBtn.style.cssText =
        "background:transparent;color:#fecaca;border:1px solid rgba(254,202,202,0.35);border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;";
      dismissBtn.addEventListener("click", () => host.remove());
      actions.appendChild(dismissBtn);

      box.append(title, body, actions);
      shadow.appendChild(box);
      (document.documentElement || document.body)?.appendChild(host);
    } catch {
      // Never break host page DOM
    }
  }

  document.addEventListener(
    "copy",
    () => {
      try {
        const sel = window.getSelection()?.toString() ?? "";
        const extracted = extractWalletAddresses(sel);
        const now = Date.now();
        for (const item of extracted) {
          recentCopiedAddresses.unshift({
            address: item.address,
            family: item.family,
            copiedAt: now,
          });
        }
        if (recentCopiedAddresses.length > MAX_RECENT_COPIED) {
          recentCopiedAddresses.length = MAX_RECENT_COPIED;
        }
      } catch {
        // ignore
      }
    },
    true
  );

  document.addEventListener(
    "paste",
    (event: ClipboardEvent) => {
      try {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (!text) return;

        const scriptThreat = detectMaliciousBookmarkletOrPaste(text);
        if (scriptThreat) {
          showGuardAlertBanner(scriptThreat, event.target);
          return;
        }

        const addrThreat = detectClipboardOrPoisoningThreat({
          pastedText: text,
          recentCopied: recentCopiedAddresses,
        });
        if (addrThreat) {
          showGuardAlertBanner(addrThreat, event.target);
        }
      } catch {
        // ignore
      }
    },
    true
  );

  const inspectAnchorEvent = (event: Event) => {
    try {
      const el = event.target as HTMLElement | null;
      const anchor = el?.closest?.("a[href]") as HTMLAnchorElement | null;
      const href = anchor?.getAttribute("href") ?? "";
      if (!href || !/^javascript\s*:/i.test(href.trim())) return;
      const threat = detectMaliciousBookmarkletOrPaste(href);
      if (threat) {
        event.preventDefault();
        event.stopPropagation();
        showGuardAlertBanner(threat);
      }
    } catch {
      // ignore
    }
  };
  document.addEventListener("click", inspectAnchorEvent, true);
  document.addEventListener("dragstart", inspectAnchorEvent, true);

  async function handleInjectedMessage(data: unknown, sourcePort: MessagePort) {
    if (!data || typeof data !== "object") return;
    const msg = data as Record<string, unknown>;

    if (msg.type === "SOLSHIELD_PORT_ACK") {
      handshakeAcked = true;
      activePort = sourcePort;
      return;
    }

    if (msg.type === "SOLSHIELD_PROVIDER_STATUS") {
      const status = msg.status as ProviderProtectionStatus;
      try {
        await chrome.runtime.sendMessage({
          type: "SOLSHIELD_PROVIDER_STATUS",
          status,
        });
      } catch {
        // Ignore if service worker is inactive on non-wallet tabs
      }
      return;
    }

    if (msg.type === "SOLSHIELD_INTERCEPT_REQUEST") {
      const payload = msg.payload as InterceptRequestPayload;
      const decision = await processInterceptRequest(payload);
      const replyPort = sourcePort || activePort;
      replyPort?.postMessage({
        type: "SOLSHIELD_INTERCEPT_DECISION",
        ...decision,
      });
    }
  }

  async function processInterceptRequest(
    payload: InterceptRequestPayload
  ): Promise<InterceptDecisionResponse> {
    try {
      const auditResponse = await chrome.runtime.sendMessage<{
        ok: boolean;
        allow?: boolean;
        verdict?: ExtensionVerdict;
        documentId?: string;
        approvalMac?: string;
        error?: string;
        errorMessage?: string;
      }>({
        type: "SOLSHIELD_RUN_AUDIT",
        payload,
        docSecretHex,
      });

      if (!auditResponse?.ok || !auditResponse.verdict) {
        throw new Error(auditResponse?.error || "Extension audit failed.");
      }
      const allow = auditResponse.allow === true;
      return {
        requestId: payload.requestId,
        allow,
        userAction: allow ? "APPROVED" : "REJECTED",
        verdict: auditResponse.verdict,
        documentId: allow ? auditResponse.documentId : undefined,
        approvalMac: allow ? auditResponse.approvalMac : undefined,
        errorMessage: allow ? undefined : auditResponse.errorMessage ?? "SolShield review declined or expired.",
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "SolShield Guard internal error";
      return {
        requestId: payload.requestId,
        allow: false,
        userAction: "REJECTED",
        verdict: {
          decision: "BLOCK",
          riskScore: 85,
          headline: "SOLSHIELD GUARD COMMUNICATION ERROR",
          requiresTypedConfirmation: true,
          apiVerified: false,
          timeoutUnverified: true,
          walletMethod: payload.walletMethod,
          txCount: payload.base64Transactions?.length ?? 0,
          domainEvaluation: {
            hostname: payload.hostname,
            status: "UNVERIFIED",
            riskScore: 40,
            riskLevel: "MEDIUM",
            isAllowlisted: false,
            isPunycode: false,
            closestVerifiedBrand: null,
            matchedVerifiedDomain: null,
            reasons: [msg],
          },
          localReports: [],
          balanceDiffs: [],
          tokenAudits: [],
          reasons: [msg],
          veniceSummary: null,
          privacyAttestation: "Local safety fallback triggered.",
        },
        errorMessage: msg,
      };
    }
  }

})();
