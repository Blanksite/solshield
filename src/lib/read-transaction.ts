import { findCompromisedContract } from "./compromised-spenders";
import { loadEvmIncident, receiptRpc } from "./evm-incident";
import { EVM_CHAINS, type EvmChainConfig } from "./evm-security";
import { analyzeIncident, loadIncidentTransaction } from "./solana-incident";
import { readable } from "./readable";
import { borrowedCoin } from "./terminal-token";
import { cleanTransaction, type Amount, type TxFacts } from "./terminal-transaction";
import { getVerifiedCanonicalAsset } from "./token-scanner";
import { emptiedBy } from "./money-trail";
import type { IncidentReport, IncidentTransfer } from "./wallet-incident";

export const solanaNames = async (mints: string[]): Promise<Map<string, string>> => {
  const known = new Map(mints.flatMap(mint => { const asset = getVerifiedCanonicalAsset(mint); return asset ? [[mint, asset.symbol] as const] : []; }));
  for (const [mint, { symbol }] of await solanaCoins(mints.filter(mint => !known.has(mint)))) known.set(mint, symbol);
  return known;
};

/** What coins are called and what one is worth, from the pool with the most money in it. */
export async function solanaCoins(mints: string[]): Promise<Map<string, { symbol: string; usd: number | null }>> {
  const coins = new Map<string, { symbol: string; usd: number | null; depth: number }>(), rest = mints.slice(0, 25);
  if (!rest.length) return coins;
  try {
    const response = await fetch("https://api.dexscreener.com/tokens/v1/solana/" + rest.join(","), { signal: AbortSignal.timeout(4000), cache: "no-store" });
    const pairs = response.ok ? await response.json() as { baseToken?: { address?: string; symbol?: string }; priceUsd?: string; liquidity?: { usd?: number } }[] : [];
    for (const { baseToken, priceUsd, liquidity } of Array.isArray(pairs) ? pairs : []) {
      const depth = Number(liquidity?.usd ?? 0), price = Number(priceUsd);
      if (!baseToken?.address || !baseToken.symbol || !rest.includes(baseToken.address) || (coins.get(baseToken.address)?.depth ?? -1) >= depth) continue;
      // An empty pool can show any price.
      coins.set(baseToken.address, { symbol: baseToken.symbol, usd: price > 0 && depth >= 1000 ? price : null, depth });
    }
  } catch { /* Without a name the amount still says something. */ }
  return coins;
}

