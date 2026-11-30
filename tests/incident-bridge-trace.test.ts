import { describe, expect, it, vi } from "vitest";
import { createBridgeTrace } from "../src/lib/incident-bridge-trace";
import { bridgeUsdc, zeroAddress, type BridgeReceipt } from "../src/lib/incident-bridge-evidence";
import { matchCctp } from "../src/lib/incident-cctp-trace";
import { matchNearIntents } from "../src/lib/incident-near-trace";

const hash = (digit: string) => "0x" + digit.repeat(64);
const address = (digit: string) => "0x" + digit.repeat(40);
const word = (value: bigint | string) => typeof value === "bigint" ? value.toString(16).padStart(64, "0") : value.slice(2).padStart(64, "0");
const uint32 = (value: number) => value.toString(16).padStart(8, "0");
const bytes = (value: string) => value.slice(2);
const dynamic = (data: string) => word(BigInt(data.length / 2)) + data.padEnd(Math.ceil(data.length / 64) * 64, "0");

const sender = address("a");
const recipient = address("b");
const transmitter = "0x81d40f21f12a8f0e3252bccb954d722d4c464b64";
const messenger = "0x28b5a0e9c621a5badaa536219b3a228c8168cf5d";
const minter = "0xfd78ee919681417d192449715b2594ab58f5d002";
const sent = "0x8c5261668696ce22758910d05bab8f186d6eb247ceac2af2e82c7dc17669b036";
const received = "0xff48c13eda96b1cceacc6b9edeedc9e9db9d6226afbc30146b720c19d3addb1c";

function circleFixture() {
  const nonce = hash("c");
  const baseToken = bridgeUsdc.base.contract;
  const ethToken = bridgeUsdc.ethereum.contract;
  const body = (fee: bigint, expiry: bigint) => [
    uint32(1), word(baseToken), word(recipient), word(2_000_000n), word(sender), word(17n), word(fee), word(expiry),
  ].join("");
  const header = uint32(1) + uint32(6) + uint32(0);
  const senderRecipient = word(messenger) + word(messenger) + word(zeroAddress);
  const sourceMessage = header + bytes(hash("0")) + senderRecipient + uint32(1000) + uint32(0) + body(0n, 0n);
  const attested = header + bytes(nonce) + senderRecipient + uint32(1000) + uint32(1000) + body(17n, 333n);
  const source: BridgeReceipt = {
    network: "base", hash: hash("1"),
    logs: [{ address: transmitter, topics: [sent], data: "0x" + word(32n) + dynamic(sourceMessage), instruction: "log 3" }],
    transfers: [
      { token: baseToken, from: sender, to: minter, amount: 2_000_000n, instruction: "log 1" },
      { token: baseToken, from: minter, to: zeroAddress, amount: 2_000_000n, instruction: "log 2" },
    ],
  };
  const target: BridgeReceipt = {
    network: "ethereum", hash: hash("2"),
    logs: [{ address: transmitter, topics: [received, "0x" + word(sender), nonce, "0x" + word(1000n)],
      data: "0x" + word(6n) + word(messenger) + word(96n) + dynamic(body(17n, 333n)), instruction: "log 2" }],
    transfers: [{ token: ethToken, from: zeroAddress, to: recipient, amount: 1_999_983n, instruction: "log 1" }],
  };
  const response = { messages: [{ status: "complete", cctpVersion: 2,
    destinationMintTxHash: target.hash, eventNonce: nonce, message: "0x" + attested }] };
  return { source, target, response };
}

describe("automatic bridge trace", () => {
  it("finds the CCTP mint and can trace back via the distinct sender encoded in its message", async () => {
    const { source, target, response } = circleFixture();
    const history = vi.fn(async () => [{ hash: source.hash, time: 100, method: "depositForBurn" }]);
    const read = async (_: string, id: string) => id === source.hash ? structuredClone(source) : structuredClone(target);
    const json = vi.fn(async () => response);
    const agent = createBridgeTrace(history, read, json);
    const match = [{ network: "base", hash: source.hash }, { network: "ethereum", hash: target.hash }];
    const refs = (routes: Awaited<ReturnType<typeof agent.forward>>) => routes.flatMap(route => route.steps.flatMap(step => step.receipts));
    expect(refs(await agent.forward({ network: "base", hash: source.hash, direction: "forward", instruction: "log 1" }))).toEqual(match);
    expect(refs(await agent.backward({ network: "ethereum", hash: target.hash, direction: "backward", instruction: "log 1" }, 120))).toEqual(match);
    expect(history).toHaveBeenCalledWith("base", sender, 120);
    expect(json.mock.calls[0]).toBeDefined();
  });

  it("rejects a CCTP mint with a different nonce, even if recipient and amount match", async () => {
    const { source, target, response } = circleFixture();
    target.logs[0].topics[2] = hash("d");
    await expect(matchCctp(source, source.transfers[0], async () => target, async () => response)).resolves.toEqual([]);
  });

  it("matches a direct NEAR Intents deposit by the two receipt hashes, asset contracts and amounts", async () => {
    const deposit = address("c");
    const origin: BridgeReceipt = {
      network: "bsc", hash: hash("3"), logs: [], transfers: [
        { instruction: "log 1", from: sender, to: deposit, token: bridgeUsdc.bsc.contract, amount: 9n * 10n ** 18n },
      ],
    };
    const target: BridgeReceipt = {
      network: "ethereum", hash: hash("4"), logs: [], transfers: [
        { instruction: "log 1", from: address("d"), to: recipient, token: bridgeUsdc.ethereum.contract, amount: 8_900_000n },
      ],
    };
    const response = {
      status: "SUCCESS",
      swapDetails: { amountIn: origin.transfers[0].amount.toString(), amountOut: "8900000",
        originChainTxHashes: [{ hash: origin.hash }], destinationChainTxHashes: [{ hash: target.hash }] },
      quoteResponse: {
        quote: { depositAddress: deposit },
        quoteRequest: { depositMode: "SIMPLE", depositType: "ORIGIN_CHAIN", recipientType: "DESTINATION_CHAIN", recipient,
          originAsset: "nep141:bnb-" + bridgeUsdc.bsc.contract + ".omdep.near",
          destinationAsset: "nep141:eth-" + bridgeUsdc.ethereum.contract + ".omft.near" },
      },
    };
    const read = async () => target;
    const agent = createBridgeTrace(async () => [], async (_, id) => id === origin.hash ? origin : target, async () => response);
    const [route] = await agent.forward({ network: "bsc", hash: origin.hash, direction: "forward", instruction: "log 1" });
    expect(route.title).toMatch(/NEAR Intents/);
    expect(route.steps[1].detail).toContain("8.9 USDC");
    const match = () => matchNearIntents(origin, sender, origin.transfers[0], read, async () => response);
    target.transfers[0].token = address("f");
    await expect(match()).resolves.toEqual([]);
    target.transfers[0].token = bridgeUsdc.ethereum.contract;
    response.swapDetails.originChainTxHashes[0].hash = hash("9");
    await expect(match()).resolves.toEqual([]);
  });
});
