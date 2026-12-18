import { Transaction, VersionedTransaction } from "@solana/web3.js";
import type {
  EvmInterceptMethod,
  EvmRpcInspectionInput,
  EvmTransactionObjectInput,
} from "../../src/lib/evm-tx-parser";
import type {
  ExtensionRequestKind,
  SignInInspectionInput,
} from "../../src/lib/extension-verdict";

const cloneWalletData = structuredClone.bind(globalThis);
const legacyProviders = new WeakSet<object>();
const standardWallets = new WeakSet<object>();
const evmProviders = new WeakSet<object>();
const wrappedMethodsByIdentity = new WeakSet<Function>();

export const SOLSHIELD_WRAPPED_SYMBOL = Symbol.for("solshield.wrapped.v1");

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export interface ProviderWrapResult {
  status: "NOT_PRESENT" | "ALREADY_WRAPPED" | "WRAPPED" | "LIMITED_FROZEN";
  wrappedMethods: string[];
  frozenMethods: string[];
}

export interface InterceptorHooks {
  interceptRequest: (request: {
    walletName: string;
    walletMethod: ExtensionRequestKind;
    base64Transactions?: string[];
    evmRequest?: EvmRpcInspectionInput;
    signMessageBytesBase64?: string;
    signMessageFormat?: "bytes" | "string";
    signMessagePreviewText?: string;
    signInInput?: SignInInspectionInput;
  }) => Promise<{ allow: boolean; reason?: string }>;
  onStatusChange?: () => void;
}

async function approveBoundRequest(
  hooks: InterceptorHooks,
  readRequest: () => Parameters<InterceptorHooks["interceptRequest"]>[0],
  readContext: () => string
): Promise<void> {
  const request = readRequest();
  const original = JSON.stringify([request, readContext()]);
  const decision = await hooks.interceptRequest(request);
  if (!decision.allow) throw createUserRejectedError(decision.reason);
  if (JSON.stringify([readRequest(), readContext()]) !== original) {
    throw createUserRejectedError("Wallet request or account changed during review. Submit it again.");
  }
}

function providerContext(provider: object): string {
  const wallet = provider as Record<string, unknown>;
  return JSON.stringify([wallet.chainId, wallet.selectedAddress, String(wallet.publicKey ?? "")]);
}

function serializeCompleteBatch(txs: unknown[]): string[] {
  const serialized = txs.map(serializeTransactionLike);
  if (serialized.length === 0 || serialized.some((tx) => tx === null)) {
    throw createUserRejectedError("Every transaction must be available for review.");
  }
  return serialized as string[];
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === "function") {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...sub);
    }
    return globalThis.btoa(binary);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  throw new Error("No base64 encoder available in runtime.");
}

export function decodeUtf8Preview(bytes: Uint8Array): string {
  try {
    if (typeof TextDecoder !== "undefined") {
      return new TextDecoder("utf-8", { fatal: false })
        .decode(bytes)
        .slice(0, 260);
    }
  } catch {
    // ignore decode issues
  }
  return "";
}

/**
 * Serializes a Transaction, VersionedTransaction, or Uint8Array without mutating it.
 */
