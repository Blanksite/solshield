import { displayUnits } from "./airdrop-effects";
import evidence from "./incident-cases/mamahramonu-trace-evidence.json";
import { mamahramonuCase, mamahramonuValuation } from "./incident-mamahramonu";
import { isTraceNetwork, type TraceReceipt, type TraceResult } from "./incident-trace-types";

const { receipts, intents, circle } = evidence;
const [bscDelegation, baseTransfer, earlyUsdt, withdrawal, laterUsdt, fxion] = mamahramonuCase.receipts;
const receiver = mamahramonuValuation.recipient;
const victim = baseTransfer.wallet;
const zero = "0x" + "0".repeat(40);
const canonicalEthUsdc = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const bnbUsdc = "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
const daiToken = "0x6b175474e89094c44da98b954eedeac495271d0f";
const settlement = "0x9008d19f58aabd9ed0d60971565aa8510560ab41";
const baseUsdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const usdt = "0x55d398326f99059ff775485246999027b3197955";
const fxionToken = "0x9b8e987e6fec8cf1380c4dca7071e2c7853aeea1";

function ref(network: string, hash: string): TraceReceipt {
  if (!isTraceNetwork(network)) throw new Error("Unsupported case network");
  return { network, hash };
}

function value(receipt: { transfers: typeof receipts.circleMint.transfers }, token: string, from: string | null, to: string | null) {
  const matches = receipt.transfers.filter(log => log.token === token && (!from || log.from === from) && (!to || log.to === to));
  if (matches.length !== 1) throw new Error("Case transfer evidence is missing or ambiguous");
  return BigInt(matches[0].units);
}

function units(n: bigint, decimals = 6) {
  const [whole, fraction] = displayUnits(n, decimals).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}

function tx(receipt: { network: string; hash: string }) {
  return ref(receipt.network, receipt.hash);
}

function original(receipt: typeof earlyUsdt) {
  return ref(receipt.network, receipt.signature);
}

function native(receipt: typeof receipts.nativeBnb, ticker: string) {
  if (receipt.from !== victim || receipt.to !== receiver || BigInt(receipt.value) <= 0n) throw new Error("Native transfer evidence changed");
  return { label: ticker + " transfer", detail: units(BigInt(receipt.value), 18) + " " + ticker + " → " + receiver, receipts: [tx(receipt)] };
}

function bridgedOrder(source: typeof receipts.usdtSwap, target: typeof receipts.usdtPayout, inputToken: string) {
  const intent = intents.find(record => record.originHash === source.hash && record.destinationHash === target.hash);
  if (!intent || intent.status !== "SUCCESS" || intent.recipient !== receiver || source.time >= target.time ||
      source.order?.owner !== receiver || source.order.contract !== settlement) throw new Error("NEAR Intents settlement evidence mismatch");
  const amountIn = value(source, inputToken, receiver, settlement);
  const deposit = value(source, bnbUsdc, settlement, intent.deposit);
  const credit = value(target, canonicalEthUsdc, target.from, receiver);
  if (deposit !== BigInt(intent.amountIn) || credit !== BigInt(intent.amountOut)) throw new Error("NEAR Intents amounts did not match both receipts");
  // CoW Trade data starts with the sell token, buy token, and their amounts.
  const words = source.order.data.slice(2).match(/.{64}/g);
  if (!words || "0x" + words[0].slice(-40) !== inputToken || "0x" + words[1].slice(-40) !== bnbUsdc ||
    BigInt("0x" + words[2]) !== amountIn || BigInt("0x" + words[3]) !== deposit) {
    throw new Error("CoW Trade event did not match the wallet input and deposit");
  }
  return { amountIn, deposit, credit };
}

