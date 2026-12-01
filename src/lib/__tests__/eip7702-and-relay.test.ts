import { describe, expect, it } from "vitest";
import {
  CALIBUR_EXECUTE_SELECTOR,
  parseCaliburExecuteInput,
  parseEip7702Code,
  parseEip7702Transaction,
} from "../eip7702-inspector";
import {
  detectRelayDepositsFromLogs,
  RELAY_DEPOSITORY_ADDRESS,
  RELAY_ERC20_DEPOSIT_TOPIC,
  RELAY_SOLANA_CHAIN_ID,
  SOLANA_USDC_MINT,
  traceRelayCrossChainDeposit,
} from "../incident-relay-trace";

describe("eip7702-inspector", () => {
  it("recognizes Uniswap Calibur and flags unknown EIP-7702 contracts as CRITICAL", () => {
    const clean = parseEip7702Code("0x");
    expect(clean.isDelegated).toBe(false);
    expect(clean.riskLevel).toBe("NONE");

    const calibur = parseEip7702Code(
      "0xef0100000000009b1d0af20d8c6d0a44e162d11f9b8f00"
    );
    expect(calibur.isDelegated).toBe(true);
    expect(calibur.knownDelegate?.name).toContain("Uniswap Calibur");
    expect(calibur.riskLevel).toBe("INFO");

    const fomo = parseEip7702Code(
      "0xef0100e6cae83bde06e4c305530e199d7217f42808555b"
    );
    expect(fomo.isDelegated).toBe(true);
    expect(fomo.knownDelegate?.name).toContain("Simple7702Account");

    const rogue = parseEip7702Code(
      "0xef0100deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
    );
    expect(rogue.isDelegated).toBe(true);
    expect(rogue.knownDelegate).toBeNull();
    expect(rogue.riskLevel).toBe("CRITICAL");
    expect(rogue.summary).toContain("CRITICAL");
  });

  it("decodes Calibur SignedBatchedCall root-key vs session-key executions", () => {
    const pad = (hex: string) => hex.replace(/^0x/, "").padStart(64, "0");
    // word[0]=0x40 (start at word 2), word[1]=0x140 (sig offset)
    // SignedBatchedCall at word 2: [0]=0xa0 (bc offset), [1]=nonce, [2]=keyHash, [3]=executor, [4]=deadline
    // BatchedCall at word 7: [0]=0x40 (calls offset), [1]=1 (revert), [2]=4 (calls.length)
    const rootInput =
      CALIBUR_EXECUTE_SELECTOR +
      pad("40") +
      pad("180") +
      pad("a0") +
      pad("1e3dbb0000000000000000") +
      pad("0") +
      pad("0") +
      pad("0") +
      pad("40") +
      pad("1") +
      pad("4");

    const parsed = parseCaliburExecuteInput(rootInput);
    expect(parsed?.isCaliburExecute).toBe(true);
    expect(parsed?.isRootKey).toBe(true);
    expect(parsed?.callCount).toBe(4);

    const txReport = parseEip7702Transaction({
      type: "0x4",
      input: rootInput,
      authorizationList: [
        {
          chainId: "0x38",
          address: "0x000000009b1d0af20d8c6d0a44e162d11f9b8f00",
          nonce: "0x18",
        },
      ],
    });
    expect(txReport.isType4).toBe(true);
    expect(txReport.rootCauseCode).toBe("EIP7702_ROOT_KEY_EXECUTION");
    expect(txReport.notOldApprovalProof).toContain("NOT an old ERC-20 dApp approval");

    const sessionInput =
      CALIBUR_EXECUTE_SELECTOR +
      pad("40") +
      pad("180") +
      pad("a0") +
      pad("1") +
      pad("abcdef1234567890") +
      pad("0") +
      pad("0") +
      pad("40") +
      pad("1") +
      pad("2");
    const sessionTx = parseEip7702Transaction({
      type: "0x4",
      input: sessionInput,
      authorizationList: [
        {
          chainId: "0x38",
          address: "0x000000009b1d0af20d8c6d0a44e162d11f9b8f00",
          nonce: "0x19",
        },
      ],
    });
    expect(sessionTx.rootCauseCode).toBe("EIP7702_SESSION_KEY_EXECUTION");
  });
});