export function serializeTransactionLike(tx: unknown): string | null {
  if (!tx) return null;

  if (tx instanceof Uint8Array) {
    return uint8ArrayToBase64(tx);
  }

  if (ArrayBuffer.isView(tx)) {
    const view = new Uint8Array(tx.buffer, tx.byteOffset, tx.byteLength);
    return uint8ArrayToBase64(view);
  }

  if (typeof tx === "object") {
    const candidate = tx as {
      serialize?: (config?: {
        requireAllSignatures?: boolean;
        verifySignatures?: boolean;
      }) => Uint8Array;
    };

    if (typeof candidate.serialize === "function") {
      const targetForSerialize = (() => {
        const rec = candidate as Record<string, unknown>;
        if (Array.isArray(rec.signatures)) {
          try {
            return Object.assign(
              Object.create(Object.getPrototypeOf(candidate)),
              candidate,
              { signatures: [...rec.signatures] }
            ) as typeof candidate;
          } catch {
            return candidate;
          }
        }
        return candidate;
      })();

      try {
        const bytes = targetForSerialize.serialize!({
          requireAllSignatures: false,
          verifySignatures: false,
        });
        if (bytes instanceof Uint8Array) {
          return uint8ArrayToBase64(bytes);
        }
        if (ArrayBuffer.isView(bytes)) {
          const view = bytes as ArrayBufferView;
          return uint8ArrayToBase64(
            new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
          );
        }
      } catch {
        try {
          const bytes = targetForSerialize.serialize!();
          if (bytes instanceof Uint8Array) {
            return uint8ArrayToBase64(bytes);
          }
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function decodeBase58ToBytes(encoded: string): Uint8Array | null {
  if (!encoded || encoded.length < 32) return null;
  const bytes: number[] = [0];
  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded[i];
    const val = BASE58_ALPHABET.indexOf(ch);
    if (val < 0) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < encoded.length && encoded[i] === "1"; i++) {
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

function extractTxAsBase64(candidate: unknown): string | null {
  if (!candidate) return null;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    const b58 = decodeBase58ToBytes(trimmed);
    if (b58 && b58.length > 0) {
      return uint8ArrayToBase64(b58);
    }
    // Check base64 fallback
    if (/^[A-Za-z0-9+/=]{32,}$/.test(trimmed)) {
      return trimmed;
    }
    return null;
  }
  return serializeTransactionLike(candidate);
}

function extractSignInInput(raw: unknown): SignInInspectionInput | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw createUserRejectedError("Invalid sign-in input.");
  const rec = raw as Record<string, unknown>;
  const input: SignInInspectionInput = {};
  const fields = ["domain", "address", "statement", "uri", "version", "chainId", "nonce", "issuedAt",
    "expirationTime", "notBefore", "requestId"] as const;
  for (const key of Object.keys(rec)) {
    if (key !== "resources" && !fields.some(field => field === key)) throw createUserRejectedError("Unsupported sign-in field.");
  }
  for (const field of fields) {
    const value = rec[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > 8192) throw createUserRejectedError("Invalid sign-in field: " + field);
    input[field] = value;
  }
  if (rec.resources !== undefined) {
    if (!Array.isArray(rec.resources) || rec.resources.length > 64 ||
        !rec.resources.every(value => typeof value === "string" && value.length <= 8192)) {
      throw createUserRejectedError("Invalid sign-in resources.");
    }
    input.resources = [...rec.resources];
  }
  return input;
}

function messageInput(walletName: string, message: unknown) {
  const stringForm = typeof message === "string";
  const bytes = stringForm ? new TextEncoder().encode(message) : message;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 65_536) {
    throw createUserRejectedError("Wallet review supports text or byte messages up to 64 KiB.");
  }
  return {
    walletName, walletMethod: "signMessage" as const, signMessageBytesBase64: uint8ArrayToBase64(bytes),
    signMessagePreviewText: decodeUtf8Preview(bytes), signMessageFormat: stringForm ? "string" as const : "bytes" as const,
  };
}

type LegacySignMethod =
  | "signTransaction"
  | "signAndSendTransaction"
  | "signAllTransactions"
  | "signMessage"
  | "signIn"
  | "connect";

function detachTransaction(value: unknown): unknown {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  const encoded = serializeTransactionLike(value);
  if (!encoded || !value || typeof value !== "object") throw createUserRejectedError("Unsupported wallet transaction.");
  try {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const versioned = VersionedTransaction.deserialize(bytes);
    const decoded = versioned.version === "legacy" && !("version" in value) ? Transaction.from(bytes) : versioned;
    if (decoded instanceof Transaction) {
      const original = value as { lastValidBlockHeight?: number; minNonceContextSlot?: number };
      if (typeof original.lastValidBlockHeight === "number") decoded.lastValidBlockHeight = original.lastValidBlockHeight;
      if (typeof original.minNonceContextSlot === "number") decoded.minNonceContextSlot = original.minNonceContextSlot;
    }
    if (serializeTransactionLike(decoded) !== encoded) throw new Error("Transaction bytes changed.");
    return decoded;
  } catch {
    throw createUserRejectedError("The transaction could not be captured exactly for wallet review.");
  }
}

function makeDirectSolanaMethod(provider: object, original: Function, walletName: string, method: LegacySignMethod, hooks: InterceptorHooks) {
  return async (...args: unknown[]) => {
    const captured = args.map((value, i) => {
      if (i === 0 && (method === "signTransaction" || method === "signAndSendTransaction")) return detachTransaction(value);
      if (i === 0 && method === "signAllTransactions") {
        if (!Array.isArray(value)) throw createUserRejectedError("Expected a transaction batch.");
        return Array.from(value, detachTransaction);
      }
      const snapshot = cloneWalletData(value);
      rejectSharedMemory(snapshot, new WeakSet());
      return snapshot;
    });
    const initialContext = providerContext(provider);
    await approveBoundRequest(hooks, () => buildLegacyInterceptInput(walletName, method, captured), () => providerContext(provider));
    if (providerContext(provider) !== initialContext) throw createUserRejectedError("Wallet context changed during review.");
    return Reflect.apply(original, provider, captured);
  };
}

function buildLegacyInterceptInput(
  walletName: string,
  methodName: LegacySignMethod,
  args: unknown[]
): Parameters<InterceptorHooks["interceptRequest"]>[0] {
  if (methodName === "signTransaction" || methodName === "signAndSendTransaction") {
    return {
      walletName,
      walletMethod: methodName,
      base64Transactions: serializeCompleteBatch([args[0]]),
    };
  }
  if (methodName === "signAllTransactions") {
    const txList = Array.isArray(args[0]) ? args[0] : [];
    const serializedList = serializeCompleteBatch(txList);
    return {
      walletName,
      walletMethod: "signAllTransactions",
      base64Transactions: serializedList,
    };
  }
  if (methodName === "signMessage") {
    return messageInput(walletName, args[0]);
  }
  if (methodName === "signIn") {
    return {
      walletName,
      walletMethod: "signIn",
      signInInput: extractSignInInput(args[0]),
    };
  }
  return {
    walletName,
    walletMethod: "connect",
  };
}

function buildRpcRequestInterceptInput(
  walletName: string,
  rpcMethod: LegacySignMethod,
  params?: Record<string, unknown>
): Parameters<InterceptorHooks["interceptRequest"]>[0] {
  if (rpcMethod === "signTransaction" || rpcMethod === "signAndSendTransaction") {
    const txRaw = params?.transaction ?? params?.message;
    const b64 = extractTxAsBase64(txRaw);
    if (!b64) throw createUserRejectedError("The transaction must be available for review.");
    return {
      walletName,
      walletMethod: rpcMethod,
      base64Transactions: [b64],
    };
  }
  if (rpcMethod === "signAllTransactions") {
    const rawList = Array.isArray(params?.transactions)
      ? params.transactions
      : Array.isArray(params?.message)
      ? params.message
      : [];
    const serialized = rawList.map(extractTxAsBase64);
    if (serialized.length === 0 || serialized.some((item) => item === null)) {
      throw createUserRejectedError("Every transaction must be available for review.");
    }
    return {
      walletName,
      walletMethod: "signAllTransactions",
      base64Transactions: serialized as string[],
    };
  }
  if (rpcMethod === "signMessage") {
    return messageInput(walletName, params?.message);
  }
  if (rpcMethod === "signIn") {
    return {
      walletName,
      walletMethod: "signIn",
      signInInput: extractSignInInput(params),
    };
  }
  return {
    walletName,
    walletMethod: "connect",
  };
}

export function createUserRejectedError(message?: string): Error & { code: number } {
  const err = new Error(
    message || "SolShield Guard: Request rejected by user."
  ) as Error & { code: number };
  err.code = 4001;
  return err;
}

function tryMarkWrapped(target: object, registry: WeakSet<object>): boolean {
  registry.add(target);
  try {
    if (Object.isExtensible(target)) {
      Object.defineProperty(target, SOLSHIELD_WRAPPED_SYMBOL, {
        value: true,
        configurable: false,
        enumerable: false,
      });
      return true;
    }
  } catch {
    // ignore non-extensible objects
  }
  return false;
}

function canReplaceProperty(obj: Record<string, unknown>, key: string): boolean {
  if (Object.isFrozen(obj)) return false;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc) return Object.isExtensible(obj);
  if (desc.configurable) return true;
  if ("writable" in desc && desc.writable) return true;
  return false;
}

function assignMethod(
  obj: Record<string, unknown>,
  key: string,
  fn: unknown
): boolean {
  if (!canReplaceProperty(obj, key)) return false;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || desc.configurable) {
      Object.defineProperty(obj, key, {
        value: fn,
        writable: true,
        configurable: true,
        enumerable: desc ? desc.enumerable : true,
      });
      if (typeof fn === "function") wrappedMethodsByIdentity.add(fn);
      return true;
    }
    obj[key] = fn;
    const replaced = obj[key] === fn;
    if (replaced && typeof fn === "function") wrappedMethodsByIdentity.add(fn);
    return replaced;
  } catch {
    return false;
  }
}