export function mamahramonuTrace(): TraceResult {
  const { usdtSwap, fxionSwap, usdtPayout, fxionPayout, circleBurn, circleMint, dai, delegation } = receipts;
  const usdtBridge = bridgedOrder(usdtSwap, usdtPayout, usdt);
  const fxionBridge = bridgedOrder(fxionSwap, fxionPayout, fxionToken);
  const burnt = value(circleBurn, baseUsdc, null, zero);
  const minted = value(circleMint, canonicalEthUsdc, zero, receiver);
  const message = circle.message.toLowerCase().slice(2);
  if (circle.status !== "complete" || !message || circle.message.toLowerCase() !== circle.receivedMessage.toLowerCase() ||
    circle.sourceHash !== circleBurn.hash || circle.destinationHash !== circleMint.hash ||
    circle.sourceDomain !== "6" || circle.destinationDomain !== "0" || "0x" + message.slice(24, 88) !== circle.nonce ||
    "0x" + message.slice(392, 432) !== receiver || burnt <= minted) throw new Error("Circle bridge message evidence mismatch");
  const spent = value(dai, canonicalEthUsdc, receiver, null);
  const received = value(dai, daiToken, dai.to, receiver);
  if (spent !== usdtBridge.credit + fxionBridge.credit + minted || spent * 10n ** 12n !== received ||
      dai.from !== receiver || dai.time <= Math.max(usdtPayout.time, fxionPayout.time, circleMint.time)) {
    throw new Error("DAI conversion did not reconcile to the three credits");
  }
  if (delegation.type !== "0x4" || delegation.from !== victim || delegation.to !== victim || !delegation.authorization) {
    throw new Error("Ethereum delegation evidence mismatch");
  }
  return {
    summary: "Three bridge payouts reached the same recipient. The combined USDC matches the amount used in the DAI swap.",
    outcome: { amount: units(received, 18), asset: "DAI", network: "ethereum", recipient: receiver },
    paths: [{
      title: "BNB Chain · USDT route",
      payout: { amount: units(usdtBridge.credit), asset: "USDC" },
      steps: [
        { label: "Two USDT outflows", detail: "1,891.124065650665525552 USDT before the LP withdrawal and 10,102.924831221830083803 USDT after it.", receipts: [original(earlyUsdt), original(laterUsdt)] },
        { label: "CoW Swap → NEAR Intents", detail: units(usdtBridge.amountIn, 18) + " USDT sold for " + units(usdtBridge.deposit, 18) + " USDC deposited to NEAR Intents.", receipts: [tx(usdtSwap)] },
        { label: "Payout on Ethereum", detail: "NEAR Intents links this payout to the CoW Swap settlement.", receipts: [tx(usdtPayout)] },
      ],
    }, {
      title: "BNB Chain · FXIon route",
      payout: { amount: units(fxionBridge.credit), asset: "USDC" },
      steps: [
        { label: "FXIon outflow", detail: "19.734119255412757089 FXIon transferred to the same first recipient.", receipts: [original(fxion)] },
        { label: "CoW Swap → NEAR Intents", detail: units(fxionBridge.amountIn, 18) + " FXIon sold for " + units(fxionBridge.deposit, 18) + " USDC deposited to NEAR Intents.", receipts: [tx(fxionSwap)] },
        { label: "Payout on Ethereum", detail: "NEAR Intents links this payout to the CoW Swap settlement.", receipts: [tx(fxionPayout)] },
      ],
    }, {
      title: "Base · USDC route",
      payout: { amount: units(minted), asset: "USDC" },
      steps: [
        { label: "USDC outflow on Base", detail: "9,805.455106 USDC transferred to the same first recipient.", receipts: [original(baseTransfer)] },
        { label: "Circle CCTP burn on Base", detail: units(burnt) + " USDC burned for delivery to Ethereum.", receipts: [tx(circleBurn)] },
        { label: "Circle CCTP mint on Ethereum", detail: "The source attestation matches the destination message. Bridge fee " + units(burnt - minted) + " USDC.", receipts: [tx(circleMint)] },
      ],
    }, {
      title: "Ethereum · Three payouts combine",
      steps: [
        { label: "USDC converted to DAI", detail: units(spent) + " USDC → " + units(received, 18) + " DAI via the Lite PSM. The DAI went back to the same recipient.", receipts: [tx(dai)] },
      ],
    }],
    context: [
      native(receipts.nativeBnb, "BNB"),
      native(receipts.nativeEth, "ETH on Base"),
      { label: "PancakeSwap LP withdrawal", detail: "The pool paid the original wallet. This transfer is excluded from the outgoing total.", receipts: [original(withdrawal)] },
      { label: "July EIP-7702 delegations", detail: "Both chains point to " + delegation.authorization + ". The cause of the November incident remains undetermined.", receipts: [tx(delegation), original(bscDelegation)] },
    ],
    limitations: [
      "The original estimate of $22,436 covers the four outgoing token transfers. The two native transfers, bridge payouts and DAI conversion are shown separately.",
      "These receipts establish addresses and movements through the DAI swap. They do not establish who controlled the wallet.",
    ],
  };
}
