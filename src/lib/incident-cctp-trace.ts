import { EVM_CHAINS } from "./evm-security";
import { isEvmTxHash } from "./evm-incident";
import {
  asRecord, bridgeAmount, bridgeUsdc, eventBytes, wordAddress, wordNumber, zeroAddress,
  type BridgeReceipt, type BridgeReceiptReader, type BridgeTransfer,
} from "./incident-bridge-evidence";
import type { TraceNetwork, TracePath } from "./incident-trace-types";

// Circle CCTP V2 mainnet deployments shared by Base and Ethereum.
const transmitter = "0x81d40f21f12a8f0e3252bccb954d722d4c464b64";
const messenger = "0x28b5a0e9c621a5badaa536219b3a228c8168cf5d";
const minter = "0xfd78ee919681417d192449715b2594ab58f5d002";
const sentTopic = "0x8c5261668696ce22758910d05bab8f186d6eb247ceac2af2e82c7dc17669b036";
const receivedTopic = "0xff48c13eda96b1cceacc6b9edeedc9e9db9d6226afbc30146b720c19d3addb1c";
const domains = { base: 6, ethereum: 0, bsc: null } as const;
const fromDomain = (domain: number): "base" | "ethereum" | null => domain === 6 ? "base" : domain === 0 ? "ethereum" : null;
const emptyNonce = "0x" + "0".repeat(64);

type BurnBody = NonNullable<ReturnType<typeof burnBody>>;

function burnBody(raw: string) {
  const body = raw.slice(2);
  if (body.length < 456 || body.slice(0, 8) !== "00000001") return null;
  const token = wordAddress(body.slice(8, 72));
  const recipient = wordAddress(body.slice(72, 136));
  const amount = wordNumber(body.slice(136, 200));
  const sender = wordAddress(body.slice(200, 264));
  const maxFee = wordNumber(body.slice(264, 328));
  const fee = wordNumber(body.slice(328, 392));
  if (!token || !recipient || recipient === zeroAddress || !sender || amount === null || amount <= 0n ||
    maxFee === null || fee === null || fee > maxFee || fee >= amount) return null;
  return { raw, token, recipient, sender, amount, fee };
}

function parseMessage(raw: string) {
  const bytes = raw.slice(2);
  if (bytes.length < 752 || bytes.slice(0, 8) !== "00000001") return null;
  const sourceDomain = Number.parseInt(bytes.slice(8, 16), 16);
  const destinationDomain = Number.parseInt(bytes.slice(16, 24), 16);
  const nonce = "0x" + bytes.slice(24, 88);
  const sender = wordAddress(bytes.slice(88, 152));
  const recipient = wordAddress(bytes.slice(152, 216));
  const source = fromDomain(sourceDomain);
  const destination = fromDomain(destinationDomain);
  const body = burnBody("0x" + bytes.slice(296));
  if (!source || !destination || source === destination || sender !== messenger || recipient !== messenger ||
    !body || body.token !== bridgeUsdc[source].contract) return null;
  return { raw, source, destination, sourceDomain, nonce, body };
}

function sourceMessages(receipt: BridgeReceipt, movement?: BridgeTransfer) {
  return receipt.logs.flatMap(log => {
    if (log.address !== transmitter || log.topics[0] !== sentTopic) return [];
    const raw = eventBytes(log.data, 0);
    const message = raw && parseMessage(raw);
    if (!message || message.source !== receipt.network || message.nonce !== emptyNonce) return [];
    const { body } = message;
    const burns = receipt.transfers.filter(transfer =>
      transfer.token === body.token && transfer.from === minter && transfer.to === zeroAddress && transfer.amount === body.amount);
    if (burns.length !== 1) return [];
    if (movement && (movement.token !== body.token || movement.amount !== body.amount ||
      (movement.instruction !== burns[0].instruction && (movement.from !== body.sender || movement.to !== minter)))) return [];
    return [message];
  });
}

// Iris assigns nonce, executed finality, fee, and expiration after the source emits its message.
function sameSourceMessage(source: string, attested: string) {
  const immutable = (message: string) => [message.slice(0, 26), message.slice(90, 290), message.slice(298, 626), message.slice(754)];
  const attestedParts = immutable(attested);
  return immutable(source).every((part, index) => part === attestedParts[index]);
}

