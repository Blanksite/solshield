import type { EvmRpcInspectionInput } from "../../src/lib/evm-tx-parser";
import type {
  ExtensionRequestKind,
  SignInInspectionInput,
} from "../../src/lib/extension-verdict";
import {
  createFrozenEthereumProxy,
  createFrozenProviderProxy,
  wrapEthereumProvider,
  wrapLegacyProvider,
  wrapWalletStandardWallet,
} from "./provider-wrapper";
import type { ProviderProtectionStatus } from "./types";
import {
  approvalFingerprint,
  importApprovalMacKey,
  verifyApprovalReceipt,
} from "./approval-receipts";

const BOOTSTRAP_ATTR = "data-solshield-init";
const BOOTSTRAP_EVENT = "__solshield_bootstrap_v1__";
const MAIN_READY_EVENT = "__solshield_main_ready_v1__";
const HEX_32_RE = /^[a-f0-9]{32}$/;
const HEX_64_RE = /^[a-f0-9]{64}$/;

(() => {
  const WIN = window as unknown as Record<string, unknown>;
  if (WIN.__SOLSHIELD_INJECT_ACTIVE__) return;
  WIN.__SOLSHIELD_INJECT_ACTIVE__ = true;

  // Snapshot native references at t0 before any page script executes
  const nativeDefineProperty = Object.defineProperty.bind(Object);
  const hasOwn = Object.hasOwn;
  const nativeGetOwnPropertyDescriptor =
    Object.getOwnPropertyDescriptor.bind(Object);
  const nativePostMessage = window.postMessage.bind(window);
  const nativeAddEventListener = window.addEventListener.bind(window);
  const nativeDispatchEvent = window.dispatchEvent.bind(window);
  const nativeDocAddEventListener = document.addEventListener.bind(document);
  const nativeDocRemoveEventListener = document.removeEventListener.bind(document);
  const nativeDocDispatchEvent = document.dispatchEvent.bind(document);
  const nativeGetAttribute = Function.prototype.call.bind(Element.prototype.getAttribute) as (
    el: Element,
    name: string
  ) => string | null;
  const nativeRemoveAttribute = Function.prototype.call.bind(Element.prototype.removeAttribute) as (
    el: Element,
    name: string
  ) => void;
  const nativeJsonParse = JSON.parse;
  const NativeEvent = Event;
  const NativePromise = Promise;
  const schedule = window.setTimeout.bind(window);
  const cancel = window.clearTimeout.bind(window);
  const postPortMessage = Function.prototype.call.bind(MessagePort.prototype.postMessage) as
    (port: MessagePort, message: unknown) => void;

  let bridgePort: MessagePort | null = null;
  let expectedPortNonce: string | null = null;
  let hmacKeyPromise: Promise<CryptoKey> | null = null;
  let bootstrapConsumed = false;
  const queuedMessages: unknown[] = [];
  const pendingDecisions = new Map<
    string,
    {
      resolve: (decision: {
        allow: boolean;
        documentId?: string;
        approvalMac?: string;
        reason?: string;
      }) => void;
    }
  >();
  const requestUuid = crypto.randomUUID?.bind(crypto);
  const remember = pendingDecisions.set.bind(pendingDecisions);
  const lookup = pendingDecisions.get.bind(pendingDecisions);
  const forget = pendingDecisions.delete.bind(pendingDecisions);

  // Receive ephemeral per-document HMAC key & port nonce synchronously at document_start
  // before the HTML parser executes any page script.
  const onBootstrap = () => {
    if (bootstrapConsumed) return;
    const root = document.documentElement;
    if (!root) return;
    const raw = nativeGetAttribute(root, BOOTSTRAP_ATTR);
    if (!raw) return;
    nativeRemoveAttribute(root, BOOTSTRAP_ATTR);
    nativeDocRemoveEventListener(BOOTSTRAP_EVENT, onBootstrap, true);
    bootstrapConsumed = true;
    try {
      const parsed = nativeJsonParse(raw) as { nonce?: unknown; secretHex?: unknown };
      if (
        typeof parsed?.nonce === "string" &&
        HEX_32_RE.test(parsed.nonce) &&
        typeof parsed?.secretHex === "string" &&
        HEX_64_RE.test(parsed.secretHex)
      ) {
        expectedPortNonce = parsed.nonce;
        hmacKeyPromise = importApprovalMacKey(parsed.secretHex, "verify").catch(() => null as unknown as CryptoKey);
      }
    } catch {
      // Fail closed if bootstrap payload is malformed
    }
  };
  nativeDocAddEventListener(BOOTSTRAP_EVENT, onBootstrap, true);
  nativeDocDispatchEvent(new NativeEvent(MAIN_READY_EVENT));

  const trackedStatus: ProviderProtectionStatus = {
    legacyProvidersWrapped: [],
    walletStandardWrapped: [],
    evmProvidersWrapped: [],
    frozenProviders: [],
    updatedAt: Date.now(),
  };

  function postToBridge(msg: unknown) {
    if (bridgePort) {
      postPortMessage(bridgePort, msg);
    } else {
      queuedMessages.push(msg);
    }
  }

  function flushQueuedToBridge() {
    if (!bridgePort || queuedMessages.length === 0) return;
    while (queuedMessages.length > 0) {
      const next = queuedMessages.shift();
      postPortMessage(bridgePort, next);
    }
  }

  function emitStatus() {
    trackedStatus.updatedAt = Date.now();
    postToBridge({
      type: "SOLSHIELD_PROVIDER_STATUS",
      status: {
        legacyProvidersWrapped: [...trackedStatus.legacyProvidersWrapped],
        walletStandardWrapped: [...trackedStatus.walletStandardWrapped],
        evmProvidersWrapped: [...(trackedStatus.evmProvidersWrapped || [])],
        frozenProviders: [...trackedStatus.frozenProviders],
        updatedAt: trackedStatus.updatedAt,
      },
    });
  }

  function addUnique(arr: string[], label: string) {
    if (!arr.includes(label)) {
      arr.push(label);
    }
  }

  async function interceptRequest(input: {
    walletName: string;
    walletMethod: ExtensionRequestKind;
    base64Transactions?: string[];
    evmRequest?: EvmRpcInspectionInput;
    signMessageBytesBase64?: string;
    signMessageFormat?: "bytes" | "string";
    signMessagePreviewText?: string;
    signInInput?: SignInInspectionInput;
  }): Promise<{ allow: boolean; reason?: string }> {
    if (!requestUuid || !hmacKeyPromise) {
      return {
        allow: false,
        reason: "SolShield could not verify a secure review channel for this tab.",
      };
    }
    const requestId = requestUuid();
    const payload = { ...input, requestId, originUrl: window.location.href, hostname: window.location.hostname };
    const fingerprint = await approvalFingerprint(payload);
    return new NativePromise((resolve) => {
      const timer = schedule(() => {
        forget(requestId);
        resolve({ allow: false, reason: "SolShield wallet review timed out." });
      }, 120000);

      remember(requestId, {
        resolve: (res) => {
          cancel(timer);
          if (!res.allow || !res.documentId || !res.approvalMac || !hmacKeyPromise) {
            resolve({ allow: false, reason: res.reason });
            return;
          }
          // Cryptographically verify the single-use HMAC-SHA256 receipt issued by
          // the isolated background service worker for this exact request & document.
          hmacKeyPromise
            .then((key) =>
              key
                ? verifyApprovalReceipt(
                    key,
                    res.approvalMac!,
                    res.documentId!,
                    requestId,
                    fingerprint
                  )
                : false
            )
            .then((verified) => {
              resolve({
                allow: verified,
                reason: verified
                  ? undefined
                  : "SolShield could not verify this approval receipt. Submit the request again.",
              });
            })
            .catch(() => {
              resolve({
                allow: false,
                reason: "The extension could not verify this review.",
              });
            });
        },
      });

      postToBridge({
        type: "SOLSHIELD_INTERCEPT_REQUEST",
        payload,
      });
    });
  }

  function attachBridgePort(port: MessagePort) {
    bridgePort = port;
    port.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (event.isTrusted && hasOwn(data, "type") && data.type === "SOLSHIELD_INTERCEPT_DECISION" &&
          hasOwn(data, "requestId") && typeof data.requestId === "string" && hasOwn(data, "allow")) {
        const entry = lookup(data.requestId);
        if (entry) {
          forget(data.requestId);
          entry.resolve({
            allow: data.allow === true,
            documentId:
              hasOwn(data, "documentId") && typeof data.documentId === "string"
                ? data.documentId
                : undefined,
            approvalMac:
              hasOwn(data, "approvalMac") && typeof data.approvalMac === "string"
                ? data.approvalMac
                : undefined,
            reason: data.errorMessage || data.verdict?.headline,
          });
        }
      }
    };
    postPortMessage(port, { type: "SOLSHIELD_PORT_ACK" });
    flushQueuedToBridge();
    emitStatus();
  }

  nativeAddEventListener("message", (event: MessageEvent) => {
    if (!event.isTrusted || event.source !== window) return;
    if (
      event.data && typeof event.data === "object" && hasOwn(event.data, "source") && hasOwn(event.data, "nonce") &&
      event.data.source === "SOLSHIELD_PORT_INIT" &&
      event.ports?.[0] &&
      !bridgePort &&
      expectedPortNonce !== null &&
      event.data.nonce === expectedPortNonce
    ) {
      expectedPortNonce = null;
      attachBridgePort(event.ports[0]);
    }
  });

  // Notify ISOLATED world if MAIN executed before content script installed MessageChannel
  nativePostMessage({ source: "SOLSHIELD_MAIN_READY" }, "*");

  function tryWrapSlotProvider(
    holder: Record<string, unknown>,
    key: string,
    label: string
  ): boolean {
    const obj = holder[key];
    if (!obj) return false;
    const res = wrapLegacyProvider(obj, label, { interceptRequest });
    if (res.status === "WRAPPED") {
      addUnique(trackedStatus.legacyProvidersWrapped, label);
      return true;
    }
    if (res.status === "LIMITED_FROZEN") {
      // Fallback: wrap frozen provider with an ES6 Proxy if the host property itself is replaceable
      const desc = nativeGetOwnPropertyDescriptor(holder, key);
      if (!Object.isFrozen(holder) && (!desc || desc.configurable || desc.writable)) {
        try {
          const proxied = createFrozenProviderProxy(obj as object, label, {
            interceptRequest,
          });
          if (!desc || desc.configurable) {
            nativeDefineProperty(holder, key, {
              value: proxied,
              writable: true,
              configurable: true,
              enumerable: desc ? desc.enumerable : true,
            });
          } else {
            holder[key] = proxied;
          }
          addUnique(trackedStatus.legacyProvidersWrapped, `${label} (Proxy)`);
          return true;
        } catch {
          // fall through to frozen reporting below
        }
      }
      addUnique(trackedStatus.frozenProviders, `${label} (Frozen)`);
      return true;
    }
    return false;
  }

  function tryWrapEvmProvider(
    holder: Record<string, unknown>,
    key: string,
    label: string
  ): boolean {
    const obj = holder[key];
    if (!obj) return false;
    const res = wrapEthereumProvider(obj, label, { interceptRequest });
    if (!trackedStatus.evmProvidersWrapped) {
      trackedStatus.evmProvidersWrapped = [];
    }
    if (res.status === "WRAPPED") {
      addUnique(trackedStatus.evmProvidersWrapped, label);
      return true;
    }
    if (res.status === "LIMITED_FROZEN") {
      const desc = nativeGetOwnPropertyDescriptor(holder, key);
      if (!Object.isFrozen(holder) && (!desc || desc.configurable || desc.writable)) {
        try {
          const proxied = createFrozenEthereumProxy(obj as object, label, {
            interceptRequest,
          });
          if (!desc || desc.configurable) {
            nativeDefineProperty(holder, key, {
              value: proxied,
              writable: true,
              configurable: true,
              enumerable: desc ? desc.enumerable : true,
            });
          } else {
            holder[key] = proxied;
          }
          addUnique(trackedStatus.evmProvidersWrapped, `${label} (Proxy)`);
          return true;
        } catch {
          // fall through to frozen status
        }
      }
      addUnique(trackedStatus.frozenProviders, `${label} EVM (Frozen)`);
      return true;
    }
    return false;
  }

  function inspectAndWrapLegacyProviders() {
    let updated = false;
    const phantomObj = WIN.phantom as Record<string, unknown> | undefined;
    if (phantomObj && typeof phantomObj === "object") {
      if (tryWrapSlotProvider(phantomObj, "solana", "Phantom")) {
        updated = true;
      }
      if (tryWrapEvmProvider(phantomObj, "ethereum", "Phantom EVM")) {
        updated = true;
      }
    }
    for (const [key, label] of [
      ["solana", "Solana"],
      ["solflare", "Solflare"],
      ["backpack", "Backpack"],
      ["glow", "Glow"],
    ] as const) {
      if (tryWrapSlotProvider(WIN, key, label)) {
        updated = true;
      }
    }
    for (const [key, label] of [
      ["ethereum", "EIP-1193"],
      ["rabby", "Rabby"],
      ["coinbaseWalletExtension", "Coinbase"],
      ["okxwallet", "OKX EVM"],
    ] as const) {
      if (tryWrapEvmProvider(WIN, key, label)) {
        updated = true;
      }
    }

    if (updated) emitStatus();
  }

  function installConfigurableTrap(
    propName: string,
    label: string,
    family: "solana" | "evm" = "solana"
  ) {
    const existingDesc = nativeGetOwnPropertyDescriptor(window, propName);
    if (existingDesc && !existingDesc.configurable) {
      inspectAndWrapLegacyProviders();
      return;
    }

    let internalVal = WIN[propName];
    if (internalVal) {
      inspectAndWrapLegacyProviders();
    }

    try {
      nativeDefineProperty(window, propName, {
        configurable: true,
        enumerable: true,
        get() {
          return internalVal;
        },
        set(nextVal: unknown) {
          internalVal = nextVal;
          if (nextVal) {
            if (propName === "phantom") {
              inspectAndWrapLegacyProviders();
            } else if (family === "evm") {
              const res = wrapEthereumProvider(nextVal, label, {
                interceptRequest,
              });
              if (!trackedStatus.evmProvidersWrapped) {
                trackedStatus.evmProvidersWrapped = [];
              }
              if (res.status === "WRAPPED") {
                addUnique(trackedStatus.evmProvidersWrapped, label);
                emitStatus();
              } else if (res.status === "LIMITED_FROZEN") {
                internalVal = createFrozenEthereumProxy(
                  nextVal as object,
                  label,
                  { interceptRequest }
                );
                addUnique(trackedStatus.evmProvidersWrapped, `${label} (Proxy)`);
                emitStatus();
              }
            } else {
              const res = wrapLegacyProvider(nextVal, label, {
                interceptRequest,
              });
              if (res.status === "WRAPPED") {
                addUnique(trackedStatus.legacyProvidersWrapped, label);
                emitStatus();
              } else if (res.status === "LIMITED_FROZEN") {
                internalVal = createFrozenProviderProxy(
                  nextVal as object,
                  label,
                  { interceptRequest }
                );
                addUnique(trackedStatus.legacyProvidersWrapped, `${label} (Proxy)`);
                emitStatus();
              }
            }
          }
        },
      });
    } catch {
      // Ignore if host browser restricts global window trap
    }
  }

  function wrapStandardWalletEntry(wallet: unknown): unknown {
    const res = wrapWalletStandardWallet(wallet, { interceptRequest });
    const walletName =
      wallet && typeof wallet === "object" && "name" in wallet
        ? String((wallet as { name?: string }).name || "WalletStandard")
        : "WalletStandard";

    if (res.status === "WRAPPED") {
      addUnique(trackedStatus.walletStandardWrapped, walletName);
      emitStatus();
    } else if (res.status === "LIMITED_FROZEN") {
      addUnique(
        trackedStatus.frozenProviders,
        `${walletName} (WalletStandard Frozen)`
      );
      emitStatus();
    }
    return wallet;
  }

  const wrappedRegisterApis = new WeakSet<object>();
  function wrapRegisterApi(api: { register?: (...wallets: unknown[]) => unknown }) {
    if (!api || typeof api.register !== "function" || wrappedRegisterApis.has(api)) {
      return api;
    }
    const origRegister = api.register;
    const desc = nativeGetOwnPropertyDescriptor(api, "register");
    if (!desc || desc.configurable || desc.writable) {
      try {
        wrappedRegisterApis.add(api);
        const patchedRegister = function (
          this: unknown,
          ...wallets: unknown[]
        ) {
          const safeWallets = wallets.map((w) => wrapStandardWalletEntry(w));
          return origRegister.apply(this || api, safeWallets);
        };
        if (!desc || desc.configurable) {
          nativeDefineProperty(api, "register", {
            value: patchedRegister,
            writable: true,
            configurable: true,
            enumerable: true,
          });
        } else {
          api.register = patchedRegister;
        }
      } catch {
        // Fallback silently if register API object is frozen
      }
    }
    return api;
  }

  // Hook Wallet Standard event registration paths in MAIN world
  const wrappedCallbacks = new WeakSet<Function>();
  function patchWalletStandardEvent(event: Event): Event {
    const customEvent = event as CustomEvent;
    if (event.type === "wallet-standard:app-ready" && customEvent.detail) {
      if (typeof customEvent.detail === "object") {
        wrapRegisterApi(
          customEvent.detail as { register?: (...w: unknown[]) => unknown }
        );
      }
    } else if (
      event.type === "wallet-standard:register-wallet" &&
      typeof customEvent.detail === "function" &&
      !wrappedCallbacks.has(customEvent.detail)
    ) {
      const origWalletRegisterCb = customEvent.detail as (
        api: { register: (...wallets: unknown[]) => unknown }
      ) => unknown;
      const interceptedCb = function (api: {
        register: (...wallets: unknown[]) => unknown;
      }) {
        wrapRegisterApi(api);
        return origWalletRegisterCb(api);
      };
      wrappedCallbacks.add(interceptedCb);
      const detailDesc = nativeGetOwnPropertyDescriptor(customEvent, "detail");
      if (!detailDesc || detailDesc.configurable) {
        try {
          nativeDefineProperty(customEvent, "detail", {
            value: interceptedCb,
            configurable: true,
          });
        } catch {
          // ignore read-only CustomEvent
        }
      }
    }
    return event;
  }

  function wrapEip6963Event(event: Event): Event {
    if (event.type !== "eip6963:announceProvider") return event;
    const customEvent = event as CustomEvent<{
      info?: { name?: string };
      provider?: unknown;
    }>;
    const detail = customEvent.detail;
    if (!detail || typeof detail !== "object" || !detail.provider) return event;
    const label = String(detail.info?.name || "EIP-6963");
    const res = wrapEthereumProvider(detail.provider, label, {
      interceptRequest,
    });
    if (!trackedStatus.evmProvidersWrapped) {
      trackedStatus.evmProvidersWrapped = [];
    }
    if (res.status === "WRAPPED") {
      addUnique(trackedStatus.evmProvidersWrapped, `${label} (6963)`);
      emitStatus();
      return event;
    }
    if (res.status === "LIMITED_FROZEN") {
      const proxied = createFrozenEthereumProxy(
        detail.provider as object,
        label,
        { interceptRequest }
      );
      try {
        if (!Object.isFrozen(detail)) {
          (detail as { provider: unknown }).provider = proxied;
          addUnique(trackedStatus.evmProvidersWrapped, `${label} (6963 Proxy)`);
          emitStatus();
          return event;
        }
        const clone = new CustomEvent("eip6963:announceProvider", {
          detail: Object.freeze({ info: detail.info, provider: proxied }),
        });
        addUnique(trackedStatus.evmProvidersWrapped, `${label} (6963 Proxy)`);
        emitStatus();
        return clone;
      } catch {
        // leave original frozen detail untouched
      }
    }
    return event;
  }

  try {
    window.dispatchEvent = function (event: Event): boolean {
      patchWalletStandardEvent(event);
      const patchedEv = wrapEip6963Event(event);
      return nativeDispatchEvent(patchedEv);
    };
  } catch {
    // ignore if non-writable
  }

  try {
    const origAddListener = nativeAddEventListener;
    window.addEventListener = function (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions
    ) {
      if (!listener) return;
      if (
        type === "wallet-standard:register-wallet" ||
        type === "wallet-standard:app-ready" ||
        type === "eip6963:announceProvider"
      ) {
        const wrappedListener: EventListener = (ev: Event) => {
          patchWalletStandardEvent(ev);
          const safeEv = wrapEip6963Event(ev);
          if (typeof listener === "function") {
            listener.call(window, safeEv);
          } else {
            listener.handleEvent(safeEv);
          }
        };
        return origAddListener(type, wrappedListener, options);
      }
      return origAddListener(type, listener, options);
    } as typeof window.addEventListener;
  } catch {
    // ignore if non-writable
  }

  // Install legacy traps and run periodic discovery for wallets injecting via Object.defineProperty
  installConfigurableTrap("solana", "Solana");
  installConfigurableTrap("phantom", "Phantom");
  installConfigurableTrap("solflare", "Solflare");
  installConfigurableTrap("backpack", "Backpack");
  installConfigurableTrap("glow", "Glow");
  installConfigurableTrap("ethereum", "EIP-1193", "evm");
  installConfigurableTrap("rabby", "Rabby", "evm");
  installConfigurableTrap("coinbaseWalletExtension", "Coinbase", "evm");
  installConfigurableTrap("okxwallet", "OKX EVM", "evm");

  inspectAndWrapLegacyProviders();
  let polls = 0;
  const pollTimer = setInterval(() => {
    polls++;
    inspectAndWrapLegacyProviders();
    if (polls >= 40) {
      clearInterval(pollTimer);
    }
  }, 150);

  nativeAddEventListener("DOMContentLoaded", inspectAndWrapLegacyProviders);
  nativeAddEventListener("load", inspectAndWrapLegacyProviders);
})();
