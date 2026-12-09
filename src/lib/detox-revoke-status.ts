import { Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { EVM_CHAINS, evmRpcCall, type EvmChainKey } from "./evm-security";
import { resolveDetoxRpcCandidates, type DetoxCluster } from "./wallet-detox";

export type DetoxRevokeNetwork = `sol:${DetoxCluster}` | `evm:${EvmChainKey}`;
export type DetoxRevokeStatus = "pending" | "confirmed" | "failed";
export type DetoxRevokeReceipt = { hash: string; status: DetoxRevokeStatus };

export function isDetoxRevokeNetwork(network: string): network is DetoxRevokeNetwork {
  return network === "sol:mainnet" || network === "sol:devnet" ||
    (network.startsWith("evm:") && Object.hasOwn(EVM_CHAINS, network.slice(4)));
}

const evmHash = /^0x[\da-f]{64}$/i;

export function isDetoxRevokeHash(network: DetoxRevokeNetwork, hash: string) {
  if (network.startsWith("evm:")) return evmHash.test(hash);
  return /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(hash) && bs58.decode(hash).length === 64;
}

type EvmReceipt = { transactionHash?: unknown; blockHash?: unknown; status?: unknown };

function evmReceiptStatus(hash: string, receipt: EvmReceipt | null): DetoxRevokeStatus {
  if (typeof receipt?.transactionHash !== "string" || receipt.transactionHash.toLowerCase() !== hash.toLowerCase() ||
      typeof receipt.blockHash !== "string" || !evmHash.test(receipt.blockHash)) {
    return "pending";
  }
  if (receipt.status === "0x1") return "confirmed";
  if (receipt.status === "0x0") return "failed";
  return "pending";
}

async function evmStatuses(chainKey: EvmChainKey, hashes: string[], rpc: typeof evmRpcCall) {
  const chain = EVM_CHAINS[chainKey];
  const options = { timeoutMs: 1800 };
  const endpoints = chain.rpcUrls.slice(0, 3);
  const chainIds = await Promise.all(endpoints.map(endpoint => rpc<string>([endpoint], "eth_chainId", [], options)));
  const verified = endpoints.filter((_, index) => {
    const id = chainIds[index];
    return typeof id === "string" && /^0x[\da-f]+$/i.test(id) && BigInt(id) === BigInt(chain.chainId);
  });
  if (!verified.length) return hashes.map((): DetoxRevokeStatus => "pending");
  return Promise.all(hashes.map(async hash =>
    evmReceiptStatus(hash, await rpc<EvmReceipt>(verified, "eth_getTransactionReceipt", [hash], options))
  ));
}

async function solanaStatuses(cluster: DetoxCluster, hashes: string[]) {
  const statuses = new Map<string, DetoxRevokeStatus>();
  for (const url of resolveDetoxRpcCandidates(cluster)) {
    const pending = hashes.filter(hash => !statuses.has(hash));
    if (!pending.length) break;
    try {
      const connection = new Connection(url, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
        fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(2800) }),
      });
      const { value } = await connection.getSignatureStatuses(pending, { searchTransactionHistory: true });
      pending.forEach((hash, index) => {
        const result = value[index];
        if (result?.confirmationStatus === "confirmed" || result?.confirmationStatus === "finalized") {
          if (result.err === null) statuses.set(hash, "confirmed");
          else if (result.err) statuses.set(hash, "failed");
        }
      });
    } catch {
      // Leave unknown signatures pending and check the next configured RPC.
    }
  }
  return hashes.map(hash => statuses.get(hash) ?? "pending");
}

export async function readDetoxRevokeReceipts(
  network: DetoxRevokeNetwork,
  hashes: string[],
  rpc: typeof evmRpcCall = evmRpcCall
): Promise<DetoxRevokeReceipt[]> {
  const statuses = network.startsWith("evm:")
    ? await evmStatuses(network.slice(4) as EvmChainKey, hashes, rpc)
    : await solanaStatuses(network === "sol:devnet" ? "devnet" : "mainnet", hashes);
  return hashes.map((hash, index) => ({ hash, status: statuses[index] }));
}
