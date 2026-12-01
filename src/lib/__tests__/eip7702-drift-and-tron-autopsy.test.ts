import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetApiGuardState } from "../api-guard";
import {
  cacheShieldHolderBalance,
  HOLDER_WALLET_HEADER,
  resetShieldTierCacheForTests,
} from "../shield-tier";
import {
  analyzeTronAccountPermissions,
  analyzeTronTransaction,
  isTronTxHash,
  isValidTronAddress,
  tronHexToBase58,
  type TronRawTransaction,
  type TronTransactionInfo,
} from "../tron-incident";
import {
  formatTxAutopsyTelegramHtml,
  runUniversalTxAutopsy,
} from "../tx-autopsy";
import * as walletWatchTracker from "../wallet-watch-tracker";
import { GET as mcpGet } from "../../app/api/mcp/route";
import { POST as walletTrackerPost } from "../../app/api/wallet-tracker/route";
import { resolveTelegramMessageAction, type TgMessage } from "../../../worker/tg-client";
import { extractTxTargetFromStrings } from "../../../worker/tx-autopsy-parser";

vi.mock("../upstash-rest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../upstash-rest")>()),
  getUpstashConfig: () => null,
  runUpstashCommand: vi.fn(async () => "OK"),
  runUpstashPipeline: vi.fn(async () => null),
}));

const SCOUT_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const EVM_WALLET = "0x1111111111111111111111111111111111111111";
const UNKNOWN_SWEEPER = "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef";

const TRON_USDT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRON_USDT_HEX20 = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const TRON_VICTIM_HEX20 = "1111111111111111111111111111111111111111";
const TRON_ATTACKER_HEX20 = "2222222222222222222222222222222222222222";
const TRON_TX_HASH =
  "3374d1d7641c3235bde69b5680c3ee036738ece58b7fd63dbebba06352aed61d";

