/**
 * Relay Protocol Cross-Chain Incident Tracer
 *
 * Detects deposits into Relay Protocol's canonical `Relay: Depository`
 * (`0x4cd00e387622c35bddb9b4c962c136462338bc31`), resolves destination fills
 * via Relay's public `intents/status/v3` (and optional `RELAY_API_KEY` `requests/v3`),
 * inspects Solana & EVM fill receipts directly on-chain, and checks whether bridged
 * funds are STILL sitting untouched in the destination recipient wallet.
 */

import { displayUnits } from "./airdrop-effects";
import {
  asRecord,
  bridgeAmount,
  wordAddress,
  wordNumber,
  type BridgeReceipt,
} from "./incident-bridge-evidence";
import type { TracePath } from "./incident-trace-types";

export const RELAY_DEPOSITORY_ADDRESS =
  "0x4cd00e387622c35bddb9b4c962c136462338bc31";
export const RELAY_SOLANA_CHAIN_ID = 792703809;
export const SOLANA_USDC_MINT =
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// RelayErc20Deposit(address from, address token, uint256 amount, bytes32 id)
// RelayNativeDeposit(address from, uint256 amount, bytes32 id)
export const RELAY_ERC20_DEPOSIT_TOPIC =
  "0x1631099f98b099f2b144854a1f6d72b19a22320989a87018f58e8800be0c14f3";
export const RELAY_NATIVE_DEPOSIT_TOPIC =
  "0x8752a472e571a816aea92eec8dae9baf628e840f4929fbcc2d155e6233ff68a7";

export const RELAY_CHAIN_NAMES: Record<number, { name: string; explorer: string; vm: "evm" | "svm" }> = {
  1: { name: "Ethereum", explorer: "https://etherscan.io", vm: "evm" },
  10: { name: "Optimism", explorer: "https://optimistic.etherscan.io", vm: "evm" },
  56: { name: "BNB Chain", explorer: "https://bscscan.com", vm: "evm" },
  137: { name: "Polygon", explorer: "https://polygonscan.com", vm: "evm" },
  143: { name: "Monad", explorer: "https://monadvision.com", vm: "evm" },
  999: { name: "HyperEVM", explorer: "https://hyperevmscan.io", vm: "evm" },
  4663: { name: "Robinhood Chain", explorer: "https://robinhoodchain.blockscout.com", vm: "evm" },
  8453: { name: "Base", explorer: "https://basescan.org", vm: "evm" },
  42161: { name: "Arbitrum", explorer: "https://arbiscan.io", vm: "evm" },
  99901: { name: "Elysium", explorer: "https://elysium.kinetiq.xyz/explorer", vm: "evm" },
  792703809: { name: "Solana", explorer: "https://solscan.io", vm: "svm" },
};

export interface RelayDepositDetection {
  depository: string;
  depositor: string | null;
  token: string | null;
  amountRaw: string | null;
  depositId: string | null;
  instruction: string;
  isNative: boolean;
}

export interface RelayDestinationLiveCheck {
  chainId: number;
  chainName: string;
  vm: "evm" | "svm";
  destinationTxHash: string;
  recipient: string | null;
  amountReceivedUi: number | null;
  tokenSymbol: string | null;
  liveRecipientBalanceUi: number | null;
  recipientNativeBalanceUi: number | null;
  fundsStillUntouched: boolean | null;
  looksLikeGaslessUnifiedWallet: boolean;
  explorerTxUrl: string;
  explorerRecipientUrl: string | null;
}

export interface RelayCrossChainTrace {
  detected: boolean;
  originTxHash: string;
  deposit: RelayDepositDetection | null;
  relayExplorerUrl: string;
  requestId: string | null;
  status: "success" | "pending" | "refunded" | "failed" | "unknown";
  originChainId: number | null;
  destinationChainId: number | null;
  destinationChainName: string | null;
  destinationTxHashes: string[];
  destinationLive: RelayDestinationLiveCheck | null;
  summary: string;
}

export interface RawEvmReceiptLog {
  address?: string;
  topics?: string[];
  data?: string;
  instruction?: string;
}

/**
 * Extracts Relay Protocol Depository deposits from raw EVM receipt logs.
 */
