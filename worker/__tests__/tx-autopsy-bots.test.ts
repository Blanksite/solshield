import { describe, expect, it } from "vitest";
import { extractTxAutopsyRequestFromMention, extractTxTargetFromStrings } from "../tx-autopsy-parser";
import { resolveTelegramMessageAction, type TgMessage } from "../tg-client";
import { buildXReplyOutput, resolveXRequest } from "../x-mention-output";

const SAMPLE_BSC_TX =
  "0x2f00876eea809b2468da3cc3980f22a205d46bfbc234e65f2ddb961a2a3823fa";
const SAMPLE_SOL_TX =
  "2WATrkLfj4KZxK6cLtDHFWJP4E5ybc3L4kCQihXEnRCAbKhXVsKe35pN7Ry3tSxM7T9ew5hDPYRu8VaGeZDAEB18";

describe("X & TG tx autopsy target extraction", () => {
  it("extracts EVM tx hash and chain hint from explorer URL or text", () => {
    const bscUrl = extractTxTargetFromStrings([
      `check this https://bscscan.com/tx/${SAMPLE_BSC_TX}`,
    ]);
    expect(bscUrl).toEqual({ txHash: SAMPLE_BSC_TX, chain: "bsc" });

    const solSig = extractTxTargetFromStrings([`trace ${SAMPLE_SOL_TX}`]);
    expect(solSig).toEqual({ txHash: SAMPLE_SOL_TX, chain: "solana" });
  });

  it("extracts parent tweet tx hash when user replies @usesolshield trace", () => {
    const hit = extractTxAutopsyRequestFromMention({
      text: "@usesolshield cek bang",
      visibleReply: { text: "@usesolshield cek bang" },
      referencedTweets: [{ text: `help got drained on bnb ${SAMPLE_BSC_TX}` }],
    });
    expect(hit).toEqual({ txHash: SAMPLE_BSC_TX, chain: "bsc" });

    // Casual mention without verb or tx hash should NOT trigger
    const miss = extractTxAutopsyRequestFromMention({
      text: "@usesolshield gm bro!",
      visibleReply: { text: "@usesolshield gm bro!" },
      referencedTweets: [{ text: "nice weather" }],
    });
    expect(miss).toBeNull();
  });

  it("routes X mentions with tx hash to tx-autopsy reply output", async () => {
    const mention = {
      id: "123",
      text: `@usesolshield trace ${SAMPLE_BSC_TX}`,
      visibleReply: { text: `@usesolshield trace ${SAMPLE_BSC_TX}` },
      authorId: "u1",
      createdAt: new Date().toISOString(),
      expandedUrls: [],
      referencedTweets: [],
    };
    const cfg = {
      botHandle: "usesolshield",
      appPublicUrl: "https://sol-shield.xyz",
    };
    const req = await resolveXRequest(mention as never, cfg, "bot1");
    expect(req).toEqual({ kind: "tx-autopsy", txHash: SAMPLE_BSC_TX, chain: undefined });

    const out = await buildXReplyOutput(req!, cfg, "card-link", {
      investigate: async () => {
        throw new Error("should not call buildcheck");
      },
      readPublished: async () => null,
      renderStandard: async () => Buffer.alloc(0),
      renderBaby: async () => Buffer.alloc(0),
      traceTx: async () => ({
        txHash: SAMPLE_BSC_TX,
        chainFamily: "evm",
        network: "bsc",
        networkLabel: "BNB Chain",
        explorerTxUrl: `https://bscscan.com/tx/${SAMPLE_BSC_TX}`,
        status: "success",
        blockOrSlot: 136712935,
        timestampIso: "2026-12-01T00:48:41.000Z",
        rootCause: "EIP7702_ROOT_KEY_AUTO_SWEEP_OR_COMPROMISE",
        rootCauseHeadline: "EIP-7702 Root-Key Execution + Relay Bridge (NOT Old Approval)",
        rootCauseExplanation: "Signed by root key.",
        isOldApproval: false,
        affectedWallet: "0xd1a8b5b354efa117b55b26e9682988009e948128",
        relayerOrSender: "0xfc3f03ff95fa11061ef57e4c2161eae4425f9637",
        eip7702Tx: null,
        eip7702WalletScan: null,
        relayTrace: null,
        incident: {
          network: "bsc",
          networkLabel: "BNB Chain",
          explorerBase: "https://bscscan.com",
          nativeSymbol: "BNB",
          signature: SAMPLE_BSC_TX,
          wallet: null,
          walletObserved: false,
          status: "success",
          slot: 136712935,
          time: 1796086121,
          feePayer: null,
          fee: null,
          signers: [],
          transfers: [],
          approvals: [],
          balances: [],
          notes: [],
        },
        keyTransfers: [],
        emergencyActions: ["Verify destination wallet first."],
        forensicDossierMarkdown: "# Dossier",
        latencyMs: 12,
      }),
    });

    expect(out?.reply.longText).toContain("EIP-7702 Root-Key Execution");
    expect(out?.reply.shortText.length).toBeLessThanOrEqual(280);
  });

  it("parses Telegram /trace, /eip7702, and raw DM tx hash paste", () => {
    const baseMsg = (text: string): TgMessage => ({
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 100, type: "private" },
      from: { id: 42, is_bot: false, first_name: "Arief" },
      text,
    });

    expect(resolveTelegramMessageAction(baseMsg(`/trace ${SAMPLE_BSC_TX}`))).toEqual({
      kind: "trace_tx",
      txHash: SAMPLE_BSC_TX,
      chain: undefined,
    });

    expect(resolveTelegramMessageAction(baseMsg(SAMPLE_SOL_TX))).toEqual({
      kind: "trace_tx",
      txHash: SAMPLE_SOL_TX,
      chain: "solana",
    });

    expect(
      resolveTelegramMessageAction(
        baseMsg("/eip7702 0xd1a8b5b354efa117b55b26e9682988009e948128")
      )
    ).toEqual({
      kind: "eip7702",
      address: "0xd1a8b5b354efa117b55b26e9682988009e948128",
    });
  });
});