export function wrapLegacyProvider(
  provider: unknown,
  walletName: string,
  hooks: InterceptorHooks
): ProviderWrapResult {
  if (!provider || (typeof provider !== "object" && typeof provider !== "function")) {
    return { status: "NOT_PRESENT", wrappedMethods: [], frozenMethods: [] };
  }

  const target = provider as Record<string, unknown>;
  if (legacyProviders.has(target)) {
    return { status: "ALREADY_WRAPPED", wrappedMethods: [], frozenMethods: [] };
  }

  const wrappedMethods: string[] = [];
  const frozenMethods: string[] = [];

  const signingMethods: LegacySignMethod[] = [
    "signTransaction",
    "signAndSendTransaction",
    "signAllTransactions",
    "signMessage",
    "signIn",
    "connect",
  ];

  for (const methodName of signingMethods) {
    const orig = target[methodName];
    if (typeof orig !== "function") continue;

    const wrapped = makeDirectSolanaMethod(target, orig, walletName, methodName, hooks);

    if (assignMethod(target, methodName, wrapped)) {
      wrappedMethods.push(methodName);
    } else {
      frozenMethods.push(methodName);
    }
  }

  // Also wrap EIP-1193 style `.request({ method, params })` when exposed by Phantom/Solflare
  const origRequest = target.request;
  if (typeof origRequest === "function") {
    const wrappedRequest = makeRpcRequest(target, origRequest, walletName, hooks, "solana");
    if (assignMethod(target, "request", wrappedRequest)) {
      wrappedMethods.push("request");
    } else {
      frozenMethods.push("request");
    }
  }

  if (frozenMethods.length > 0 && wrappedMethods.length === 0) {
    return { status: "LIMITED_FROZEN", wrappedMethods, frozenMethods };
  }

  if (wrappedMethods.length > 0) {
    tryMarkWrapped(target, legacyProviders);
  }

  return {
    status: frozenMethods.length > 0 ? "LIMITED_FROZEN" : "WRAPPED",
    wrappedMethods,
    frozenMethods,
  };
}