export function detectRelayDepositsFromLogs(
  logs: RawEvmReceiptLog[]
): RelayDepositDetection[] {
  const results: RelayDepositDetection[] = [];
  const transferTopic =
    "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    const addr = (log.address ?? "").toLowerCase();
    const topics = (log.topics ?? []).map((t) => t.toLowerCase());
    const data = (log.data ?? "0x").toLowerCase();
    const instruction = log.instruction ?? `log ${i + 1}`;

    if (addr === RELAY_DEPOSITORY_ADDRESS && topics.length >= 1) {
      const hex = data.startsWith("0x") ? data.slice(2) : data;
      // RelayErc20Deposit(address from, address token, uint256 amount, bytes32 id)
      // All 4 args can be in data (non-indexed) or partly indexed in topics.
      if (hex.length >= 256) {
        const depositor = wordAddress(hex.slice(0, 64));
        const token = wordAddress(hex.slice(64, 128));
        const amountRaw = wordNumber(hex.slice(128, 192));
        const depositId = "0x" + hex.slice(192, 256);
        if (depositor && token && amountRaw !== null && amountRaw > 0n) {
          results.push({
            depository: RELAY_DEPOSITORY_ADDRESS,
            depositor,
            token,
            amountRaw: amountRaw.toString(),
            depositId,
            instruction,
            isNative: false,
          });
          continue;
        }
      }
      if (hex.length >= 192) {
        const depositor = wordAddress(hex.slice(0, 64));
        const amountRaw = wordNumber(hex.slice(64, 128));
        const depositId = "0x" + hex.slice(128, 192);
        if (depositor && amountRaw !== null && amountRaw > 0n) {
          results.push({
            depository: RELAY_DEPOSITORY_ADDRESS,
            depositor,
            token: null,
            amountRaw: amountRaw.toString(),
            depositId,
            instruction,
            isNative: true,
          });
          continue;
        }
      }
      // Fallback: Depository emitted an event even if ABI layout differs across v2/v3
      const fallbackAmt = hex.length >= 64 ? wordNumber(hex.slice(0, 64)) : null;
      results.push({
        depository: RELAY_DEPOSITORY_ADDRESS,
        depositor: topics[1] ? wordAddress(topics[1].slice(2)) : null,
        token: topics[2] ? wordAddress(topics[2].slice(2)) : null,
        amountRaw: fallbackAmt !== null ? fallbackAmt.toString() : null,
        depositId:
          topics[3] && /^0x[0-9a-f]{64}$/.test(topics[3])
            ? topics[3]
            : hex.length >= 256
              ? "0x" + hex.slice(192, 256)
              : null,
        instruction,
        isNative: false,
      });
    }
  }

  // Fallback: ERC-20 Transfer directly into Relay Depository if no explicit depository log parsed
  if (results.length === 0) {
    for (let i = 0; i < logs.length; i++) {
      const log = logs[i];
      const topics = (log.topics ?? []).map((t) => t.toLowerCase());
      const data = (log.data ?? "0x").toLowerCase();
      if (topics.length === 3 && topics[0] === transferTopic) {
        const to = wordAddress(topics[2].slice(2));
        if (to === RELAY_DEPOSITORY_ADDRESS) {
          const transferAmt = wordNumber(data.slice(2));
          results.push({
            depository: RELAY_DEPOSITORY_ADDRESS,
            depositor: wordAddress(topics[1].slice(2)),
            token: (log.address ?? "").toLowerCase(),
            amountRaw: transferAmt !== null ? transferAmt.toString() : null,
            depositId: null,
            instruction: log.instruction ?? `log ${i + 1}`,
            isNative: false,
          });
        }
      }
    }
  }

  return results;
}

export function hasRelayDeposit(receipt: BridgeReceipt): boolean {
  return (
    receipt.logs.some((l) => l.address === RELAY_DEPOSITORY_ADDRESS) ||
    receipt.transfers.some((t) => t.to === RELAY_DEPOSITORY_ADDRESS)
  );
}