describe("incident-relay-trace", () => {
  it("extracts Relay Depository deposits and checks live untouched Solana recipient balance", async () => {
    const padAddr = (a: string) => a.replace(/^0x/, "").toLowerCase().padStart(64, "0");
    const padNum = (n: bigint) => n.toString(16).padStart(64, "0");
    const depositId =
      "0x3b3a587122b4627b72dfb1cb4ac37296e40b32ff4ea9f92b86441550b9b47311";
    const data =
      "0x" +
      padAddr("0xd1a8b5b354efa117b55b26e9682988009e948128") +
      padAddr("0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d") +
      padNum(119676741000000000000n) +
      depositId.slice(2);

    const logs = [
      {
        address: RELAY_DEPOSITORY_ADDRESS,
        topics: [RELAY_ERC20_DEPOSIT_TOPIC],
        data,
        instruction: "log 7",
      },
    ];
    const detected = detectRelayDepositsFromLogs(logs);
    expect(detected).toHaveLength(1);
    expect(detected[0].depositor).toBe("0xd1a8b5b354efa117b55b26e9682988009e948128");
    expect(detected[0].depositId).toBe(depositId);

    const mockFetch: typeof fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.relay.link/intents/status/v3")) {
        return new Response(
          JSON.stringify({
            status: "success",
            originChainId: 56,
            destinationChainId: RELAY_SOLANA_CHAIN_ID,
            txHashes: [
              "2WATrkLfj4KZxK6cLtDHFWJP4E5ybc3L4kCQihXEnRCAbKhXVsKe35pN7Ry3tSxM7T9ew5hDPYRu8VaGeZDAEB18",
            ],
          }),
          { status: 200 }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.method === "getTransaction") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              meta: {
                err: null,
                preTokenBalances: [
                  {
                    accountIndex: 2,
                    owner: "CR46NCpeUabJvTvHPV9nrFDhbymbnzUih4aVL2Db6uTv",
                    mint: SOLANA_USDC_MINT,
                    uiTokenAmount: { uiAmountString: "0.010816" },
                  },
                ],
                postTokenBalances: [
                  {
                    accountIndex: 2,
                    owner: "CR46NCpeUabJvTvHPV9nrFDhbymbnzUih4aVL2Db6uTv",
                    mint: SOLANA_USDC_MINT,
                    uiTokenAmount: { uiAmountString: "119.525241" },
                  },
                ],
              },
            },
          }),
          { status: 200 }
        );
      }
      if (body.method === "getBalance") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: 0 } }),
          { status: 200 }
        );
      }
      if (body.method === "getTokenAccountsByOwner") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              value: [
                {
                  account: {
                    data: {
                      parsed: {
                        info: { tokenAmount: { uiAmountString: "119.525241" } },
                      },
                    },
                  },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const trace = await traceRelayCrossChainDeposit({
      originTxHash:
        "0x2f00876eea809b2468da3cc3980f22a205d46bfbc234e65f2ddb961a2a3823fa",
      logs,
      requestIdHint:
        "0x1796086119c9729b70bc504ccda577e823734870cafe970a493fd507da245a31",
      fetchImpl: mockFetch,
    });

    expect(trace.detected).toBe(true);
    expect(trace.status).toBe("success");
    expect(trace.destinationChainName).toBe("Solana");
    expect(trace.destinationLive?.recipient).toBe(
      "CR46NCpeUabJvTvHPV9nrFDhbymbnzUih4aVL2Db6uTv"
    );
    expect(trace.destinationLive?.fundsStillUntouched).toBe(true);
    expect(trace.destinationLive?.looksLikeGaslessUnifiedWallet).toBe(true);
    expect(trace.summary).toContain("STILL sitting untouched");
    // Ensure entire RelayCrossChainTrace payload is strictly JSON-serializable (no BigInt leaks)
    expect(() => JSON.stringify(trace)).not.toThrow();
  });
});
