import { EVM_CHAINS, evmRpcCall, decodeAbiString, decodeAbiUint256, inspectEvmContractSecurity, type EvmChainConfig, type EvmChainKey } from "./evm-security";
import { borrowedCoin, cleanCoin, type CoinFacts, type TokenSign } from "./terminal-token";
import { NonMintAccountError, scanSolanaTokenMint } from "./token-scanner";

export interface Market { traded: boolean | null; liquidityUsd: number | null; marketDays: number | null; name: string | null; symbol: string | null }
interface DexPair { baseToken?: DexToken; quoteToken?: DexToken; liquidity?: { usd?: number }; pairCreatedAt?: number }
interface DexToken { address?: string; name?: string; symbol?: string }

/** Where a token trades, from DexScreener. Its network names are the same as our keys. */
export async function lookupMarket(network: string, address: string): Promise<Market> {
  const nothing: Market = { traded: null, liquidityUsd: null, marketDays: null, name: null, symbol: null };
  try {
    const response = await fetch(`https://api.dexscreener.com/token-pairs/v1/${network}/${address}`, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    const pairs = response.ok ? await response.json() as DexPair[] : null;
    if (!Array.isArray(pairs)) return nothing;
    if (!pairs.length) return { ...nothing, traded: false };
    const same = (token?: DexToken) => token?.address?.toLowerCase() === address.toLowerCase();
    const token = pairs.flatMap(pair => [pair.baseToken, pair.quoteToken]).find(same);
    const created = pairs.map(pair => pair.pairCreatedAt).filter((time): time is number => typeof time === "number" && time > 0);
    return {
      traded: true, liquidityUsd: pairs.reduce((sum, pair) => sum + (Number.isFinite(pair.liquidity?.usd) ? pair.liquidity!.usd! : 0), 0),
      marketDays: created.length ? Math.max(0, Math.floor((Date.now() - Math.min(...created)) / 86_400_000)) : null,
      name: token?.name ?? null, symbol: token?.symbol ?? null,
    };
  } catch {
    return nothing;
  }
}

/** A real coin from another network can share the name, and then a lot of money is behind it. */
const REAL_POOL = 250_000;
const copyOf = (symbol: string | null, market: Market) => (market.liquidityUsd ?? 0) >= REAL_POOL ? null : borrowedCoin(symbol);

async function readSolanaToken(address: string): Promise<CoinFacts | null> {
  const market = lookupMarket("solana", address);
  let report;
  try {
    report = await scanSolanaTokenMint(address, { deterministicOnly: true });
  } catch (error) {
    // Not a token, or nothing there at all: both are for the wallet check.
    if (error instanceof NonMintAccountError || /was not found/.test(String(error))) return null;
    throw error;
  }
  const codes = new Set(report.flags.map(flag => flag.code));
  const signs: TokenSign[] = [
    ...(codes.has("TOKEN_2022_NON_TRANSFERABLE") ? ["unsellable" as const] : []), ...(report.permanentDelegate ? ["take" as const] : []),
    ...(report.freezeAuthority || codes.has("TOKEN_2022_DEFAULT_FROZEN") ? ["freeze" as const] : []), ...(codes.has("TOKEN_2022_PAUSABLE") ? ["pause" as const] : []),
    ...(report.transferHookProgramId ? ["code" as const] : []), ...(codes.has("TOKEN_2022_TRANSFER_HOOK_LATER") ? ["change" as const] : []), ...(report.mintAuthority ? ["mint" as const] : []),
    ...(codes.has("HIGH_TOP5_CONCENTRATION") || codes.has("MODERATE_TOP5_CONCENTRATION") ? ["holders" as const] : []),
  ];
  const found = await market, symbol = report.symbol ?? found.symbol;
  return cleanCoin({
    ...found, network: "Solana", name: report.name ?? found.name, symbol, signs, official: report.verifiedAsset ? report.verifiedAsset.symbol : null,
    copyOf: report.verifiedAsset ? null : copyOf(symbol, found), taxPct: report.transferFeeBps === null ? null : report.transferFeeBps / 100,
    // Zero means that every large holder was a pool or vault, not that nobody holds it.
    topPct: report.holderSnapshot?.walletTop5Pct || null, sellTested: true,
  });
}

async function readEvmToken(address: string): Promise<CoinFacts | null> {
  const call = <T>(chain: EvmChainConfig, data: string) => evmRpcCall<T>(chain.rpcUrls, "eth_call", [{ to: address, data }, "latest"], { timeoutMs: 4000 });
  // Every token says how many decimals it has. A wallet, or a contract that isn't a token, doesn't.
  const chains = (await Promise.all(Object.values(EVM_CHAINS).map(async chain => {
    const decimals = decodeAbiUint256(await call<string>(chain, "0x313ce567").catch(() => null));
    return decimals !== null && decimals <= 36n ? chain : null;
  }))).filter((chain): chain is EvmChainConfig => chain !== null);
  if (!chains.length) return null;

  const markets = await Promise.all(chains.map(chain => lookupMarket(chain.key, address)));
  const best = markets.reduce((top, market, i) => (market.liquidityUsd ?? -1) > (markets[top].liquidityUsd ?? -1) ? i : top, 0);
  const chain = chains[best], market = markets[best];
  const [report, name, symbol] = await Promise.all([
    inspectEvmContractSecurity(address, chain.key as EvmChainKey, { timeoutMs: 6000 }),
    call<string>(chain, "0x06fdde03").then(decodeAbiString, () => null), call<string>(chain, "0x95d89b41").then(decodeAbiString, () => null),
  ]);
  const { capabilities: can } = report, open = report.ownershipRenounced !== true;
  const taxes = [report.buyTaxPct, report.sellTaxPct, report.transferTaxPct].filter((tax): tax is number => tax !== null);
  const topPct = report.topHolders?.length ? report.topHolders.filter(holder => !holder.isContract && !holder.isLocked).slice(0, 5).reduce((sum, holder) => sum + holder.pct, 0) : null;
  const signs: TokenSign[] = [
    ...(report.honeypotStatus === "HONEYPOT" ? ["unsellable" as const] : []), ...(report.flags.some(flag => flag.code === "EVM_EXPLOITED_CONTRACT") ? ["exploited" as const] : []),
    ...(open && can.blacklistable ? ["freeze" as const] : []), ...(open && can.pausable ? ["pause" as const] : []), ...(open && can.feeModifiable ? ["fee" as const] : []),
    ...(open && report.isProxy ? ["change" as const] : []), ...(open && can.mintable ? ["mint" as const] : []), ...(topPct !== null && topPct >= 55 ? ["holders" as const] : []),
  ];
  const known = chain.canonicalTokens.find(token => token.address.toLowerCase() === address.toLowerCase());
  const official = known && borrowedCoin(known.symbol) ? known.symbol : null;
  const shown = symbol ?? market.symbol;
  return cleanCoin({
    ...market, network: chain.shortName, name: name ?? market.name, symbol: shown, official, copyOf: official ? null : copyOf(shown, market), signs,
    taxPct: taxes.length ? Math.max(...taxes) : null, topPct, sellTested: report.honeypotStatus !== "UNVERIFIED",
  });
}

/** What we know about a token, or null when the address isn't one. */
export function readToken(address: string, family: "evm" | "solana"): Promise<CoinFacts | null> {
  return family === "evm" ? readEvmToken(address) : readSolanaToken(address);
}
