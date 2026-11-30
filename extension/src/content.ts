import type { ExtensionVerdict } from "../../src/lib/extension-verdict";
import type {
  InterceptDecisionResponse,
  InterceptRequestPayload,
  ProviderProtectionStatus,
} from "./types";

(() => {
  const WIN = window as unknown as Record<string, unknown>;
  if (WIN.__SOLSHIELD_CONTENT_ACTIVE__) return;
  WIN.__SOLSHIELD_CONTENT_ACTIVE__ = true;

  let activePort: MessagePort | null = null;
  let handshakeAcked = false;
  function setupMessageChannel() {
    if (handshakeAcked) return;
    const channel = new MessageChannel();
    const port1 = channel.port1;
    port1.onmessage = (event: MessageEvent) => {
      void handleInjectedMessage(event.data, port1);
    };
    window.postMessage({ source: "SOLSHIELD_PORT_INIT", extensionId: chrome.runtime.id }, "*", [channel.port2]);
  }

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== window) return;
    if (event.data?.source === "SOLSHIELD_MAIN_READY" && !handshakeAcked) {
      setupMessageChannel();
    }
  });

  setupMessageChannel();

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
        error?: string;
      }>({
        type: "SOLSHIELD_RUN_AUDIT",
        payload,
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
        errorMessage: allow ? undefined : "SolShield review declined or expired.",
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
