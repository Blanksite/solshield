import { displayUnits } from "./airdrop-effects";
import { isEvmTxHash, receiptRpc, type EvmIncidentReceipt } from "./evm-incident";
import { EVM_CHAINS } from "./evm-security";
import { incidentPublicFetch } from "./incident-public-http";
import { traceUsdc as bridgeUsdc, type TraceNetwork, type TraceReceipt } from "./incident-trace-types";

export const zeroAddress = "0x" + "0".repeat(40);
const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export { bridgeUsdc };

export type BridgeLog = { address: string; topics: string[]; data: string; instruction: string };
export type BridgeTransfer = { from: string; to: string; token: string; amount: bigint; instruction: string };
export type BridgeReceipt = TraceReceipt & { logs: BridgeLog[]; transfers: BridgeTransfer[] };
export type BridgeReceiptReader = (network: TraceNetwork, hash: string) => Promise<BridgeReceipt | null>;

export function evmAddress(value: unknown): string | null {
  return typeof value === "string" && /^0x[a-f\d]{40}$/i.test(value) ? value.toLowerCase() : null;
}

export function wordAddress(word: string | undefined): string | null {
  return word && /^0{24}[a-f\d]{40}$/i.test(word) ? "0x" + word.slice(24).toLowerCase() : null;
}

export function wordNumber(word: string | undefined): bigint | null {
  return word && /^[a-f\d]{64}$/i.test(word) ? BigInt("0x" + word) : null;
}

export function eventBytes(encoded: string, offsetWord: number) {
  const data = encoded.slice(2);
  const offset = wordNumber(data.slice(offsetWord * 64, (offsetWord + 1) * 64));
  if (offset === null || offset % 32n !== 0n || offset < BigInt((offsetWord + 1) * 32) || offset * 2n + 64n > BigInt(data.length)) return null;
  const start = Number(offset) * 2;
  const length = wordNumber(data.slice(start, start + 64));
  if (length === null || length * 2n > BigInt(data.length - start - 64)) return null;
  return "0x" + data.slice(start + 64, start + 64 + Number(length) * 2);
}

export function bridgeAmount(network: TraceNetwork, token: string, amount: bigint) {
  const usdc = bridgeUsdc[network];
  if (token !== usdc.contract) return amount + " raw units of " + token;
  const [whole, fraction] = displayUnits(amount, usdc.decimals).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "") + " USDC";
}

export async function bridgeJson(url: URL) {
  const response = await incidentPublicFetch(url, { cache: "no-store", signal: AbortSignal.timeout(3_800) });
  // A missing status is common when an ordinary transfer recipient is checked.
  if (response.status === 400 || response.status === 404) return null;
  if (!response.ok) throw new Error("Bridge data unavailable");
  return response.json() as Promise<unknown>;
}

export const readBridgeReceipt: BridgeReceiptReader = async (network, hash) => {
  if (!isEvmTxHash(hash)) return null;
  const config = EVM_CHAINS[network];
  const deadline = Date.now() + 6_500;
  for (const url of config.rpcUrls) {
    if (deadline <= Date.now()) break;
    const options = { timeoutMs: Math.min(3_150, deadline - Date.now()) };
    const [chainId, receipt] = await Promise.all([
      receiptRpc<string>([url], "eth_chainId", [], options),
      receiptRpc<EvmIncidentReceipt>([url], "eth_getTransactionReceipt", [hash], options),
    ]);
    if (chainId?.toLowerCase() !== config.chainIdHex || receipt?.transactionHash?.toLowerCase() !== hash ||
      !isEvmTxHash(receipt.blockHash) || receipt.status !== "0x1" || !Array.isArray(receipt.logs)) continue;
    const logs: BridgeLog[] = [];
    const transfers: BridgeTransfer[] = [];
    for (const [i, entry] of receipt.logs.slice(0, 256).entries()) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as { address?: unknown; topics?: unknown; data?: unknown; removed?: boolean };
      const address = evmAddress(row.address);
      if (!address || row.removed || !Array.isArray(row.topics) || !row.topics.every(isEvmTxHash) ||
        typeof row.data !== "string" || !/^0x(?:[a-f\d]{2})*$/i.test(row.data)) continue;
      const topics = row.topics.map(topic => topic.toLowerCase());
      const data = row.data.toLowerCase();
      const instruction = "log " + (i + 1);
      logs.push({ address, topics, data, instruction });
      if (topics.length !== 3 || topics[0] !== transferTopic) continue;
      const from = wordAddress(topics[1]?.slice(2));
      const to = wordAddress(topics[2]?.slice(2));
      const amount = wordNumber(data.slice(2));
      if (from && to && amount !== null && amount > 0n) transfers.push({ from, to, token: address, amount, instruction });
    }
    return { network, hash, logs, transfers };
  }
  return null;
};

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
