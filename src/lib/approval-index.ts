import { EVM_CHAINS, type EvmChainKey, isValidEvmAddress, normalizeEvmAddress } from "./evm-security";

/**
 * Looks up older ERC-20 approvals through GoPlus. Public RPC endpoints reject
 * wide log ranges, so approvals from months ago are invisible to a log scan.
 *
 * The index only suggests token and spender pairs. The caller must confirm each
 * pair with an on-chain allowance() read before showing it to anyone.
 */
export type ApprovalIndexStatus = "complete" | "partial" | "unavailable" | "unsupported";

export interface IndexedApproval {
  tokenAddress: string;
  spenderAddress: string;
  unlimited: boolean;
  hasBalance: boolean;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
}

/** Networks covered by the GoPlus approval endpoint. Optimism answers "Main chain does not exist!". */
const INDEXED_CHAINS: ReadonlySet<EvmChainKey> = new Set([
  "ethereum",
  "base",
  "arbitrum",
  "polygon",
  "bsc",
]);

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

export async function fetchApprovalIndex(
  owner: string,
  chainKey: EvmChainKey,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<{ status: ApprovalIndexStatus; approvals: IndexedApproval[] }> {
  if (!INDEXED_CHAINS.has(chainKey)) return { status: "unsupported", approvals: [] };
  const fetcher = options.fetchImpl ?? fetch;
  try {
    const res = await fetcher(
      `https://api.gopluslabs.io/api/v2/token_approval_security/${EVM_CHAINS[chainKey].chainId}?addresses=${normalizeEvmAddress(owner)}`,
      { signal: AbortSignal.timeout(options.timeoutMs ?? 20_000), cache: "no-store" }
    );
    if (!res.ok) return { status: "unavailable", approvals: [] };
    const payload = (await res.json()) as { code?: unknown; result?: unknown };
    // 1 is a complete answer and 2 is "partial data obtained". Everything else is an error.
    if ((payload?.code !== 1 && payload?.code !== 2) || !Array.isArray(payload.result)) {
      return { status: "unavailable", approvals: [] };
    }

    const approvals = new Map<string, IndexedApproval>();
    for (const token of payload.result) {
      if (typeof token?.token_address !== "string" || !isValidEvmAddress(token.token_address)) continue;
      const tokenAddress = normalizeEvmAddress(token.token_address);
      const decimals = Number(token.decimals);
      for (const item of Array.isArray(token.approved_list) ? token.approved_list : []) {
        if (typeof item?.approved_contract !== "string" || !isValidEvmAddress(item.approved_contract)) continue;
        const spenderAddress = normalizeEvmAddress(item.approved_contract);
        approvals.set(`${tokenAddress}:${spenderAddress}`, {
          tokenAddress,
          spenderAddress,
          unlimited: item.approved_amount === "Unlimited",
          hasBalance: Number(token.balance) > 0,
          symbol: text(token.token_symbol, 32),
          name: text(token.token_name, 64),
          decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 36 ? decimals : null,
        });
      }
    }
    return {
      status: payload.code === 1 ? "complete" : "partial",
      approvals: [...approvals.values()],
    };
  } catch {
    return { status: "unavailable", approvals: [] };
  }
}