export function summarize(report: IncidentReport, names: ReadonlyMap<string, string>, now = Date.now()): TxFacts {
  const solana = report.network === "solana", payer = report.feePayer ?? report.signers[0] ?? null;
  const tokenOf = (item: { mint?: string | null; tokenSymbol?: string }) => !item.mint ? report.nativeSymbol : names.get(item.mint) ?? item.tokenSymbol ?? "unnamed token";
  const isReal = (item: IncidentTransfer) => !item.mint || (solana ? !!getVerifiedCanonicalAsset(item.mint) : item.tokenLabelSource === "registry");
  const sides = (item: IncidentTransfer) => ({ from: item.sourceOwner ?? item.source, to: item.destinationOwner ?? item.destination });
  const size = (item: IncidentTransfer) => item.tokenId !== undefined ? 1 : Number(item.unit === "base units" ? item.currentTokenAmount ?? NaN : item.amount ?? NaN);
  const show = (item: IncidentTransfer): Amount => item.tokenId !== undefined ? { amount: "1", token: "NFT" } : { amount: readable(size(item)), token: tokenOf(item) };

  const moves = report.transfers.filter(item => sides(item).from !== sides(item).to);
  const real = moves.filter(item => size(item) !== 0);
  // Someone else can pay the fee, like a thief who has the key. Then this is about the wallet that signed and lost something.
  const lost = (wallet: string | null) => real.some(item => sides(item).from === wallet && (item.mint || size(item) > 0.005));
  const signer = solana && !lost(payer) ? report.signers.find(wallet => wallet !== payer && lost(wallet)) ?? payer : payer;
  const taken = real.filter(item => ["delegate", "transfer-from", "other"].includes(item.authorityType) && !item.approvalInstruction && sides(item).from !== signer);
  // Net per coin, so a trade through five pools still reads as "sent this, got that".
  const net = new Map<string, number>();
  const add = (token: string, amount: number) => { if (Number.isFinite(amount)) net.set(token, (net.get(token) ?? 0) + amount); };
  for (const item of real) {
    if (solana && !item.mint) continue;
    const { from, to } = sides(item);
    if (from === signer) add(show(item).token, -size(item)); else if (to === signer) add(show(item).token, size(item));
  }
  // On Solana the balance change of the signer already covers every SOL movement, and the fee.
  const sol = solana ? report.balances.filter(item => item.mint === null && item.account === signer).reduce((sum, item) => sum + Number(item.delta), 0) + (signer === payer ? Number(report.fee ?? 0) : 0) : 0;
  // Opening a token account costs about 0.002 SOL. That isn't a payment.
  if (Math.abs(sol) > 0.005 || (!net.size && Math.abs(sol) > 0)) add("SOL", sol);
  const part = (sign: 1 | -1) => [...net].filter(([, amount]) => amount * sign > 1e-9).map(([token, amount]): Amount => ({ token, amount: readable(amount) }));
  const sent = part(-1), got = part(1);
  const others = sent.length || got.length || taken.length ? [] : real.slice(0, 8).map(show);

  const approvals = report.approvals;
  const given = approvals.filter(item => item.action === "operator-approved" || item.action === "nft-approval" || ((item.action === "approve" || item.action === "allowance") && Number(item.amount ?? 1) !== 0));
  const chain = solana ? null : EVM_CHAINS[report.network as keyof typeof EVM_CHAINS];
  return cleanTransaction({
    network: solana ? "Solana" : chain?.shortName, status: report.status, hoursAgo: report.time === null ? null : Math.max(0, Math.floor((now / 1000 - report.time) / 3600)),
    fee: report.fee === null ? null : `${readable(report.fee)} ${report.nativeSymbol}`, sent, got, taken: taken.map(show), other: others,
    given: given.map(item => ({ token: item.tokenId !== undefined ? "NFT" : tokenOf({ mint: item.mint ?? (solana ? null : item.account), tokenSymbol: item.unit === "base units" ? undefined : item.unit }), unlimited: item.unlimited === true, collection: item.action === "operator-approved" })),
    removed: approvals.filter(item => item.action === "revoke" || item.action === "operator-revoked" || (item.action === "allowance" && Number(item.amount ?? 1) === 0)).length,
    handedOver: approvals.some(item => item.action === "change-owner"), attached: !!report.attachedContract,
    exploited: approvals.some(item => given.includes(item) && findCompromisedContract(item.target)) || report.transfers.some(item => findCompromisedContract(item.authority)),
    receiverPaid: !!payer && solana && emptiedBy(report, payer) !== null,
    empty: moves.length > 0 && !real.length && !given.length,
    fake: [...new Set(moves.filter(item => item.tokenId === undefined && !isReal(item)).map(item => borrowedCoin(tokenOf(item))).filter(Boolean))],
    // Public nodes only log token transfers, not coins that a contract pays out.
    partial: !solana && sent.length > 0 && !got.length && moves.length > 1,
  });
}

async function findChain(hash: string): Promise<EvmChainConfig | null> {
  const chains = Object.values(EVM_CHAINS);
  const found = await Promise.all(chains.map(chain => receiptRpc<{ hash?: string }>(chain.rpcUrls, "eth_getTransactionByHash", [hash], { timeoutMs: 5000 }).then(tx => tx?.hash?.toLowerCase() === hash, () => false)));
  return chains.find((_, i) => found[i]) ?? null;
}

/** The transaction itself with the names of its coins, or null when no network we read has it. */
export async function loadReport(id: string): Promise<{ report: IncidentReport; names: Map<string, string> } | null> {
  if (id.startsWith("0x")) {
    const chain = await findChain(id);
    const report = chain && await loadEvmIncident(id, chain, null);
    return report ? { report, names: new Map() } : null;
  }
  const transaction = await loadIncidentTransaction(id);
  if (!transaction) return null;
  const report = analyzeIncident(id, transaction, null);
  const mints = [...new Set([...report.transfers, ...report.approvals].map(item => item.mint).filter((mint): mint is string => !!mint))];
  return { report, names: await solanaNames(mints) };
}

/** What a transaction did, or null when no network we read has it. */
export async function readTransaction(id: string): Promise<{ facts: TxFacts; network: string } | null> {
  const loaded = await loadReport(id);
  return loaded && { facts: summarize(loaded.report, loaded.names), network: loaded.report.network };
}
