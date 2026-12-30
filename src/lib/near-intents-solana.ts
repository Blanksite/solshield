import { EVM_CHAINS, type EvmChainKey } from "./evm-security";
import { asRecord, evmAddress } from "./incident-bridge-evidence";

/* NEAR Intents gives every transfer a deposit address of its own and tells anyone what became of it. */

export interface NearCrossing {
  /** Where it came out: a network we can read, or only its name. */
  network: EvmChainKey | null;
  name: string;
  hash: string | null;
  recipient: string;
  amount: number;
  symbol: string | null;
}

const NEAR_CHAINS: Record<string, { key?: EvmChainKey; name?: string; symbol: string }> = {
  eth: { key: "ethereum", symbol: "ETH" }, base: { key: "base", symbol: "ETH" }, bnb: { key: "bsc", symbol: "BNB" }, arb: { key: "arbitrum", symbol: "ETH" }, op: { key: "optimism", symbol: "ETH" }, pol: { key: "polygon", symbol: "POL" },
  btc: { name: "Bitcoin", symbol: "BTC" }, tron: { name: "Tron", symbol: "TRX" }, zec: { name: "Zcash", symbol: "ZEC" }, xrp: { name: "XRP Ledger", symbol: "XRP" }, doge: { name: "Dogecoin", symbol: "DOGE" }, ltc: { name: "Litecoin", symbol: "LTC" },
  bch: { name: "Bitcoin Cash", symbol: "BCH" }, sui: { name: "Sui", symbol: "SUI" }, gnosis: { name: "Gnosis", symbol: "XDAI" }, avax: { name: "Avalanche", symbol: "AVAX" }, sol: { name: "Solana", symbol: "SOL" },
};
/** The second list of coins at NEAR Intents names networks by number. */
const NUMBERED: Record<string, string> = { "56": "bnb", "137": "pol", "10": "op", "43114": "avax" };

/** Null when this address isn't one of theirs, or when it holds another payment than the one we follow. */
export function readNearStatus(raw: unknown, sent: { to: string; hash: string; amount: number }): NearCrossing | null {
  const status = asRecord(raw), details = asRecord(status.swapDetails), answer = asRecord(status.quoteResponse), request = asRecord(answer.quoteRequest);
  const hashes = (value: unknown) => (Array.isArray(value) ? value : []).slice(0, 8).map(row => asRecord(row).hash).filter((hash): hash is string => typeof hash === "string");
  if (status.status !== "SUCCESS" || asRecord(answer.quote).depositAddress !== sent.to || request.depositType !== "ORIGIN_CHAIN" || request.recipientType !== "DESTINATION_CHAIN") return null;
  if (typeof request.originAsset !== "string" || !/^nep141:sol[-.]/.test(request.originAsset) || !hashes(details.originChainTxHashes).includes(sent.hash)) return null;
  const arrived = Number(details.amountInFormatted), amount = Number(details.amountOutFormatted), target = String(request.destinationAsset ?? "");
  if (!(Math.abs(arrived - sent.amount) <= sent.amount * 0.001) || !(amount > 0) || typeof request.recipient !== "string") return null;
  const simple = /^nep141:([a-z]+)(?:-(0x[0-9a-f]{40}|[A-Za-z0-9]{8,64}))?\.om(?:ft|dep)\.near$/i.exec(target), numbered = /^nep245:v2_1\.omni\.hot\.tg:(\d+)_(\w+)$/.exec(target);
  const chain = NEAR_CHAINS[simple ? simple[1].toLowerCase() : numbered ? NUMBERED[numbered[1]] ?? "" : ""];
  if (!chain) return null;
  const native = simple ? !simple[2] : /^1+$/.test(numbered?.[2] ?? ""), out = hashes(details.destinationChainTxHashes)[0] ?? null;
  const recipient = chain.key ? evmAddress(request.recipient) : /^[A-Za-z0-9:_-]{8,120}$/.test(request.recipient) ? request.recipient : null;
  if (!recipient) return null;
  return { network: chain.key ?? null, name: chain.key ? EVM_CHAINS[chain.key].shortName : chain.name ?? "", hash: out, recipient, amount, symbol: native ? chain.symbol : null };
}
