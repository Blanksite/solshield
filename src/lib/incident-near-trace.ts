import { EVM_CHAINS } from "./evm-security";
import { isEvmTxHash } from "./evm-incident";
import {
  asRecord, bridgeAmount, evmAddress, wordAddress, wordNumber, zeroAddress,
  type BridgeReceipt, type BridgeReceiptReader, type BridgeTransfer,
} from "./incident-bridge-evidence";
import { isTraceNetwork, type TracePath } from "./incident-trace-types";

const cowSettlement = "0x9008d19f58aabd9ed0d60971565aa8510560ab41";
const cowTrade = "0xa07a543ab8a018198e99ca0184c93fe9050a79400a0a723441f84de1d972cc17";

function nearAsset(value: unknown) {
  if (typeof value !== "string") return null;
  const match = /^nep141:(eth|base|bnb)-(0x[a-f\d]{40})\.om(?:ft|dep)\.near$/i.exec(value);
  if (!match) return null;
  const network = ({ eth: "ethereum", base: "base", bnb: "bsc" } as Record<string, string>)[match[1].toLowerCase()];
  return isTraceNetwork(network) ? { network, token: match[2].toLowerCase() } : null;
}

function indexedAmount(value: unknown): bigint | null {
  return typeof value === "string" && /^[1-9]\d{0,77}$/.test(value) ? BigInt(value) : null;
}

function transactionHashes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 4) return [];
  const hashes = value.map(row => asRecord(row).hash);
  return hashes.every(isEvmTxHash) ? [...new Set(hashes.map(hash => hash.toLowerCase()))] : [];
}

function orderDeposits(receipt: BridgeReceipt, wallet: string, selected?: BridgeTransfer) {
  return receipt.logs.flatMap(log => {
    if (log.address !== cowSettlement || log.topics[0] !== cowTrade || wordAddress(log.topics[1]?.slice(2)) !== wallet) return [];
    const words = log.data.slice(2).match(/.{64}/g) ?? [];
    const sell = wordAddress(words[0]);
    const buy = wordAddress(words[1]);
    const sellAmount = wordNumber(words[2]);
    const buyAmount = wordNumber(words[3]);
    const inputs = receipt.transfers.filter(transfer =>
      transfer.from === wallet && transfer.to === cowSettlement && transfer.token === sell && transfer.amount === sellAmount);
    if (inputs.length !== 1 || (selected && inputs[0].instruction !== selected.instruction)) return [];
    const deposits = receipt.transfers.filter(transfer =>
      transfer.from === cowSettlement && transfer.to !== wallet && transfer.to !== zeroAddress &&
      transfer.token === buy && transfer.amount === buyAmount);
    return deposits.length === 1 ? deposits : [];
  });
}

export async function matchNearIntents(
  origin: BridgeReceipt, wallet: string, selected: BridgeTransfer | undefined, read: BridgeReceiptReader,
  json: (url: URL) => Promise<unknown>, knownDestination?: { receipt: BridgeReceipt; movement: BridgeTransfer },
): Promise<TracePath[]> {
  const transfers = selected ? [selected] : origin.transfers;
  const deposits = [
    ...orderDeposits(origin, wallet, selected).map(transfer => ({ transfer, cow: true })),
    ...transfers.filter(transfer => transfer.from === wallet && transfer.to !== wallet && transfer.to !== zeroAddress &&
      transfer.to !== cowSettlement).map(transfer => ({ transfer, cow: false })),
  ];
  const candidates = [...new Map(deposits.slice(0, 3).map(deposit => [deposit.transfer.instruction, deposit])).values()];
  const routes = await Promise.allSettled(candidates.map(async ({ transfer, cow }) => {
    const url = new URL("https://1click.chaindefuser.com/v0/status");
    url.searchParams.set("depositAddress", transfer.to);
    const status = asRecord(await json(url));
    const details = asRecord(status.swapDetails);
    const quoteResponse = asRecord(status.quoteResponse);
    const request = asRecord(quoteResponse.quoteRequest);
    const quote = asRecord(quoteResponse.quote);
    const sourceAsset = nearAsset(request.originAsset);
    const targetAsset = nearAsset(request.destinationAsset);
    const recipient = evmAddress(request.recipient);
    const amount = indexedAmount(details.amountOut);
    const inputHashes = transactionHashes(details.originChainTxHashes);
    const outputHashes = transactionHashes(details.destinationChainTxHashes);
    if (status.status !== "SUCCESS" || evmAddress(quote.depositAddress) !== transfer.to ||
      (request.depositMode !== undefined && request.depositMode !== "SIMPLE") || request.depositType !== "ORIGIN_CHAIN" ||
      request.recipientType !== "DESTINATION_CHAIN" || !sourceAsset || sourceAsset.network !== origin.network ||
      sourceAsset.token !== transfer.token || indexedAmount(details.amountIn) !== transfer.amount ||
      inputHashes.length !== 1 || inputHashes[0] !== origin.hash || !targetAsset || targetAsset.network === origin.network ||
      !recipient || recipient === zeroAddress || amount === null || !outputHashes.length) return null;
    const targets = knownDestination
      ? [knownDestination.receipt]
      : await Promise.all(outputHashes.map(hash => read(targetAsset.network, hash)));
    const matchesPayout = (row: BridgeTransfer) => row.token === targetAsset.token && row.to === recipient &&
      row.from !== recipient && row.amount === amount;
    if (knownDestination && !matchesPayout(knownDestination.movement)) return null;
    const matches = targets.filter(target => target && target.network === targetAsset.network &&
      outputHashes.includes(target.hash) && target.transfers.filter(matchesPayout).length === 1);
    if (matches.length !== 1) return null;
    const target = matches[0]!;
    return {
      title: "NEAR Intents · Confirmed bridge",
      arrival: { chainId: EVM_CHAINS[target.network].chainId, hash: target.hash, recipient },
      steps: [
        { label: cow ? "CoW Swap → NEAR Intents deposit" : "NEAR Intents deposit",
          detail: bridgeAmount(origin.network, transfer.token, transfer.amount) + " sent to " + transfer.to + ".",
          receipts: [{ network: origin.network, hash: origin.hash }] },
        { label: "NEAR Intents payout",
          detail: bridgeAmount(target.network, targetAsset.token, amount) + " received by " + recipient + ".",
          receipts: [{ network: target.network, hash: target.hash }] },
      ],
    } satisfies TracePath;
  }));
  return routes.flatMap(route => route.status === "fulfilled" && route.value ? [route.value] : []);
}
