import bs58 from "bs58";
import { readBoundedJsonObject } from "./bounded-json";
import { inspectWatchPageWith, listWatchRows, readFinalizedSlot, readRpcWatchItem, type Checkpoint, type WatchRpc } from "./privacy-watch-page";
import { MAINNET_GENESIS } from "./rings-receipt-decode";
import { mainnetSignature } from "./rings-receipt-input";

export const PUBLIC_WATCH_RPC = "https://solana-rpc.publicnode.com";
const MAX_RETRY_MS = 600_000;
let genesisValidUntil = 0;

class WatchProviderError extends Error {
  constructor(message: string, readonly retryMs = 0) { super(message); }
}

function retryMillis(header: string | null) {
  if (!header) return 0;
  const wait = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(wait) ? 0 : Math.min(MAX_RETRY_MS, Math.max(0, wait));
}

export function browserWatchRetryDelay(error: unknown, consecutiveFailures: number) {
  const exponent = Math.min(5, Math.max(0, consecutiveFailures - 1));
  return Math.min(MAX_RETRY_MS, Math.max(30_000 * 2 ** exponent, error instanceof WatchProviderError ? error.retryMs : 0));
}

function browserRpc(signal: AbortSignal): WatchRpc {
  return async (method, params) => {
    signal.throwIfAborted();
    const limitedSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    try {
      const response = await fetch(PUBLIC_WATCH_RPC, {
        method: "POST", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: "error", signal: limitedSignal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        const message = response.status === 429 ? "PublicNode rate limit reached." :
          response.status === 403 ? "PublicNode declined this request." : "PublicNode is unavailable.";
        throw new WatchProviderError(message, retryMillis(response.headers.get("Retry-After")));
      }
      const limit = method === "getTransaction" ? 768 * 1024 : method === "getSignaturesForAddress" ? 96 * 1024 : 4096;
      const body = await readBoundedJsonObject(response, limit);
      if (body.jsonrpc !== "2.0" || body.id !== 1 || ("result" in body) === ("error" in body)) {
        throw new WatchProviderError("PublicNode returned an invalid RPC response.");
      }
      if ("error" in body) {
        const code = (body.error as {code?: number} | null)?.code;
        if (method === "getTransaction" && code === -32015) return { error: { code } };
        throw new WatchProviderError(code === 429 || code === -32429 ? "PublicNode rate limit reached." : "PublicNode could not complete this request.");
      }
      return { result: body.result };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof WatchProviderError) throw error;
      throw new WatchProviderError(limitedSignal.aborted ? "PublicNode timed out." : "Could not read the response from PublicNode.");
    }
  };
}

async function mainnet(signal: AbortSignal) {
  signal.throwIfAborted();
  const rpc = browserRpc(signal);
  if (Date.now() >= genesisValidUntil) {
    const network = await rpc("getGenesisHash", []);
    if (network.result !== MAINNET_GENESIS) throw new WatchProviderError("The provider did not identify Solana mainnet.");
    genesisValidUntil = Date.now() + 300_000;
  }
  return rpc;
}

export async function browserWatchSlot(signal: AbortSignal) {
  return readFinalizedSlot(await mainnet(signal));
}

export async function browserWatchPage(address: string, checkpoint: Checkpoint, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) || bs58.decode(address).length !== 32) throw new Error("Enter a valid public Solana address.");
  if (typeof checkpoint.initialized !== "boolean" || (checkpoint.startSlot !== undefined &&
      (!Number.isSafeInteger(checkpoint.startSlot) || checkpoint.startSlot < 0))) throw new Error("Invalid watch checkpoint.");
  for (const cursor of [checkpoint.head, checkpoint.pendingHead, checkpoint.before]) {
    if (cursor !== null && (typeof cursor !== "string" || mainnetSignature(cursor) !== cursor)) throw new Error("Invalid watch checkpoint.");
  }
  // A failed receipt leaves the entire page outstanding. Cancel sibling reads.
  const page = new AbortController();
  const rpc = await mainnet(AbortSignal.any([signal, page.signal]));
  try {
    return await inspectWatchPageWith(address, checkpoint,
      (target, cursor) => listWatchRows(rpc, target, cursor),
      (target, row) => readRpcWatchItem(rpc, target, row));
  } finally { page.abort(); }
}
