import type { EvmRpcInspectionInput, EvmTransactionObjectInput } from "../../src/lib/evm-tx-parser";
import { EVM_CHAINS, findEvmChainKey, type EvmChainConfig } from "../../src/lib/evm-security";
import { displayUnits } from "../../src/lib/airdrop-effects";
import type { InterceptRequestPayload } from "./types";

export interface ClaimOnlyAssessment {
  status: "match" | "mismatch" | "unknown";
  summary: string;
  detail?: string;
}

const UNKNOWN_CALL: ClaimOnlyAssessment = {
  status: "unknown",
  summary: "Could not verify a claim from this request.",
  detail: "The wallet request provides insufficient evidence that you would only receive assets.",
};
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const MAX_UINT256 = (1n << 256n) - 1n;
const PERMIT_TYPES = new Set([
  "Permit", "PermitSingle", "PermitBatch", "PermitTransferFrom", "PermitBatchTransferFrom",
  "PermitWitnessTransferFrom", "PermitBatchWitnessTransferFrom",
]);

function mismatch(summary: string, detail?: string): ClaimOnlyAssessment {
  return { status: "mismatch", summary, detail };
}

function addressWord(word: string | undefined): string | undefined {
  return word && /^0{24}[0-9a-f]{40}$/.test(word) ? `0x${word.slice(24)}` : undefined;
}

function nativeValue(value: unknown): bigint | undefined {
  if (value === undefined) return 0n;
  if (typeof value !== "string" || !/^(?:0x[0-9a-fA-F]{1,64}|[0-9]{1,78})$/.test(value)) return undefined;
  const amount = BigInt(value);
  return amount <= MAX_UINT256 ? amount : undefined;
}

// Both NFT transfer methods have a single final bytes argument. Require a
// canonical head, exact length and zeroed padding before describing the call.
function validBytesTail(args: string, headWords: number): boolean {
  const tail = headWords * 64;
  if (args.length < tail + 64) return false;
  if (BigInt("0x" + args.slice(tail - 64, tail)) !== BigInt(headWords * 32)) return false;
  const bytes = BigInt("0x" + args.slice(tail, tail + 64));
  if (bytes > BigInt(args.length / 2)) return false;
  const end = tail + 64 + Number(bytes) * 2;
  return args.length === Math.ceil(end / 64) * 64 && /^0*$/.test(args.slice(end));
}

function formattedUnits(amount: bigint, decimals: number): string {
  const [whole, fraction] = displayUnits(amount, decimals).split(".");
  return BigInt(whole).toLocaleString("en-US") + (fraction ? "." + fraction : "");
}

function tokenAmount(amount: bigint, token?: EvmChainConfig["canonicalTokens"][number]): string {
  if (token?.decimals === undefined) return `${amount} raw units${token ? " of " + token.symbol : ""}`;
  return `${formattedUnits(amount, token.decimals)} ${token.symbol}`;
}

function knownNetwork(chainId: unknown): EvmChainConfig | undefined {
  if (typeof chainId !== "number" && typeof chainId !== "string") return;
  const id = String(chainId);
  if (id.length > 66 || !/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(id)) return;
  const key = findEvmChainKey(id);
  if (key) return EVM_CHAINS[key];
}

