import { getTransactionDecoder } from "@solana/transactions";
import { getCompiledTransactionMessageDecoder } from "@solana/transaction-messages";
import { SHIELDED_POOL, ringWireBytes } from "./rings-inspector";
import { decodeFinalizedReceipt, type RingReceipt } from "./rings-receipt-decode";
import { mainnetSignature } from "./rings-receipt-input";

export const PAGE_SIZE = 12;
export interface Checkpoint { head: string | null; pendingHead: string | null; before: string | null; initialized: boolean; startSlot?: number }
export const initialCheckpoint: Checkpoint = { head: null, pendingHead: null, before: null, initialized: false };
export type SignatureRow = { signature: string; slot: number; err: unknown; confirmationStatus?: string | null };
export type WatchItem = Pick<RingReceipt, "signature" | "slot" | "feeSol" | "preview">;
export interface WatchView {
  address: string; alertsOn: boolean; lastCheck: number | null; checked: number; unsupported: number;
  issue: string | null; catchingUp: boolean; workerOnline: boolean; history: WatchItem[]; alerts: WatchItem[];
}

export type WatchRpc = (method: string, params: unknown[]) => Promise<{ result?: any; error?: { code?: number } }>;

export async function readFinalizedSlot(rpc: WatchRpc) {
  const response = await rpc("getSlot", [{ commitment: "finalized" }]);
  if (response.error || !Number.isSafeInteger(response.result) || response.result < 0) throw new Error("Finalized slot unavailable.");
  return response.result as number;
}

export async function listWatchRows(rpc: WatchRpc, address: string, checkpoint: Checkpoint): Promise<SignatureRow[]> {
  const response = await rpc("getSignaturesForAddress", [address, {
    commitment: "finalized", limit: PAGE_SIZE,
    ...(checkpoint.head ? { until: checkpoint.head } : {}), ...(checkpoint.before ? { before: checkpoint.before } : {}),
  }]);
  if (response.error || !Array.isArray(response.result) || response.result.length > PAGE_SIZE ||
      !response.result.every((row: SignatureRow) => row && typeof row === "object" && typeof row.signature === "string" &&
      mainnetSignature(row.signature) === row.signature && Number.isSafeInteger(row.slot) && row.slot >= 0 && "err" in row &&
      (row.confirmationStatus == null || row.confirmationStatus === "finalized"))) {
    throw new Error("Invalid finalized history.");
  }
  const rows = response.result as SignatureRow[];
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (seen.has(row.signature) || row.signature === checkpoint.before || row.signature === checkpoint.head ||
        (index > 0 && row.slot > rows[index - 1].slot)) throw new Error("Invalid finalized history order.");
    seen.add(row.signature);
  }
  return rows;
}

export async function readRpcWatchItem(rpc: WatchRpc, address: string, row: SignatureRow): Promise<WatchItem | "unsupported" | null> {
  const response = await rpc("getTransaction", [row.signature, {
    encoding: "base64", commitment: "finalized", maxSupportedTransactionVersion: 1,
  }]);
  if (response.error?.code === -32015) return "unsupported";
  const tx = response.result;
  if (response.error || !tx || tx.slot !== row.slot) throw new Error("Finalized receipt temporarily unavailable.");
  const decoded = decodeFinalizedReceipt(row.signature, tx);
  if (!("receipt" in decoded)) return null;
  const wire = getTransactionDecoder().decode(ringWireBytes(tx.transaction[0]));
  const msg = getCompiledTransactionMessageDecoder().decode(wire.messageBytes);
  const keys: readonly string[] = [...msg.staticAccounts, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  if (!keys.includes(address)) return null;
  const programs = msg.version === 1 ? msg.instructionHeaders.map(ix => ix.programAccountIndex) : msg.instructions.map(ix => ix.programAddressIndex);
  const inner = (tx.meta.innerInstructions ?? []) as { instructions: { programIdIndex: number }[] }[];
  const invokesRing = programs.some(i => keys[i] === SHIELDED_POOL) ||
    inner.some(group => group.instructions.some(ix => keys[ix.programIdIndex] === SHIELDED_POOL));
  return invokesRing ? decoded.receipt : null;
}

// Commit a whole page and its cursor together. The previous head stays fixed
// until every page of a burst has been inspected, including after a restart.
export async function inspectWatchPageWith(address: string, point: Checkpoint,
  list: (address: string, checkpoint: Checkpoint) => Promise<SignatureRow[]>,
  read: (address: string, row: SignatureRow) => Promise<WatchItem | "unsupported" | null>) {
  const rows = await list(address, point);
  const items: WatchItem[] = [];
  let unsupported = 0;
  for (let n = 0; n < rows.length; n += 3) {
    const results = await Promise.all(rows.slice(n, n + 3).map(row => row.err === null ? read(address, row) : null));
    for (const result of results) {
      if (result === "unsupported") unsupported++;
      else if (result) items.push(result);
    }
  }
  const head = point.pendingHead ?? rows[0]?.signature ?? point.head;
  const more = rows.length === PAGE_SIZE && (point.initialized || (point.startSlot !== undefined && rows[rows.length - 1].slot >= point.startSlot));
  const checkpoint: Checkpoint = more
    ? { ...point, pendingHead: head, before: rows[rows.length - 1].signature }
    : { initialized: true, head, pendingHead: null, before: null };
  return { items, checkpoint, checked: rows.length, unsupported, more };
}
