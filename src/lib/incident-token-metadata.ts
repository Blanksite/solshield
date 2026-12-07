import { decodeAbiString, type EvmChainConfig, type evmRpcCall } from "./evm-security";

export interface ReceiptToken {
  decimals?: number;
  currentDecimals?: number;
  name?: string;
  symbol?: string;
  currentLabel?: boolean;
}

// A receipt's block hash identifies immutable state. Keep only historical fields;
// a subsequent lookup may fill a missing field without downgrading earlier evidence.
const historyByRpc = new WeakMap<typeof evmRpcCall, Map<string, ReceiptToken>>();
const historicalCacheLimit = 512;

const selectors = { decimals: "0x313ce567", name: "0x06fdde03", symbol: "0x95d89b41" } as const;
type Field = keyof typeof selectors;

// Accept the standard ABI string and older bytes32 labels. A token controls its
// metadata, so keep links, invisible characters and arbitrary markup out of reports.
function label(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string" || value.length > 514 || !/^0x(?:[\da-f]{2})+$/i.test(value)) return;
  const hex = value.slice(2);
  if (hex.length === 64) {
    const bytes = Buffer.from(hex, "hex");
    const end = bytes.indexOf(0);
    if (end >= 0 && bytes.subarray(end).some(byte => byte !== 0)) return;
  } else {
    if (hex.length < 192 || BigInt("0x" + hex.slice(0, 64)) !== 32n) return;
    const bytes = Number(BigInt("0x" + hex.slice(64, 128)));
    if (bytes < 1 || bytes > 128 || hex.length !== 128 + 64 * Math.ceil(bytes / 32)) return;
    if (Buffer.from(hex.slice(128, 128 + 2 * bytes), "hex").includes(0) || !/^0*$/.test(hex.slice(128 + 2 * bytes))) return;
  }
  const text = decodeAbiString(value);
  if (!text || text.length > limit || !/^[\p{L}\p{N}\p{M} .$_+()\-]+$/u.test(text)) return;
  return text;
}

function precision(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^0x[\da-f]{64}$/i.test(value)) return;
  const parsed = BigInt(value);
  return parsed <= 255n ? Number(parsed) : undefined;
}

export async function receiptTokenMetadata(
  contracts: string[], chain: EvmChainConfig, endpoint: string, block: { blockNumber: string; blockHash: string },
  rpc: typeof evmRpcCall, deadline: number,
): Promise<Map<string, ReceiptToken>> {
  const history = historyByRpc.get(rpc) ?? new Map<string, ReceiptToken>();
  historyByRpc.set(rpc, history);
  const key = (contract: string) => [chain.chainId, block.blockHash.toLowerCase(), contract].join("/");
  const tokens = new Map<string, ReceiptToken>(contracts.map(contract => [contract, { ...history.get(key(contract)) }]));
  const known = new Set(chain.canonicalTokens.map(token => token.address.toLowerCase()));
  if (!tokens.size || !/^0x[\da-f]{1,16}$/i.test(block.blockNumber)) return tokens;

  async function call<T>(url: string, method: string, params: unknown[]) {
    const remaining = deadline - Date.now();
    if (remaining < 1) return null;
    return rpc<T>([url], method, params, { timeoutMs: Math.min(3000, remaining) }).catch(() => null);
  }
  function missing(contract: string, token: ReceiptToken): Field[] {
    const fields: Field[] = [];
    if (token.decimals === undefined) fields.push("decimals");
    if (!known.has(contract)) {
      if (!token.name) fields.push("name");
      if (!token.symbol) fields.push("symbol");
    }
    return fields;
  }
  async function read(url: string, blockTag: string) {
    await Promise.all(Array.from(tokens).flatMap(([contract, token]) =>
      missing(contract, token).map(async field => {
        const result = await call<string>(url, "eth_call", [{ to: contract, data: selectors[field] }, blockTag]);
        if (field === "decimals") {
          const parsed = precision(result);
          if (parsed === undefined) return;
          if (blockTag === "latest") token.currentDecimals = parsed;
          else token.decimals = parsed;
        } else {
          const text = label(result, field === "symbol" ? 24 : 80);
          if (text) {
            token[field] = text;
            if (blockTag === "latest") token.currentLabel = true;
          }
        }
      })
    ));
  }

  const incomplete = () => Array.from(tokens).some(([contract, token]) => missing(contract, token).length > 0);
  if (!incomplete()) return tokens;
  await read(endpoint, block.blockNumber);
  const archives = chain.key === "bsc"
    ? ["https://bnb-mainnet.g.alchemy.com/public", "https://bsc-mainnet.public.blastapi.io"]
    : chain.rpcUrls.filter(url => url !== endpoint).slice(0, 1);
  for (const archive of archives) {
    if (!incomplete() || Date.now() >= deadline) break;
    // Establish the same mined block on the second endpoint before trusting its historical state.
    const [id, header] = await Promise.all([
      call<string>(archive, "eth_chainId", []),
      call<{ hash: string }>(archive, "eth_getBlockByNumber", [block.blockNumber, false]),
    ]);
    if (typeof id === "string" && /^0x[\da-f]+$/i.test(id) && BigInt(id) === BigInt(chain.chainId) &&
        typeof header?.hash === "string" && header.hash.toLowerCase() === block.blockHash.toLowerCase()) await read(archive, block.blockNumber);
  }
  for (const [contract, token] of tokens) {
    if (token.decimals === undefined && !token.name && !token.symbol) continue;
    const cacheKey = key(contract);
    const saved = { ...history.get(cacheKey), ...token };
    history.delete(cacheKey);
    history.set(cacheKey, saved);
    if (history.size > historicalCacheLimit) history.delete(history.keys().next().value!);
  }
  // Keep current decimals separate from the historical receipt; consumers can show a qualified estimate.
  await read(endpoint, "latest");
  return tokens;
}