async function inspectSolanaRelayFill(
  fillSignature: string,
  fetchImpl: typeof fetch
): Promise<RelayDestinationLiveCheck | null> {
  const rpcUrls = [
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim(),
    process.env.SOLANA_RPC_URL?.trim(),
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
  ].filter((u): u is string => Boolean(u));

  const solRpc = async <T>(method: string, params: unknown[]): Promise<T | null> => {
    for (const rpcUrl of rpcUrls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      try {
        const res = await fetchImpl(rpcUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as { result?: T; error?: unknown };
        if (json.error || json.result === undefined || json.result === null) continue;
        return json.result;
      } catch {
        // try next Solana RPC fallback
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  };

  const tx = await solRpc<{
    meta?: {
      err?: unknown;
      preTokenBalances?: Array<{
        accountIndex: number;
        owner?: string;
        mint?: string;
        uiTokenAmount?: { uiAmountString?: string };
      }>;
      postTokenBalances?: Array<{
        accountIndex: number;
        owner?: string;
        mint?: string;
        uiTokenAmount?: { uiAmountString?: string };
      }>;
    };
  }>("getTransaction", [
    fillSignature,
    { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
  ]);

  let recipient: string | null = null;
  let amountReceivedUi: number | null = null;
  let tokenMint: string | null = null;

  if (tx?.meta?.postTokenBalances) {
    const pre = tx.meta.preTokenBalances ?? [];
    for (const post of tx.meta.postTokenBalances) {
      const prev = pre.find((p) => p.accountIndex === post.accountIndex);
      const diff =
        Number(post.uiTokenAmount?.uiAmountString ?? 0) -
        Number(prev?.uiTokenAmount?.uiAmountString ?? 0);
      if (diff > 0.0001 && post.owner) {
        recipient = post.owner;
        amountReceivedUi = Number(diff.toFixed(6));
        tokenMint = post.mint ?? null;
        break;
      }
    }
  }

  let liveRecipientBalanceUi: number | null = null;
  let recipientNativeBalanceUi: number | null = null;

  if (recipient) {
    const [balRes, tokRes] = await Promise.all([
      solRpc<{ value?: number }>("getBalance", [recipient]),
      tokenMint
        ? solRpc<{
            value?: Array<{
              account?: {
                data?: { parsed?: { info?: { tokenAmount?: { uiAmountString?: string } } } };
              };
            }>;
          }>("getTokenAccountsByOwner", [
            recipient,
            { mint: tokenMint },
            { encoding: "jsonParsed" },
          ])
        : Promise.resolve(null),
    ]);

    if (typeof balRes?.value === "number") {
      recipientNativeBalanceUi = Number((balRes.value / 1e9).toFixed(6));
    }
    const uiStr =
      tokRes?.value?.[0]?.account?.data?.parsed?.info?.tokenAmount?.uiAmountString;
    if (uiStr !== undefined) {
      liveRecipientBalanceUi = Number(Number(uiStr).toFixed(6));
    }
  }

  const fundsStillUntouched =
    liveRecipientBalanceUi !== null && amountReceivedUi !== null
      ? liveRecipientBalanceUi >= amountReceivedUi * 0.99
      : null;

  const looksLikeGaslessUnifiedWallet =
    recipientNativeBalanceUi !== null &&
    recipientNativeBalanceUi === 0 &&
    tokenMint === SOLANA_USDC_MINT;

  return {
    chainId: RELAY_SOLANA_CHAIN_ID,
    chainName: "Solana",
    vm: "svm",
    destinationTxHash: fillSignature,
    recipient,
    amountReceivedUi,
    tokenSymbol: tokenMint === SOLANA_USDC_MINT ? "USDC" : tokenMint ? "SPL" : null,
    liveRecipientBalanceUi,
    recipientNativeBalanceUi,
    fundsStillUntouched,
    looksLikeGaslessUnifiedWallet,
    explorerTxUrl: `https://solscan.io/tx/${fillSignature}`,
    explorerRecipientUrl: recipient
      ? `https://solscan.io/account/${recipient}`
      : null,
  };
}

/**
 * Traces a Relay Protocol cross-chain deposit from an origin EVM transaction hash & logs.
 */
export async function traceRelayCrossChainDeposit(params: {
  originTxHash: string;
  logs: RawEvmReceiptLog[];
  requestIdHint?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<RelayCrossChainTrace> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const deposits = detectRelayDepositsFromLogs(params.logs);
  const deposit = deposits[0] ?? null;
  const defaultExplorerUrl = `https://relay.link/transaction/${params.originTxHash}`;

  if (!deposit && !params.requestIdHint) {
    return {
      detected: false,
      originTxHash: params.originTxHash,
      deposit: null,
      relayExplorerUrl: defaultExplorerUrl,
      requestId: null,
      status: "unknown",
      originChainId: null,
      destinationChainId: null,
      destinationChainName: null,
      destinationTxHashes: [],
      destinationLive: null,
      summary: "No Relay Protocol depository deposit detected in transaction logs.",
    };
  }

  let requestId: string | null = params.requestIdHint ?? deposit?.depositId ?? null;
  let status: RelayCrossChainTrace["status"] = "unknown";
  let originChainId: number | null = null;
  let destinationChainId: number | null = null;
  let destinationTxHashes: string[] = [];

  // 1. Optional authenticated Relay v3 requests lookup by origin tx hash (resolves custom wrapper depositIds!)
  const relayApiKey = process.env.RELAY_API_KEY?.trim();
  if (relayApiKey) {
    try {
      const res = await fetchImpl(
        `https://api.relay.link/requests/v3?hash=${encodeURIComponent(params.originTxHash)}`,
        {
          headers: { "x-api-key": relayApiKey, accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(4500),
        }
      );
      if (res.ok) {
        const body = asRecord(await res.json());
        const reqs = Array.isArray(body.requests) ? body.requests : [];
        const first = asRecord(reqs[0]);
        if (typeof first.id === "string") requestId = first.id;
        if (typeof first.status === "string") {
          const st = first.status.toLowerCase();
          if (st === "success" || st === "pending" || st === "refunded" || st === "failed") {
            status = st;
          }
        }
        const data = asRecord(first.data);
        const inTxs = Array.isArray(data.inTxs) ? data.inTxs : [];
        const outTxs = Array.isArray(data.outTxs) ? data.outTxs : [];
        const inFirst = asRecord(inTxs[0]);
        const outFirst = asRecord(outTxs[0]);
        if (typeof inFirst.chainId === "number") originChainId = inFirst.chainId;
        if (typeof outFirst.chainId === "number") destinationChainId = outFirst.chainId;
        destinationTxHashes = outTxs
          .map((t) => asRecord(t).hash)
          .filter((h): h is string => typeof h === "string" && h.length > 0);
      }
    } catch {
      // Fallback to keyless intents/status/v3
    }
  }

  // 2. Public keyless Relay status lookup via requestId / depositId
  if (status === "unknown" && requestId) {
    try {
      const res = await fetchImpl(
        `https://api.relay.link/intents/status/v3?requestId=${encodeURIComponent(requestId)}`,
        {
          headers: { accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(4500),
        }
      );
      if (res.ok) {
        const body = asRecord(await res.json());
        const st = typeof body.status === "string" ? body.status.toLowerCase() : "unknown";
        if (st === "success" || st === "pending" || st === "refunded" || st === "failed") {
          status = st;
        }
        if (typeof body.originChainId === "number") originChainId = body.originChainId;
        if (typeof body.destinationChainId === "number") {
          destinationChainId = body.destinationChainId;
        }
        if (Array.isArray(body.txHashes)) {
          destinationTxHashes = body.txHashes.filter(
            (h): h is string => typeof h === "string" && h.length > 0
          );
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const destMeta =
    destinationChainId !== null ? RELAY_CHAIN_NAMES[destinationChainId] : undefined;
  const destinationChainName =
    destMeta?.name ??
    (destinationChainId !== null ? `Chain #${destinationChainId}` : null);

  let destinationLive: RelayDestinationLiveCheck | null = null;
  if (
    status === "success" &&
    destinationChainId === RELAY_SOLANA_CHAIN_ID &&
    destinationTxHashes[0]
  ) {
    destinationLive = await inspectSolanaRelayFill(
      destinationTxHashes[0],
      fetchImpl
    );
  } else if (
    status === "success" &&
    destinationChainId !== null &&
    destMeta &&
    destinationTxHashes[0]
  ) {
    destinationLive = {
      chainId: destinationChainId,
      chainName: destMeta.name,
      vm: destMeta.vm,
      destinationTxHash: destinationTxHashes[0],
      recipient: null,
      amountReceivedUi: null,
      tokenSymbol: null,
      liveRecipientBalanceUi: null,
      recipientNativeBalanceUi: null,
      fundsStillUntouched: null,
      looksLikeGaslessUnifiedWallet: false,
      explorerTxUrl: `${destMeta.explorer}/tx/${destinationTxHashes[0]}`,
      explorerRecipientUrl: null,
    };
  }

  const relayExplorerUrl =
    requestId && status !== "unknown"
      ? `https://relay.link/transaction/${requestId}`
      : defaultExplorerUrl;

  let summary = "";
  if (destinationLive?.recipient && destinationLive.fundsStillUntouched) {
    summary = `Bridged via Relay Protocol to ${destinationLive.chainName} recipient ${destinationLive.recipient}. LIVE CHECK: ${destinationLive.liveRecipientBalanceUi} ${destinationLive.tokenSymbol ?? "tokens"} is STILL sitting untouched there${destinationLive.looksLikeGaslessUnifiedWallet ? " (0-SOL gasless unified-balance wallet pattern — verify if this is your own app wallet before assuming funds are stolen!)" : ""}.`;
  } else if (destinationLive?.recipient) {
    summary = `Bridged via Relay Protocol to ${destinationLive.chainName} recipient ${destinationLive.recipient} (${destinationLive.amountReceivedUi ?? ""} ${destinationLive.tokenSymbol ?? ""}). Live balance at recipient: ${destinationLive.liveRecipientBalanceUi ?? "unknown"}.`;
  } else if (destinationChainName && destinationTxHashes[0]) {
    summary = `Bridged via Relay Protocol to ${destinationChainName} (fill tx ${destinationTxHashes[0]}).`;
  } else {
    summary = `Deposited into Relay: Depository (${RELAY_DEPOSITORY_ADDRESS}) for cross-chain settlement. Inspect the destination chain fill at ${relayExplorerUrl}.`;
  }

  return {
    detected: true,
    originTxHash: params.originTxHash,
    deposit,
    relayExplorerUrl,
    requestId: status !== "unknown" ? requestId : deposit?.depositId ?? null,
    status,
    originChainId,
    destinationChainId,
    destinationChainName,
    destinationTxHashes,
    destinationLive,
    summary,
  };
}

/**
 * Adapter for `incident-bridge-trace.ts` so `/wallet-incident` trace automatically shows Relay routes.
 */
export async function matchRelayBridge(
  source: BridgeReceipt,
  fetchImpl: typeof fetch = fetch
): Promise<TracePath[]> {
  if (!hasRelayDeposit(source)) return [];
  const trace = await traceRelayCrossChainDeposit({
    originTxHash: source.hash,
    logs: source.logs,
    fetchImpl,
  });
  if (!trace.detected) return [];

  const amountDetail =
    trace.deposit?.token && trace.deposit.amountRaw !== null
      ? bridgeAmount(source.network, trace.deposit.token, BigInt(trace.deposit.amountRaw))
      : "Funds deposited to Relay: Depository";

  const steps: TracePath["steps"] = [
    {
      label: "Deposited into Relay Protocol Depository",
      detail: `${amountDetail}${trace.deposit?.depositId ? ` (depositId ${trace.deposit.depositId.slice(0, 14)}...)` : ""}.`,
      receipts: [{ network: source.network, hash: source.hash }],
    },
    {
      label: trace.destinationChainName
        ? `Cross-chain fill on ${trace.destinationChainName}`
        : "Cross-chain Relay settlement (inspect on Relay Explorer)",
      detail: trace.summary,
      receipts: [],
    },
  ];

  return [
    {
      title: trace.destinationChainName
        ? `Relay Protocol · Bridged to ${trace.destinationChainName}`
        : "Relay Protocol · Cross-chain deposit detected",
      steps,
      ...(trace.destinationLive?.amountReceivedUi && trace.destinationLive.tokenSymbol
        ? {
            payout: {
              amount: String(trace.destinationLive.amountReceivedUi),
              asset: `${trace.destinationLive.tokenSymbol} (${trace.destinationLive.chainName})`,
            },
          }
        : {}),
    },
  ];
}

export function formatRelayAmountHuman(raw: bigint, decimals: number): string {
  return displayUnits(raw, decimals);
}
