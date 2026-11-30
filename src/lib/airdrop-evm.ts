import { EVM_CHAINS, evmRpcCall, findEvmChainKey, isValidEvmAddress, type EvmChainKey } from "./evm-security";
import { inspectEvmRpcRequest } from "./evm-tx-parser";
import { displayUnits } from "./airdrop-effects";
import type { AirdropResult } from "./airdrop-check";

// Native ETH transfers emitted by eth_simulateV1 with traceTransfers (EIP-7528).
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const EXAMPLE = "0x000000000000000000000000000000000000dEaD";
const MAX_UINT = (1n << 256n) - 1n;

function quantity(value: unknown): string {
  if (typeof value !== "string" && !(typeof value === "number" && Number.isSafeInteger(value))) throw new Error("Invalid transaction quantity.");
  const raw = String(value);
  if (!/^(?:0x[\da-f]+|\d+)$/i.test(raw) || raw.length > 80 || BigInt(raw) > MAX_UINT) throw new Error("Invalid transaction quantity.");
  return "0x" + BigInt(raw).toString(16);
}

function paymentAmount(value: string): string {
  const parts = /^(\d+)(?:\.(\d+))?(?:e\+?(\d{1,2}))?$/i.exec(value);
  if (!parts) throw new Error("Invalid EVM payment amount.");
  const zeros = Number(parts[3] ?? 0) - (parts[2]?.length ?? 0);
  if (zeros < 0 || zeros > 77) throw new Error("Payment amount must be an integer in base units.");
  return quantity((parts[1] + (parts[2] ?? "")).replace(/^0+(?=\d)/,"") + "0".repeat(zeros));
}

