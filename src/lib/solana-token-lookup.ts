import {
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

export type SolanaJsonRpcCaller = <T>(
  method: string,
  params: unknown[]
) => Promise<T | null>;

interface ParsedTokenAmount {
  amount?: string;
  uiAmount?: number | null;
  uiAmountString?: string;
}

interface ParsedTokenAccountValue {
  account?: {
    data?: {
      parsed?: {
        info?: {
          mint?: string;
          owner?: string;
          tokenAmount?: ParsedTokenAmount;
        };
      };
    };
  };
}

interface MultipleAccountSnapshot {
  owner?: string;
  data?: {
    parsed?: {
      type?: string;
      info?: {
        mint?: string;
        owner?: string;
        tokenAmount?: ParsedTokenAmount;
      };
    };
  };
  account?: {
    data?: {
      parsed?: {
        type?: string;
        info?: {
          mint?: string;
          owner?: string;
          tokenAmount?: ParsedTokenAmount;
        };
      };
    };
  };
}

export interface DasTokenAccountEntry {
  address?: string;
  mint?: string;
  owner?: string;
  amount?: number | string;
}

/**
 * Resolves an optional Helius / Triton DAS JSON-RPC URL from explicit config
 * or when `SOLANA_RPC_URL` / `rpcUrl` already targets a DAS-capable endpoint.
 */
export function resolveDasRpcUrl(explicitRpcUrl?: string | null): string | null {
  const configured =
    process.env.SOLANA_DAS_RPC_URL?.trim() ||
    process.env.HELIUS_RPC_URL?.trim() ||
    explicitRpcUrl?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    process.env.SOLANA_RPC_URL?.trim() ||
    "";
  if (!configured) return null;
  if (
    process.env.SOLANA_DAS_RPC_URL?.trim() ||
    process.env.HELIUS_RPC_URL?.trim() ||
    /helius|triton|shyft|quicknode/i.test(configured)
  ) {
    return configured;
  }
  return null;
}

/**
 * Derives canonical SPL Token and Token-2022 Associated Token Accounts (`allowOwnerOffCurve = true`)
 * so single-mint balance checks can use `getMultipleAccounts` without `getTokenAccountsByOwner`.
 */
export function deriveSplAndToken2022Atas(
  ownerAddress: string,
  mintAddress: string
): string[] {
  try {
    const ownerPk = new PublicKey(ownerAddress);
    const mintPk = new PublicKey(mintAddress);
    return [
      getAssociatedTokenAddressSync(mintPk, ownerPk, true, TOKEN_PROGRAM_ID).toBase58(),
      getAssociatedTokenAddressSync(mintPk, ownerPk, true, TOKEN_2022_PROGRAM_ID).toBase58(),
    ];
  } catch {
    return [];
  }
}

function accumulateTokenAmounts(
  entries: Array<ParsedTokenAmount | undefined>
): { balanceRaw: string; balanceUi: number } {
  let totalRaw = 0n;
  let totalUi = 0;
  for (const amt of entries) {
    if (!amt) continue;
    if (amt.amount && /^\d+$/.test(amt.amount)) {
      totalRaw += BigInt(amt.amount);
    }
    const uiNum = Number(amt.uiAmountString ?? amt.uiAmount ?? 0);
    if (Number.isFinite(uiNum) && uiNum > 0) {
      totalUi += uiNum;
    }
  }
  return {
    balanceRaw: totalRaw.toString(),
    balanceUi: Number(totalUi.toFixed(6)),
  };
}

/**
 * Resolves a wallet's balance for a single mint using Agave v4.5.0-friendly
 * `getMultipleAccounts` on derived SPL + Token-2022 ATAs first, falling back to
 * `getTokenAccountsByOwner` only if both ATAs are absent or `getMultipleAccounts` fails.
 */
export async function resolveOwnerSingleMintBalance(params: {
  rpcCall: SolanaJsonRpcCaller;
  owner: string;
  mint: string;
}): Promise<{
  balanceRaw: string;
  balanceUi: number;
  rpcOk: boolean;
  source: "ata-multiple-accounts" | "token-accounts-by-owner" | "unavailable";
}> {
  const atas = deriveSplAndToken2022Atas(params.owner, params.mint);
  let multipleAccountsOk = false;

  if (atas.length > 0) {
    const multiRes = await params.rpcCall<{
      value?: Array<MultipleAccountSnapshot | null>;
    }>("getMultipleAccounts", [atas, { encoding: "jsonParsed" }]);

    if (multiRes && Array.isArray(multiRes.value)) {
      multipleAccountsOk = true;
      const nonNull = multiRes.value.filter(
        (acct): acct is MultipleAccountSnapshot => Boolean(acct)
      );
      if (nonNull.length > 0) {
        const amounts: ParsedTokenAmount[] = [];
        for (const acct of nonNull) {
          const info = (acct.data ?? acct.account?.data)?.parsed?.info;
          if (!info) continue;
          if (info.mint && info.mint !== params.mint) continue;
          if (info.owner && info.owner !== params.owner) continue;
          if (info.tokenAmount) amounts.push(info.tokenAmount);
        }
        const { balanceRaw, balanceUi } = accumulateTokenAmounts(amounts);
        return {
          balanceRaw,
          balanceUi,
          rpcOk: true,
          source: "ata-multiple-accounts",
        };
      }
    }
  }

  const scanRes = await params.rpcCall<{
    value?: Array<ParsedTokenAccountValue>;
  }>("getTokenAccountsByOwner", [
    params.owner,
    { mint: params.mint },
    { encoding: "jsonParsed" },
  ]);

  if (scanRes !== null) {
    const amounts = (scanRes.value ?? []).map(
      (acct) => acct.account?.data?.parsed?.info?.tokenAmount
    );
    const { balanceRaw, balanceUi } = accumulateTokenAmounts(amounts);
    return {
      balanceRaw,
      balanceUi,
      rpcOk: true,
      source: "token-accounts-by-owner",
    };
  }

  if (multipleAccountsOk) {
    return {
      balanceRaw: "0",
      balanceUi: 0,
      rpcOk: true,
      source: "ata-multiple-accounts",
    };
  }

  return {
    balanceRaw: "0",
    balanceUi: 0,
    rpcOk: false,
    source: "unavailable",
  };
}

/**
 * Fetches indexed token account records via Helius/Triton DAS `getTokenAccounts`
 * when Agave `rpc_accounts_scan` methods are unavailable or disabled.
 */
export async function fetchDasTokenAccounts(params: {
  rpcUrl: string;
  owner?: string;
  mint?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<DasTokenAccountEntry[] | null> {
  const fetchFn = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const query: Record<string, unknown> = {
      page: 1,
      limit: Math.min(1000, Math.max(1, params.limit ?? 200)),
    };
    if (params.owner) query.owner = params.owner;
    if (params.mint) query.mint = params.mint;

    const res = await fetchFn(params.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTokenAccounts",
        params: query,
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      error?: unknown;
      result?: { token_accounts?: DasTokenAccountEntry[] };
    };
    if (json.error || !Array.isArray(json.result?.token_accounts)) {
      return null;
    }
    return json.result.token_accounts;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