const INTERCEPTED_LEGACY_METHOD_SET = new Set<LegacySignMethod>([
  "signTransaction",
  "signAndSendTransaction",
  "signAllTransactions",
  "signMessage",
  "signIn",
  "connect",
]);

type RpcEnvelope = { method: string; params?: unknown };

function snapshotRpc(payload: unknown): RpcEnvelope {
  // structuredClone evaluates own data exactly once and detaches ordinary byte
  // views from their input. JSON-RPC has no shared-memory representation.
  const snapshot = cloneWalletData(payload) as RpcEnvelope;
  if (!snapshot || !Object.hasOwn(snapshot, "method") || typeof snapshot.method !== "string") {
    throw createUserRejectedError("A wallet RPC request must contain one method.");
  }
  rejectSharedMemory(snapshot, new WeakSet());
  return snapshot;
}

function rejectSharedMemory(value: unknown, seen: WeakSet<object>): void {
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  const buffer = ArrayBuffer.isView(value) ? value.buffer : value;
  if (typeof SharedArrayBuffer !== "undefined" && buffer instanceof SharedArrayBuffer) {
    throw createUserRejectedError("Shared memory cannot be included in a wallet review.");
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return;
  if (value instanceof Set || value instanceof Map) {
    throw createUserRejectedError("Wallet RPC parameters must be plain data.");
  }
  for (const child of Object.values(value)) rejectSharedMemory(child, seen);
}

async function reviewRpc(
  provider: object, walletName: string, hooks: InterceptorHooks,
  family: "solana" | "evm", request: RpcEnvelope
) {
  const method = request.method;
  if (family === "solana" && INTERCEPTED_LEGACY_METHOD_SET.has(method as LegacySignMethod)) {
    await approveBoundRequest(hooks,
      () => buildRpcRequestInterceptInput(walletName, method as LegacySignMethod, request.params as Record<string, unknown>),
      () => providerContext(provider));
  }
  if (family === "evm" && INTERCEPTED_EVM_METHOD_SET.has(method as EvmInterceptMethod)) {
    await approveBoundRequest(hooks,
      () => buildEvmRpcInterceptInput(walletName, method as EvmInterceptMethod, request.params, Reflect.get(provider, "chainId")),
      () => providerContext(provider));
  }
}

function makeRpcRequest(provider: object, original: Function, walletName: string, hooks: InterceptorHooks, family: "solana" | "evm") {
  return async (payload: unknown) => {
    const request = snapshotRpc(payload);
    const initialContext = providerContext(provider);
    await reviewRpc(provider, walletName, hooks, family, request);
    if (providerContext(provider) !== initialContext) throw createUserRejectedError("Wallet context changed during review.");
    return Reflect.apply(original, provider, [request]);
  };
}

function makeSendAsync(provider: object, original: Function, walletName: string, hooks: InterceptorHooks) {
  return (payload: unknown, callback: (err: unknown, result?: unknown) => void) => {
    // Copy at entry, including the JSON-RPC id and any provider-specific fields.
    let request: RpcEnvelope | RpcEnvelope[];
    try {
      const captured = cloneWalletData(payload);
      request = Array.isArray(captured) ? captured.map(snapshotRpc) : snapshotRpc(captured);
    } catch (error) {
      callback(error);
      return;
    }
    const items = Array.isArray(request) ? request : [request];
    const initialContext = providerContext(provider);
    void (async () => {
      for (const item of items) await reviewRpc(provider, walletName, hooks, "evm", item);
      if (providerContext(provider) !== initialContext) {
        throw createUserRejectedError("Wallet context changed during review.");
      }
      Reflect.apply(original, provider, [request, callback]);
    })().catch(error => callback(error));
  };
}

function makeEvmSend(provider: object, original: Function, walletName: string, hooks: InterceptorHooks) {
  const callbackTransport = makeSendAsync(provider, original, walletName, hooks);
  return (input: unknown, options?: unknown) => {
    if (typeof options === "function") {
      return callbackTransport(input, options as (error: unknown, result?: unknown) => void);
    }
    const stringForm = typeof input === "string";
    const request = snapshotRpc(stringForm ? { method: input, params: options } : input);
    const args = stringForm ? [request.method, request.params] : [request];
    if (!INTERCEPTED_EVM_METHOD_SET.has(request.method as EvmInterceptMethod)) {
      return Reflect.apply(original, provider, args);
    }
    if (!stringForm) throw createUserRejectedError("Use the asynchronous wallet request API for signing.");
    const initialContext = providerContext(provider);
    return (async () => {
      await reviewRpc(provider, walletName, hooks, "evm", request);
      if (providerContext(provider) !== initialContext) throw createUserRejectedError("Wallet context changed during review.");
      return Reflect.apply(original, provider, args);
    })();
  };
}

function createProviderFacade<T extends object>(
  provider: T, registry: WeakSet<object>, wrapMethod: (key: PropertyKey, method: Function) => Function
): T {
  const methods = new Map<PropertyKey, Function>();
  const facade: T = new Proxy(Object.create(null) as T, {
    get(_shell, key) {
      if (key === SOLSHIELD_WRAPPED_SYMBOL) return true;
      // Object reflection must operate on the facade rather than the wallet.
      if (typeof key === "string" && Object.prototype.hasOwnProperty.call(Object.prototype, key)) {
        return Reflect.get(Object.prototype, key, facade);
      }
      if (methods.has(key)) return methods.get(key);
      const value = Reflect.get(provider, key, provider);
      if (value === provider) return facade;
      if (typeof value !== "function") return value;
      const method = wrappedMethodsByIdentity.has(value) ? value.bind(provider) : wrapMethod(key, value);
      // Some wallet event methods return their receiver to support chaining.
      const forward = (...args: unknown[]) => {
        const result = Reflect.apply(method, provider, args);
        return result === provider ? facade : result;
      };
      methods.set(key, forward);
      return forward;
    },
    getOwnPropertyDescriptor(_shell, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(provider, key);
      if (!descriptor) return undefined;
      if (!("value" in descriptor)) {
        return {
          get: () => Reflect.get(facade, key), enumerable: descriptor.enumerable, configurable: true,
        };
      }
      return {
        value: Reflect.get(facade, key), enumerable: descriptor.enumerable,
        configurable: true, writable: false,
      };
    },
    ownKeys: () => Reflect.ownKeys(provider),
    has: (_shell, key) => Reflect.has(provider, key),
    set: (_shell, key, value) => Reflect.set(provider, key, value, provider),
    preventExtensions: () => false,
    defineProperty: () => false,
    setPrototypeOf: () => false,
  });
  registry.add(facade);
  return facade;
}

export function createFrozenProviderProxy<T extends object>(provider: T, walletName: string, hooks: InterceptorHooks): T {
  return createProviderFacade(provider, legacyProviders, (key, method) => {
    if (key === "request") return makeRpcRequest(provider, method, walletName, hooks, "solana");
    if (INTERCEPTED_LEGACY_METHOD_SET.has(key as LegacySignMethod)) {
      return makeDirectSolanaMethod(provider, method, walletName, key as LegacySignMethod, hooks);
    }
    return method.bind(provider);
  });
}

export interface WalletStandardFeatureSet {
  "solana:signTransaction"?: {
    version?: string;
    signTransaction: (...inputs: Array<{ transaction: Uint8Array }>) => Promise<unknown>;
  };
  "solana:signAndSendTransaction"?: {
    version?: string;
    signAndSendTransaction: (
      ...inputs: Array<{ transaction: Uint8Array }>
    ) => Promise<unknown>;
  };
  "solana:signAllTransactions"?: {
    version?: string;
    signAllTransactions?: (
      ...inputs: Array<{ transaction: Uint8Array }>
    ) => Promise<unknown>;
  };
  "solana:signMessage"?: {
    version?: string;
    signMessage: (...inputs: Array<{ message: Uint8Array }>) => Promise<unknown>;
  };
  "solana:signIn"?: {
    version?: string;
    signIn: (...inputs: unknown[]) => Promise<unknown>;
  };
  "standard:connect"?: {
    version?: string;
    connect: (input?: unknown) => Promise<unknown>;
  };
}

export function wrapWalletStandardWallet(
  wallet: unknown,
  hooks: InterceptorHooks
): ProviderWrapResult {
  if (!wallet || typeof wallet !== "object") {
    return { status: "NOT_PRESENT", wrappedMethods: [], frozenMethods: [] };
  }

  const walletObj = wallet as {
    name?: string;
    features?: Record<string, Record<string, unknown>>;
    [SOLSHIELD_WRAPPED_SYMBOL]?: boolean;
  };

  if (standardWallets.has(walletObj)) {
    return { status: "ALREADY_WRAPPED", wrappedMethods: [], frozenMethods: [] };
  }

  const features = walletObj.features;
  if (!features || typeof features !== "object") {
    return { status: "NOT_PRESENT", wrappedMethods: [], frozenMethods: [] };
  }

  const walletName = walletObj.name || "WalletStandard";
  const wrappedMethods: string[] = [];
  const frozenMethods: string[] = [];

  const featureMap: Array<{
    featureKey: string;
    fnKey: string;
    kind: ExtensionRequestKind;
  }> = [
    {
      featureKey: "solana:signTransaction",
      fnKey: "signTransaction",
      kind: "signTransaction",
    },
    {
      featureKey: "solana:signAndSendTransaction",
      fnKey: "signAndSendTransaction",
      kind: "signAndSendTransaction",
    },
    {
      featureKey: "solana:signAllTransactions",
      fnKey: "signAllTransactions",
      kind: "signAllTransactions",
    },
    {
      featureKey: "solana:signMessage",
      fnKey: "signMessage",
      kind: "signMessage",
    },
    {
      featureKey: "solana:signIn",
      fnKey: "signIn",
      kind: "signIn",
    },
    {
      featureKey: "standard:connect",
      fnKey: "connect",
      kind: "connect",
    },
  ];

  for (const item of featureMap) {
    const featureObj = features[item.featureKey];
    if (!featureObj || typeof featureObj !== "object") continue;
    const origFn = featureObj[item.fnKey];
    if (typeof origFn !== "function") continue;

    const wrappedFn = async function (this: unknown, ...originalInputs: unknown[]) {
      if ((item.kind === "signMessage" || item.kind === "signIn") && originalInputs.length > 1) {
        throw createUserRejectedError("Request one message or sign-in at a time so each input can be reviewed.");
      }
      // Wallet Standard requires the original wallet-supplied account reference.
      // All caller-owned request data, including bytes and options, is copied.
      const inputs = item.kind === "connect" ? originalInputs : originalInputs.map(input => {
        if (input === undefined) return undefined;
        if (!input || typeof input !== "object") throw createUserRejectedError("Invalid wallet input.");
        const { account, ...fields } = input as Record<string, unknown>;
        const snapshot = cloneWalletData(fields);
        rejectSharedMemory(snapshot, new WeakSet());
        return account === undefined ? snapshot : { ...snapshot, account };
      });
      const invokeCtx = this && this !== globalThis ? this : featureObj;
      function readRequest(): Parameters<InterceptorHooks["interceptRequest"]>[0] {
        let requestPayload: Parameters<InterceptorHooks["interceptRequest"]>[0];

        if (
          item.kind === "signTransaction" ||
          item.kind === "signAndSendTransaction" ||
          item.kind === "signAllTransactions"
        ) {
          const serializedTxs = serializeCompleteBatch(inputs.map(
            (input) => (input as { transaction?: unknown } | undefined)?.transaction
          ));

          const methodToReport: ExtensionRequestKind =
            item.kind === "signTransaction" && serializedTxs.length > 1
              ? "signAllTransactions"
              : item.kind;

          requestPayload = {
            walletName,
            walletMethod: methodToReport,
            base64Transactions: serializedTxs,
          };
        } else if (item.kind === "signMessage") {
          requestPayload = messageInput(walletName, (inputs[0] as { message?: unknown } | undefined)?.message);
        } else if (item.kind === "signIn") {
          requestPayload = {
            walletName,
            walletMethod: "signIn",
            signInInput: extractSignInInput(inputs[0]),
          };
        } else {
          requestPayload = {
            walletName,
            walletMethod: "connect",
          };
        }

        return requestPayload;
      }

      await approveBoundRequest(hooks, readRequest, () => JSON.stringify(inputs.map((input) => {
        const context = input as { account?: { address?: string }; chain?: string } | null;
        return [context?.account?.address, context?.chain];
      })));

      return (origFn as (...args: unknown[]) => Promise<unknown>).apply(
        invokeCtx,
        inputs
      );
    };

    if (assignMethod(featureObj, item.fnKey, wrappedFn)) {
      wrappedMethods.push(item.featureKey);
    } else {
      frozenMethods.push(item.featureKey);
    }
  }

  if (wrappedMethods.length > 0 && frozenMethods.length === 0) {
    tryMarkWrapped(walletObj, standardWallets);
  }

  if (frozenMethods.length > 0) {
    return { status: "LIMITED_FROZEN", wrappedMethods, frozenMethods };
  }
  if (wrappedMethods.length === 0) {
    return { status: "NOT_PRESENT", wrappedMethods, frozenMethods };
  }
  return { status: "WRAPPED", wrappedMethods, frozenMethods };
}

const INTERCEPTED_EVM_METHOD_SET = new Set<EvmInterceptMethod>([
  "eth_sendTransaction",
  "wallet_sendCalls",
  "eth_signTypedData",
  "eth_signTypedData_v3",
  "eth_signTypedData_v4",
  "personal_sign",
  "eth_sign",
  "eth_requestAccounts",
  "wallet_requestPermissions",
]);

function isEvmAddressHex(val: unknown): val is string {
  return typeof val === "string" && /^0x[a-fA-F0-9]{40}$/.test(val.trim());
}

export function buildEvmRpcInterceptInput(
  walletName: string,
  method: EvmInterceptMethod,
  params: unknown,
  chainIdHint?: unknown
): Parameters<InterceptorHooks["interceptRequest"]>[0] {
  const arr = Array.isArray(params) ? params : [];
  let evmRequest: EvmRpcInspectionInput = {
    method,
    chainId:
      typeof chainIdHint === "string" || typeof chainIdHint === "number"
        ? chainIdHint
        : undefined,
  };

  if (method === "eth_requestAccounts") {
    evmRequest.accountAccessOnly = params === undefined || (Array.isArray(params) && params.length === 0);
  } else if (method === "eth_sendTransaction") {
    const rawTx = (arr[0] && typeof arr[0] === "object"
      ? arr[0]
      : {}) as EvmTransactionObjectInput;
    evmRequest = {
      ...evmRequest,
      // Keep the connected network and the transaction's network independently inspectable.
      chainId: evmRequest.chainId ?? rawTx.chainId,
      fromAddress: typeof rawTx.from === "string" ? rawTx.from : undefined,
      transactions: [rawTx],
    };
  } else if (method === "wallet_sendCalls") {
    const batch = (arr[0] && typeof arr[0] === "object" ? arr[0] : {}) as {
      chainId?: string | number;
      from?: string;
      calls?: EvmTransactionObjectInput[];
    };
    evmRequest = {
      ...evmRequest,
      chainId: batch.chainId ?? evmRequest.chainId,
      fromAddress: typeof batch.from === "string" ? batch.from : undefined,
      transactions: Array.isArray(batch.calls) ? batch.calls : [],
    };
  } else if (
    method === "eth_signTypedData" ||
    method === "eth_signTypedData_v3" ||
    method === "eth_signTypedData_v4"
  ) {
    let fromAddr: string | undefined;
    let typedPayload: unknown;
    if (isEvmAddressHex(arr[0]) && arr[1] !== undefined) {
      fromAddr = arr[0];
      typedPayload = arr[1];
    } else if (isEvmAddressHex(arr[1]) && arr[0] !== undefined) {
      fromAddr = arr[1];
      typedPayload = arr[0];
    } else {
      typedPayload = arr[1] ?? arr[0];
    }
    const typedDataJson =
      typeof typedPayload === "string"
        ? typedPayload
        : typedPayload && typeof typedPayload === "object"
          ? JSON.stringify(typedPayload)
          : "{}";
    evmRequest = {
      ...evmRequest,
      fromAddress: fromAddr,
      typedDataJson,
    };
  } else if (method === "personal_sign") {
    let msgCandidate: unknown = arr[0];
    let fromAddr: string | undefined;
    if (isEvmAddressHex(arr[0]) && typeof arr[1] === "string") {
      fromAddr = arr[0];
      msgCandidate = arr[1];
    } else if (isEvmAddressHex(arr[1])) {
      fromAddr = arr[1];
    }
    evmRequest = {
      ...evmRequest,
      fromAddress: fromAddr,
      messageHexOrText:
        typeof msgCandidate === "string" ? msgCandidate : String(msgCandidate ?? ""),
    };
  } else if (method === "eth_sign") {
    evmRequest = {
      ...evmRequest,
      fromAddress: isEvmAddressHex(arr[0]) ? arr[0] : undefined,
      messageHexOrText:
        typeof arr[1] === "string"
          ? arr[1]
          : typeof arr[0] === "string"
            ? arr[0]
            : undefined,
    };
  }

  return {
    walletName,
    walletMethod: method,
    evmRequest,
  };
}

/**
 * Wraps an EIP-1193 Ethereum provider's `.request()` and legacy `.sendAsync()` / `.send()`
 * methods so EVM swaps, ERC-20 approvals, Permit/Permit2 signatures, Seaport drains,
 * and blind `eth_sign` calls are audited before wallet execution.
 */
export function wrapEthereumProvider(
  provider: unknown,
  walletName: string,
  hooks: InterceptorHooks
): ProviderWrapResult {
  if (!provider || (typeof provider !== "object" && typeof provider !== "function")) {
    return { status: "NOT_PRESENT", wrappedMethods: [], frozenMethods: [] };
  }

  const target = provider as Record<string, unknown>;
  if (evmProviders.has(target)) {
    return { status: "ALREADY_WRAPPED", wrappedMethods: [], frozenMethods: [] };
  }

  const wrappedMethods: string[] = [];
  const frozenMethods: string[] = [];

  const origRequest = target.request;
  if (typeof origRequest === "function") {
    const wrappedRequest = makeRpcRequest(target, origRequest, walletName, hooks, "evm");
    if (assignMethod(target, "request", wrappedRequest)) {
      wrappedMethods.push("request");
    } else {
      frozenMethods.push("request");
    }
  }

  const origSendAsync = target.sendAsync;
  if (typeof origSendAsync === "function") {
    const wrappedSendAsync = makeSendAsync(target, origSendAsync, walletName, hooks);
    if (assignMethod(target, "sendAsync", wrappedSendAsync)) {
      wrappedMethods.push("sendAsync");
    } else {
      frozenMethods.push("sendAsync");
    }
  }

  const origSend = target.send;
  if (typeof origSend === "function") {
    if (assignMethod(target, "send", makeEvmSend(target, origSend, walletName, hooks))) wrappedMethods.push("send");
    else frozenMethods.push("send");
  }

  if (frozenMethods.length > 0 && wrappedMethods.length === 0) {
    return { status: "LIMITED_FROZEN", wrappedMethods, frozenMethods };
  }
  if (wrappedMethods.length > 0) {
    tryMarkWrapped(target, evmProviders);
  }
  if (wrappedMethods.length === 0) {
    return { status: "NOT_PRESENT", wrappedMethods, frozenMethods };
  }
  return {
    status: frozenMethods.length > 0 ? "LIMITED_FROZEN" : "WRAPPED",
    wrappedMethods,
    frozenMethods,
  };
}

/**
 * ES6 Proxy wrapper around Object.freeze()'d EIP-1193 Ethereum providers.
 */
export function createFrozenEthereumProxy<T extends object>(
  provider: T,
  walletName: string,
  hooks: InterceptorHooks
): T {
  return createProviderFacade(provider, evmProviders, (key, method) => {
    if (key === "request") return makeRpcRequest(provider, method, walletName, hooks, "evm");
    if (key === "send") return makeEvmSend(provider, method, walletName, hooks);
    if (key === "sendAsync") return makeSendAsync(provider, method, walletName, hooks);
    return method.bind(provider);
  });
}