// Only encode supported functions and reject additional parameters instead of changing their meaning.
function paymentRequest(input: string) {
  const match = /^ethereum:(?:pay-)?(0x[\da-f]{40})(?:@(\d+))?(?:\/(\w+))?(?:\?([^#]*))?$/i.exec(input);
  if (!match) throw new Error("Use an ethereum: link with a contract address, or paste the unsigned transaction JSON.");
  const [, to, chainId, fn, query] = match;
  const params = new URLSearchParams(query);
  const allowed = ["value", "gas", "gasLimit", "gasPrice"];
  let data = "0x";
  if (fn === "transfer" || fn === "approve") {
    allowed.push("address", "uint256");
    const target = params.get("address") || "";
    if (!isValidEvmAddress(target)) throw new Error("Invalid address in the payment request.");
    const amount = paymentAmount(params.get("uint256") || "");
    data += (fn === "transfer" ? "a9059cbb" : "095ea7b3") + target.slice(2).padStart(64, "0") + amount.slice(2).padStart(64,"0");
  } else if (fn === "claim") data = "0x4e71d92d";
  else if (fn) throw new Error("For this contract function, paste the unsigned transaction JSON.");
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) throw new Error("Unsupported or duplicate payment parameter.");
  if (params.has("gasLimit") && params.has("gas")) throw new Error("Conflicting gas limits.");
  const gas = params.get("gasLimit") ?? params.get("gas");
  return { to, data, chainId, value: paymentAmount(params.get("value") ?? "0"),
    ...(gas !== null ? { gas: paymentAmount(gas) } : {}), ...(params.has("gasPrice") ? { gasPrice: paymentAmount(params.get("gasPrice")!) } : {}) };
}

type Log = { address: string; topics: string[]; data: string };
type SimBlock = { calls?: { status?: string; error?: unknown; gasUsed?: string; logs?: Log[] }[] };

export function evmEvents(logs: Log[], wallet: string, native: string, tokens = new Map<string, {symbol: string; decimals: number}>()) {
  const events: string[] = [];
  for (const log of logs.slice(0, 128)) {
    if (!Array.isArray(log.topics) || !log.topics.every(t => /^0x[\da-f]{64}$/i.test(t)) || !isValidEvmAddress(log.address)) continue;
    const [signature, src, dst, id] = log.topics;
    if (!src || !dst) continue;
    const from = "0x" + src.slice(-40).toLowerCase(), to = "0x" + dst.slice(-40).toLowerCase();
    if (signature === "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31" && from === wallet && /^0x0{63}[01]$/i.test(log.data)) {
      events.push((BigInt(log.data) ? "Approval for all collection assets" : "Collection approval revoked") + " · operator " + to + " · contract " + log.address);
      continue;
    }
    if (from !== wallet && to !== wallet) continue;
    if (signature !== TRANSFER && signature !== APPROVAL) continue;
    if (signature === APPROVAL && from !== wallet) continue;
    const text = id ?? log.data;
    if (!/^0x[\da-f]{64}$/i.test(text)) continue;
    const raw = BigInt(text);
    const token = tokens.get(log.address.toLowerCase());
    const amount = log.address.toLowerCase() === NATIVE ? displayUnits(raw,18) + " " + native
      : id ? "NFT #" + raw : token ? displayUnits(raw,token.decimals) + " " + token.symbol : raw + " base units";
    const asset = log.address.toLowerCase() === NATIVE ? "" : " · contract " + log.address;
    if (signature === APPROVAL) {
      const cleared = id ? to === "0x" + "0".repeat(40) : raw === 0n;
      events.push((cleared ? "Approval cleared for " : "Approval for ") + to + " · " + amount + asset);
    }
    else if (from === wallet && to === wallet) events.push("Self-transfer · " + amount + asset);
    else events.push((from === wallet ? "Outgoing " : "Incoming ") + amount + " · " + (from === wallet ? "to " + to : "from " + from) + asset);
  }
  return events;
}

export async function checkEvmAirdrop(input: string, selected: EvmChainKey | undefined, wallet?: string, rpc = evmRpcCall): Promise<AirdropResult> {
  let raw;
  try { raw = /^ethereum:/i.test(input) ? paymentRequest(input) : JSON.parse(input); }
  catch (e) { throw new Error(e instanceof SyntaxError ? "Paste a valid unsigned EVM transaction object." : (e as Error).message); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Paste one unsigned EVM transaction.");
  if (raw.method !== undefined) {
    if (raw.method !== "eth_sendTransaction" || !Array.isArray(raw.params) || raw.params.length !== 1) throw new Error("Only a single unsigned EVM transaction is supported.");
    if (raw.chainId !== undefined && raw.params[0]?.chainId !== undefined && quantity(raw.chainId) !== quantity(raw.params[0].chainId)) throw new Error("Conflicting chain IDs.");
    raw = { ...raw.params[0], chainId: raw.params[0]?.chainId ?? raw.chainId };
  }
  if (Object.keys(raw).some(k => !["chainId","from","to","data","input","value","gas","gasPrice","maxFeePerGas","maxPriorityFeePerGas","nonce","type"].includes(k))) throw new Error("This request has unsupported fields. Paste the original unsigned call without signatures or overrides.");
  if (raw.type !== undefined && !["0x0","0x1","0x2"].includes(quantity(raw.type))) throw new Error("This EVM transaction type is not supported.");
  const embedded = raw.chainId === undefined ? undefined : findEvmChainKey(quantity(raw.chainId));
  if (raw.chainId !== undefined && !embedded) throw new Error("This chain ID is not supported.");
  if (selected && embedded && selected !== embedded) throw new Error("The transaction chain ID conflicts with the selected network.");
  const key = selected ?? embedded;
  if (!key) throw new Error("Choose the EVM network. This request does not include a chain ID.");
  const chain = EVM_CHAINS[key];
  if (wallet && !isValidEvmAddress(wallet)) throw new Error("Enter a valid public EVM address.");
  if (raw.from !== undefined && (typeof raw.from !== "string" || !isValidEvmAddress(raw.from))) throw new Error("Invalid transaction sender.");
  if (wallet && raw.from && wallet.toLowerCase() !== raw.from.toLowerCase()) throw new Error("The supplied wallet differs from the transaction sender.");
  const from = (wallet || raw.from || EXAMPLE).toLowerCase();
  if (typeof raw.to !== "string" || !isValidEvmAddress(raw.to)) throw new Error("This check requires a destination contract or address.");
  if (raw.input !== undefined && raw.data !== undefined && raw.input !== raw.data) throw new Error("Conflicting transaction calldata.");
  const data = raw.data ?? raw.input ?? "0x";
  if (typeof data !== "string" || !/^0x(?:[\da-f]{2})*$/i.test(data)) throw new Error("Invalid EVM calldata.");
  const value = quantity(raw.value === undefined ? "0" : raw.value);
  const call: Record<string,string> = { from, to: raw.to, value, data };
  for (const field of ["gas", "gasPrice", "maxFeePerGas", "maxPriorityFeePerGas", "nonce","type"]) if (raw[field] !== undefined) call[field] = quantity(raw[field]);
  if (BigInt(call.gas ?? 0) > 8000000n) throw new Error("The requested gas limit exceeds this preview's limit.");
  call.gas ??= "0x7a1200";
  const parsed = inspectEvmRpcRequest({ method: "eth_sendTransaction", transactions: [call], chainId: chain.chainId });
  const warnings = parsed.flags.filter(f => f.code !== "EVM_NATIVE_TRANSFER").map(f => f.description);
  if (BigInt(value)) warnings.push("This request attaches " + displayUnits(BigInt(value),18) + " " + chain.nativeSymbol + " to the call to " + raw.to + ".");
  const base = { network: chain.shortName, wallet: from, perspective: (wallet || raw.from ? "provided" : "example") as "provided" | "example", warnings };
  const verified = [];
  for (const url of chain.rpcUrls) {
    const id = await rpc<string>([url],"eth_chainId",[],{timeoutMs:2000});
    if (!id || Number(id) !== chain.chainId) continue;
    verified.push(url);
    const result = await rpc<SimBlock[]>([url],"eth_simulateV1",[{blockStateCalls:[{calls:[call]}],traceTransfers:true,validation:false},"latest"],{timeoutMs:3500});
    const receipt = result?.[0]?.calls?.[0];
    if (!receipt) continue;
    if (receipt.status === "0x0" || receipt.error) return {...base,status:"unverified",note:"The simulated EVM call reverted. No successful effects were confirmed."};
    if (receipt.status !== "0x1" || !Array.isArray(receipt.logs)) continue;
    const tokens = new Map<string, {symbol: string; decimals: number}>();
    const contracts = new Set(receipt.logs.slice(0,128).map(log => log.address?.toLowerCase()));
    await Promise.all(chain.canonicalTokens.filter(t => contracts.has(t.address.toLowerCase())).slice(0,3).map(async token => {
      const encoded = await rpc<string>([url],"eth_call",[{to:token.address,data:"0x313ce567"},"latest"],{timeoutMs:1500});
      if (encoded && /^0x[0-9a-f]{64}$/i.test(encoded) && BigInt(encoded) <= 36n) {
        tokens.set(token.address.toLowerCase(), { symbol: token.symbol, decimals: Number(BigInt(encoded)) });
      }
    }));
    const events = evmEvents(receipt.logs,from,chain.nativeSymbol,tokens);
    if (events.some(e => e.startsWith("Outgoing") || e.startsWith("Approval for"))) warnings.push("The simulated call emitted an outgoing transfer or allowance event for this address.");
    return {...base, status:receipt.logs.length > 128 ? "partial" : "simulated", evm:{ events, gasUsed: /^0x[\da-f]+$/i.test(receipt.gasUsed ?? "") ? BigInt(receipt.gasUsed!).toString() : undefined },
      note:"The call executed in simulation. The list shows reported native transfers and standard token events. Other contract state changes and network fees are outside this preview."};
  }
  const fallback = verified.length ? await rpc<string>(verified,"eth_call",[call,"latest"],{timeoutMs:2500}) : null;
  return {...base,status:fallback === null ? "unverified" : "partial",note:fallback === null
    ? "The RPC could not confirm execution on this network. Any warnings describe the request only."
    : "The read-only call returned successfully. The RPC did not provide transfer or approval events, so asset changes remain unverified."};
}