function assessTransaction(tx: EvmTransactionObjectInput, chainId: EvmRpcInspectionInput["chainId"]): ClaimOnlyAssessment {
  if (!tx || typeof tx !== "object" || typeof tx.to !== "string" || !ADDRESS.test(tx.to)) return UNKNOWN_CALL;
  const value = nativeValue(tx.value);
  if (value === undefined) return UNKNOWN_CALL;
  const network = knownNetwork(chainId);
  if (tx.chainId !== undefined && network && knownNetwork(tx.chainId)?.key !== network.key) return UNKNOWN_CALL;
  if (value > 0n) {
    const amount = network ? `${formattedUnits(value, 18)} ${network.nativeSymbol} (${value} wei)` : `${value} native base units (wei)`;
    return mismatch("This request would send native currency.", `Amount attached to the call: ${amount}. Destination: ${tx.to.toLowerCase()}.`);
  }
  for (const field of [tx.data, tx.input]) {
    if (field !== undefined && (typeof field !== "string" || field.length > 131072 || !/^0x(?:[0-9a-fA-F]{2})*$/.test(field))) return UNKNOWN_CALL;
  }
  if (tx.data !== undefined && tx.input !== undefined && tx.data.toLowerCase() !== tx.input.toLowerCase()) return UNKNOWN_CALL;
  const data = (tx.data ?? tx.input ?? "0x").toLowerCase();
  const selector = data.slice(2, 10);
  const args = data.slice(10);
  if (selector.length !== 8 || args.length % 64 !== 0) return UNKNOWN_CALL;
  const word = (i: number) => args.slice(i * 64, (i + 1) * 64);
  const first = addressWord(word(0));
  if (!first) return UNKNOWN_CALL;
  if (args.length === 128) {
    const amount = BigInt("0x" + word(1));
    const contract = tx.to.toLowerCase();
    const token = network?.canonicalTokens.find(entry => entry.address.toLowerCase() === contract);
    if (selector === "095ea7b3") {
      if (token) {
        const permission = amount === MAX_UINT256 ? `an unlimited ${token.symbol} allowance` : `a spending limit of ${tokenAmount(amount, token)}`;
        return mismatch(amount === 0n ? `This call clears a ${token.symbol} spending allowance.` : `This call requests ${permission}.`, `Spender: ${first}.`);
      }
      if (amount === 0n) return mismatch("This call changes a token approval.", `Address: ${first}. On ERC-20, zero clears the allowance. On ERC-721, zero is an NFT ID.`);
      const quantity = amount === MAX_UINT256 ? "an unlimited ERC-20 allowance" : `an ERC-20 allowance of ${amount} raw units`;
      return mismatch("This call changes a token approval.", `Address: ${first}. The number can mean ${quantity} or an NFT ID, depending on the contract.`);
    }
    if (selector === "39509351") return mismatch("This call requests a token allowance increase.", `Spender: ${first}. Requested increase: ${tokenAmount(amount, token)}.`);
    if (selector === "a22cb465") {
      if (amount > 1n) return UNKNOWN_CALL;
      return mismatch(amount === 1n ? "This call grants an operator access to an entire NFT collection." : "This call revokes an NFT collection approval.", `Operator: ${first}.`);
    }
    if (selector === "a9059cbb") return mismatch("This call requests a token transfer.", `Recipient: ${first}. Encoded amount: ${tokenAmount(amount, token)}.`);
  }
  if (selector === "d505accf" || selector === "8fcbaf0c") {
    const daiStyle = selector === "8fcbaf0c";
    const spender = addressWord(word(1));
    if (!spender || args.length !== (daiStyle ? 8 : 7) * 64) return UNKNOWN_CALL;
    if (daiStyle && BigInt("0x" + word(4)) > 1n) return UNKNOWN_CALL;
    if (BigInt("0x" + word(daiStyle ? 5 : 4)) > 255n) return UNKNOWN_CALL;
    return mismatch("This call submits a token spending permit.", `Spender: ${spender}.`);
  }
  const staticTransfer = (selector === "23b872dd" || selector === "42842e0e") && args.length === 192;
  const nftTransfer = (selector === "b88d4fde" && validBytesTail(args, 4)) ||
    (selector === "f242432a" && validBytesTail(args, 5));
  if (staticTransfer || nftTransfer) {
    const recipient = addressWord(word(1));
    if (!recipient) return UNKNOWN_CALL;
    const sourceIsWallet = typeof tx.from === "string" && ADDRESS.test(tx.from) && tx.from.toLowerCase() === first;
    if (sourceIsWallet) return mismatch("This call requests a token transfer from your account.", `Recipient: ${recipient}. The token standard determines how to interpret the encoded asset value.`);
    return { status: "unknown", summary: "This call requests a transfer between two addresses.", detail: `Source: ${first}. Recipient: ${recipient}. A reward payout could not be verified.` };
  }
  return UNKNOWN_CALL;
}

function assessTypedSignature(request: EvmRpcInspectionInput): ClaimOnlyAssessment {
  const json = request.typedDataJson;
  if (typeof json !== "string" || json.length > 65536) return UNKNOWN_CALL;
  try {
    const typed: unknown = JSON.parse(json);
    if (!typed || typeof typed !== "object" || Array.isArray(typed)) return UNKNOWN_CALL;
    const { primaryType, message } = typed as { primaryType?: unknown; message?: unknown };
    if (typeof primaryType !== "string" || !message || typeof message !== "object" || Array.isArray(message)) return UNKNOWN_CALL;
    if (PERMIT_TYPES.has(primaryType)) return mismatch("This signature is labeled as a spending permit.", "Signing a permit can authorize someone to move tokens later.");
    return mismatch("This request asks you to sign structured data.", "The signature could be used later. Its effect on your balance is unverified.");
  } catch {
    return UNKNOWN_CALL;
  }
}

export function assessClaimOnly(payload: InterceptRequestPayload): ClaimOnlyAssessment | undefined {
  const { walletMethod, evmRequest } = payload;
  if (!evmRequest && !/^(?:eth_|wallet_|personal_sign$)/.test(walletMethod)) return undefined;
  if (!evmRequest || evmRequest.method !== walletMethod) return UNKNOWN_CALL;
  switch (walletMethod) {
    case "eth_requestAccounts":
      if (evmRequest.accountAccessOnly !== true || evmRequest.transactions !== undefined ||
          evmRequest.typedDataJson !== undefined || evmRequest.messageHexOrText !== undefined ||
          payload.base64Transactions !== undefined || payload.signInInput !== undefined ||
          payload.signMessageBytesBase64 !== undefined || payload.signMessagePreviewText !== undefined) return UNKNOWN_CALL;
      return { status: "match", summary: "This site asks to see your wallet address.", detail: "Connecting shares your address. It grants no permission to spend tokens." };
    case "eth_sendTransaction":
      return Array.isArray(evmRequest.transactions) && evmRequest.transactions.length === 1 ? assessTransaction(evmRequest.transactions[0], evmRequest.chainId) : UNKNOWN_CALL;
    case "wallet_sendCalls":
      return { status: "unknown", summary: "Could not verify every operation in this batch.", detail: "Claim Only stops batched requests." };
    case "eth_signTypedData":
    case "eth_signTypedData_v3":
    case "eth_signTypedData_v4":
      return assessTypedSignature(evmRequest);
    case "personal_sign":
    case "eth_sign":
      return mismatch("This request asks you to sign a message.", "Claim Only cannot verify what the signature will authorize.");
    default:
      return UNKNOWN_CALL;
  }
}