describe("EIP-7702 Delegation Drift Alerts, MCP v1.2.0 & Native TRON Autopsy", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.VERCEL = "1";
    process.env.SOLSHIELD_REQUIRE_API_KEY = "false";
    resetApiGuardState();
    resetShieldTierCacheForTests();
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.restoreAllMocks();
    resetApiGuardState();
    resetShieldTierCacheForTests();
  });

  it("checks eth_getCode for EIP-7702 delegation drift when enabled and skips when disabled", async () => {
    const methodsCalled: string[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      methodsCalled.push(body.method);
      if (body.method === "eth_getBalance") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xde0b6b3a7640000" }), { status: 200 });
      }
      if (body.method === "eth_getTransactionCount") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x5" }), { status: 200 });
      }
      if (body.method === "eth_blockNumber") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x100" }), { status: 200 });
      }
      if (body.method === "eth_getCode") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: `0xef0100${UNKNOWN_SWEEPER.slice(2)}`,
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const freeSnap = await walletWatchTracker.fetchWatchedWalletActivity({
      address: EVM_WALLET,
      chain: "base",
      checkEip7702: false,
      fetchImpl: mockFetch,
    });
    expect(freeSnap.eip7702).toBeNull();
    expect(methodsCalled).not.toContain("eth_getCode");

    const scoutSnap = await walletWatchTracker.fetchWatchedWalletActivity({
      address: EVM_WALLET,
      chain: "base",
      checkEip7702: true,
      fetchImpl: mockFetch,
    });
    expect(methodsCalled).toContain("eth_getCode");
    expect(scoutSnap.eip7702?.checked).toBe(true);
    expect(scoutSnap.eip7702?.isDelegated).toBe(true);
    expect(scoutSnap.eip7702?.delegateAddress).toBe(UNKNOWN_SWEEPER);
    expect(scoutSnap.eip7702?.knownDelegateName).toBeNull();
    expect(scoutSnap.eip7702?.riskLevel).toBe("CRITICAL");
  });

  it("wires checkEip7702=true on /api/wallet-tracker for SCOUT+ and false for FREE", async () => {
    cacheShieldHolderBalance(SCOUT_WALLET, 120_000);
    const spy = vi
      .spyOn(walletWatchTracker, "fetchWatchedWalletActivity")
      .mockResolvedValue({
        address: EVM_WALLET,
        chain: "base",
        networkName: "Base",
        nativeBalance: "1.0000 ETH",
        nonce: 5,
        tokenBalancePct: null,
        latestTxHash: "nonce:5",
        latestSummary: "Nonce #5",
        latestTimestamp: null,
        explorerUrl: `https://basescan.org/address/${EVM_WALLET}`,
        events: [],
        eip7702: null,
        checkedAt: new Date().toISOString(),
      });

    const freeRes = await walletTrackerPost(
      new NextRequest("https://sol-shield.xyz/api/wallet-tracker", {
        method: "POST",
        headers: {
          origin: "https://sol-shield.xyz",
          "content-type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.70",
        },
        body: JSON.stringify({
          action: "activity",
          wallets: [{ address: EVM_WALLET, chain: "base" }],
        }),
      })
    );
    expect(freeRes.status).toBe(200);
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ checkEip7702: false })
    );

    const scoutRes = await walletTrackerPost(
      new NextRequest("https://sol-shield.xyz/api/wallet-tracker", {
        method: "POST",
        headers: {
          origin: "https://sol-shield.xyz",
          "content-type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.71",
          [HOLDER_WALLET_HEADER]: SCOUT_WALLET,
        },
        body: JSON.stringify({
          action: "activity",
          wallets: [{ address: EVM_WALLET, chain: "base" }],
        }),
      })
    );
    expect(scoutRes.status).toBe(200);
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ checkEip7702: true })
    );
  });

  it("exposes all 11 tools including solshield_simulate_lean and TRON autopsy via GET /api/mcp", async () => {
    const res = await mcpGet(
      new NextRequest("https://sol-shield.xyz/api/mcp", {
        headers: { "x-vercel-forwarded-for": "198.51.100.72" },
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.tools).toHaveLength(11);
    const names = json.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("solshield_simulate_lean");
    const traceTool = json.tools.find(
      (t: { name: string }) => t.name === "solshield_trace_tx"
    );
    expect(traceTool.description).toMatch(/TRON/i);
  });

  it("validates TRON Base58Check addresses and converts canonical TRC-20 USDT hex cleanly", () => {
    expect(isValidTronAddress(TRON_USDT)).toBe(true);
    expect(isValidTronAddress("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6X")).toBe(false);
    expect(isTronTxHash(TRON_TX_HASH)).toBe(true);
    expect(isTronTxHash(`0x${TRON_TX_HASH}`)).toBe(false);

    expect(tronHexToBase58(`41${TRON_USDT_HEX20}`)).toBe(TRON_USDT);
    expect(tronHexToBase58(TRON_USDT_HEX20)).toBe(TRON_USDT);
    expect(tronHexToBase58(`000000000000000000000000${TRON_USDT_HEX20}`)).toBe(
      TRON_USDT
    );
  });

  it("detects TRON AccountPermissionUpdate multisig hijack and TRC-20 transferFrom approval drain", () => {
    const victim = tronHexToBase58(TRON_VICTIM_HEX20)!;
    const attacker = tronHexToBase58(TRON_ATTACKER_HEX20)!;

    // 1. AccountPermissionUpdateContract hijack
    const hijackTx: TronRawTransaction = {
      txID: TRON_TX_HASH,
      ret: [{ contractRet: "SUCCESS" }],
      raw_data: {
        timestamp: 1_760_000_000_000,
        contract: [
          {
            type: "AccountPermissionUpdateContract",
            parameter: {
              value: {
                owner_address: victim,
                owner: {
                  threshold: 1,
                  keys: [{ address: attacker, weight: 1 }],
                },
              },
            },
          },
        ],
      },
    };
    const hijackRes = analyzeTronTransaction({
      txHash: TRON_TX_HASH,
      tx: hijackTx,
      info: { id: TRON_TX_HASH, blockNumber: 88_488_000, fee: 100_000_000 },
    });
    expect(hijackRes.rootCause).toBe("TRON_MULTISIG_PERMISSION_HIJACK");
    expect(hijackRes.isOldApproval).toBe(false);
    expect(hijackRes.explanation).toContain(attacker);
    expect(hijackRes.incident.approvals[0]?.action).toBe("change-owner");

    // 2. TRC-20 transferFrom approval drain (1,500 USDT)
    const amountHex = (1_500n * 1_000_000n).toString(16).padStart(64, "0");
    const transferFromTx: TronRawTransaction = {
      txID: TRON_TX_HASH,
      ret: [{ contractRet: "SUCCESS" }],
      raw_data: {
        timestamp: 1_760_000_000_000,
        contract: [
          {
            type: "TriggerSmartContract",
            parameter: {
              value: {
                owner_address: attacker,
                contract_address: TRON_USDT,
                data: `23b872dd${TRON_VICTIM_HEX20.padStart(64, "0")}${TRON_ATTACKER_HEX20.padStart(64, "0")}${amountHex}`,
              },
            },
          },
        ],
      },
    };
    const drainRes = analyzeTronTransaction({
      txHash: TRON_TX_HASH,
      tx: transferFromTx,
      info: { id: TRON_TX_HASH, blockNumber: 88_488_100, fee: 14_000_000 },
    });
    expect(drainRes.rootCause).toBe("TRON_TRC20_APPROVAL_DRAIN");
    expect(drainRes.isOldApproval).toBe(true);
    expect(drainRes.affectedWallet).toBe(victim);
    expect(drainRes.incident.transfers[0]?.unit).toBe("USDT");
    expect(drainRes.incident.transfers[0]?.amount).toBe("1500");

    // 3. Live permission audit catches hijacked owner_permission
    const permAudit = analyzeTronAccountPermissions(
      {
        address: victim,
        owner_permission: {
          threshold: 2,
          keys: [
            { address: victim, weight: 1 },
            { address: attacker, weight: 2 },
          ],
        },
      },
      victim
    );
    expect(permAudit.isHijacked).toBe(true);
    expect(permAudit.victimHasSoloOwnerControl).toBe(false);
    expect(permAudit.foreignSigners).toEqual([attacker]);
  });

  it("runs full universal TRON autopsy end-to-end and parses Tronscan links & bare TRON tx hashes in bots", async () => {
    const victim = tronHexToBase58(TRON_VICTIM_HEX20)!;
    const attacker = tronHexToBase58(TRON_ATTACKER_HEX20)!;
    const amountHex = (250n * 1_000_000n).toString(16).padStart(64, "0");

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/wallet/gettransactionbyid")) {
        const tx: TronRawTransaction = {
          txID: TRON_TX_HASH,
          ret: [{ contractRet: "SUCCESS" }],
          raw_data: {
            timestamp: 1_760_000_000_000,
            contract: [
              {
                type: "TriggerSmartContract",
                parameter: {
                  value: {
                    owner_address: victim,
                    contract_address: TRON_USDT,
                    data: `a9059cbb${TRON_ATTACKER_HEX20.padStart(64, "0")}${amountHex}`,
                  },
                },
              },
            ],
          },
        };
        return new Response(JSON.stringify(tx), { status: 200 });
      }
      if (url.endsWith("/wallet/gettransactioninfobyid")) {
        const info: TronTransactionInfo = {
          id: TRON_TX_HASH,
          blockNumber: 88_488_436,
          blockTimeStamp: 1_760_000_000_000,
          fee: 13_500_000,
          log: [
            {
              address: TRON_USDT_HEX20,
              topics: [
                "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
                TRON_VICTIM_HEX20.padStart(64, "0"),
                TRON_ATTACKER_HEX20.padStart(64, "0"),
              ],
              data: amountHex,
            },
          ],
        };
        return new Response(JSON.stringify(info), { status: 200 });
      }
      if (url.endsWith("/wallet/getaccount")) {
        return new Response(
          JSON.stringify({
            address: victim,
            owner_permission: {
              threshold: 1,
              keys: [{ address: attacker, weight: 1 }],
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const report = await runUniversalTxAutopsy(TRON_TX_HASH, {
      fetchImpl: mockFetch,
    });
    expect(report).not.toBeNull();
    expect(report?.chainFamily).toBe("tron");
    expect(report?.network).toBe("tron");
    expect(report?.rootCause).toBe("TRON_MULTISIG_PERMISSION_HIJACK");
    expect(report?.tronPermissionAudit?.isHijacked).toBe(true);
    expect(report?.keyTransfers[0]).toMatchObject({
      asset: "USDT",
      amount: "250 USDT",
      from: victim,
      to: attacker,
    });
    expect(report?.forensicDossierMarkdown).toContain(
      "TRON Account Permission & Multisig Audit"
    );
    const tgHtml = formatTxAutopsyTelegramHtml(report!);
    expect(tgHtml).toContain("MULTISIG HIJACKED");

    // Bot parser tests: Tronscan URL & bare 64-hex TRON tx hash
    expect(
      extractTxTargetFromStrings([
        `Check https://tronscan.org/#/transaction/${TRON_TX_HASH}`,
      ])
    ).toEqual({ txHash: TRON_TX_HASH, chain: "tron" });

    expect(extractTxTargetFromStrings([`trace ${TRON_TX_HASH}`])).toEqual({
      txHash: TRON_TX_HASH,
      chain: "tron",
    });

    const dm: Omit<TgMessage, "message_id" | "date"> = {
      chat: { id: 12345, type: "private" },
      from: { id: 77, is_bot: false },
    };
    expect(
      resolveTelegramMessageAction(
        { ...dm, message_id: 1, date: 1700000000, text: `/trace ${TRON_TX_HASH}` },
        "UseSolShieldBot"
      )
    ).toEqual({ kind: "trace_tx", txHash: TRON_TX_HASH, chain: "tron" });
  });
});