function receivedMessages(receipt: BridgeReceipt, movement?: BridgeTransfer) {
  return receipt.logs.flatMap(log => {
    if (log.address !== transmitter || log.topics[0] !== receivedTopic || log.topics.length !== 4) return [];
    const sourceDomain = wordNumber(log.data.slice(2, 66));
    const source = sourceDomain !== null && fromDomain(Number(sourceDomain));
    const sender = wordAddress(log.data.slice(66, 130));
    const raw = eventBytes(log.data, 2);
    const body = raw && burnBody(raw);
    if (!source || source === receipt.network || domains[receipt.network] === null || sender !== messenger ||
      !body || body.token !== bridgeUsdc[source].contract || log.topics[2] === emptyNonce) return [];
    const matchesMint = (transfer: BridgeTransfer) => transfer.from === zeroAddress && transfer.to === body.recipient &&
      transfer.token === bridgeUsdc[receipt.network].contract && transfer.amount === body.amount - body.fee;
    if (!receipt.transfers.some(matchesMint) || (movement && !matchesMint(movement))) return [];
    return [{ source, nonce: log.topics[2], body }];
  });
}

export function cctpMintOrigin(receipt: BridgeReceipt, movement: BridgeTransfer) {
  const messages = receivedMessages(receipt, movement);
  return messages.length === 1 ? { network: messages[0].source, wallet: messages[0].body.sender } : null;
}

export function hasCctpBurn(receipt: BridgeReceipt) {
  return domains[receipt.network] !== null && receipt.logs.some(log => log.address === transmitter && log.topics[0] === sentTopic);
}

function path(source: BridgeReceipt, target: BridgeReceipt, body: BurnBody): TracePath {
  return {
    title: "Circle CCTP V2 · Confirmed bridge",
    arrival: { chainId: EVM_CHAINS[target.network].chainId, hash: target.hash, recipient: body.recipient },
    steps: [
      { label: "USDC burned on source chain", detail: bridgeAmount(source.network, body.token, body.amount),
        receipts: [{ network: source.network, hash: source.hash }] },
      { label: "USDC minted on destination chain",
        detail: bridgeAmount(target.network, bridgeUsdc[target.network].contract, body.amount - body.fee) +
          " received by " + body.recipient + ". Bridge fee " + bridgeAmount(target.network, bridgeUsdc[target.network].contract, body.fee) + ".",
        receipts: [{ network: target.network, hash: target.hash }] },
    ],
  };
}

export async function matchCctp(
  source: BridgeReceipt, selected: BridgeTransfer | undefined, read: BridgeReceiptReader, json: (url: URL) => Promise<unknown>,
  knownDestination?: { receipt: BridgeReceipt; movement: BridgeTransfer },
): Promise<TracePath[]> {
  const sent = sourceMessages(source, selected);
  if (!sent.length) return [];
  const url = new URL("https://iris-api.circle.com/v2/messages/" + domains[source.network]);
  url.searchParams.set("transactionHash", source.hash);
  const response = asRecord(await json(url));
  if (!Array.isArray(response.messages)) return [];
  const results: TracePath[] = [];
  for (const item of response.messages.slice(0, 6)) {
    const row = asRecord(item);
    if (row.status !== "complete" || row.cctpVersion !== 2 || typeof row.message !== "string" ||
      !/^0x(?:[a-f\d]{2})+$/i.test(row.message)) continue;
    const message = parseMessage(row.message.toLowerCase());
    if (!message || message.source !== source.network || message.nonce !== row.eventNonce ||
      !sent.some(candidate => sameSourceMessage(candidate.raw, message.raw))) continue;
    const hash = typeof row.destinationMintTxHash === "string" ? row.destinationMintTxHash.toLowerCase() : null;
    const target = knownDestination?.receipt ?? (isEvmTxHash(hash) ? await read(message.destination, hash) : null);
    if (!target || target.network !== message.destination || (hash && target.hash !== hash)) continue;
    const matches = receivedMessages(target, knownDestination?.movement);
    if (!matches.some(match => match.nonce === message.nonce && match.source === message.source && match.body.raw === message.body.raw)) continue;
    results.push(path(source, target, message.body));
  }
  return results;
}
