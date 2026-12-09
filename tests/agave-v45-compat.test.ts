import { afterEach, describe, expect, it, vi } from "vitest";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  getCompiledTransactionMessageEncoder,
} from "@solana/transaction-messages";
import { getTransactionEncoder } from "@solana/transactions";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { checkAirdrop, parseClaimInput } from "../src/lib/airdrop-check";
import { snapshotPermissions } from "../src/lib/detox-monitor/permissions";
import { inspectSerializedTransactionHeader } from "../src/lib/jupiter-blink";
import { analyzeBase64Transaction } from "../src/lib/solana-parser";
import {
  deriveSplAndToken2022Atas,
  resolveOwnerSingleMintBalance,
} from "../src/lib/solana-token-lookup";
import { createSolTransferReviewCode } from "../src/lib/solana-transfer-review";
import { decodeSolanaTransaction } from "../src/lib/solana-tx-codec";
import { verifyShieldHolderTier } from "../src/lib/shield-tier";
import {
  extractCandidateSimulationAddresses,
  normalizeSolanaRpcErrorMessage,
  simulateSolanaTransactionRpc,
} from "../src/lib/tx-simulator";

function buildTxV1Base64(params: {
  payer: string;
  staticAccounts: string[];
  numReadonlyNonSignerAccounts: number;
  instructions: Array<{
    programIndex: number;
    accountIndices: number[];
    data: Uint8Array;
  }>;
  signatureFillByte?: number;
}): { base64: string; bytes: Uint8Array } {
  const msg = {
    version: 1 as const,
    configMask: 0,
    configValues: [],
    header: {
      numSignerAccounts: 1,
      numReadonlySignerAccounts: 0,
      numReadonlyNonSignerAccounts: params.numReadonlyNonSignerAccounts,
    },
    numStaticAccounts: params.staticAccounts.length,
    numInstructions: params.instructions.length,
    staticAccounts: params.staticAccounts,
    lifetimeToken: "11111111111111111111111111111111",
    instructionHeaders: params.instructions.map((ix) => ({
      programAccountIndex: ix.programIndex,
      numInstructionAccounts: ix.accountIndices.length,
      numInstructionDataBytes: ix.data.length,
    })),
    instructionPayloads: params.instructions.map((ix) => ({
      instructionAccountIndices: ix.accountIndices,
      instructionData: ix.data,
    })),
  };

  const messageBytes = getCompiledTransactionMessageEncoder().encode(
    msg as unknown as Parameters<
      ReturnType<typeof getCompiledTransactionMessageEncoder>["encode"]
    >[0]
  );
  const sig = new Uint8Array(64).fill(params.signatureFillByte ?? 0);
  const txBytes = new Uint8Array(
    getTransactionEncoder().encode({
      messageBytes: messageBytes as unknown as Parameters<
        ReturnType<typeof getTransactionEncoder>["encode"]
      >[0]["messageBytes"],
      signatures: {
        [params.payer]: sig,
      } as Parameters<ReturnType<typeof getTransactionEncoder>["encode"]>[0]["signatures"],
    })
  );
  return {
    base64: Buffer.from(txBytes).toString("base64"),
    bytes: txBytes,
  };
}

describe("Agave v4.5.0 txv1 & RPC compatibility", () => {
  const savedDas = process.env.SOLANA_DAS_RPC_URL;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (savedDas === undefined) {
      delete process.env.SOLANA_DAS_RPC_URL;
    } else {
      process.env.SOLANA_DAS_RPC_URL = savedDas;
    }
  });

  it("decodes Agave v4.5.0 txv1 transactions uniformly across firewall, simulator, blink header, transfer review, and airdrop check", async () => {
    const payer = Keypair.generate().publicKey.toBase58();
    const recipient = Keypair.generate().publicKey.toBase58();
    const sysId = SystemProgram.programId.toBase58();

    const transferIx = SystemProgram.transfer({
      fromPubkey: new PublicKey(payer),
      toPubkey: new PublicKey(recipient),
      lamports: 250_000_000,
    });

    const { base64, bytes } = buildTxV1Base64({
      payer,
      staticAccounts: [payer, recipient, sysId],
      numReadonlyNonSignerAccounts: 1,
      signatureFillByte: 7,
      instructions: [
        {
          programIndex: 2,
          accountIndices: [0, 1],
          data: new Uint8Array(transferIx.data),
        },
      ],
    });

    const codec = decodeSolanaTransaction(bytes);
    expect(codec.version).toBe(1);
    expect(codec.feePayer).toBe(payer);
    expect(codec.isCanonicalEncoding).toBe(true);
    expect(codec.isAccountSigner(0)).toBe(true);
    expect(codec.isAccountWritable(0)).toBe(true);
    expect(codec.isAccountWritable(1)).toBe(true);
    expect(codec.isAccountWritable(2)).toBe(false);

    const parsed = analyzeBase64Transaction(base64);
    expect(parsed.feePayer).toBe(payer);
    expect(parsed.instructions).toHaveLength(1);
    expect(parsed.instructions[0].instructionName).toBe("System::Transfer");
    expect(parsed.estimatedSpendLamports).toBe(250_005_000);

    const simAddrs = extractCandidateSimulationAddresses(base64);
    expect(simAddrs.feePayer).toBe(payer);
    expect(simAddrs.addresses).toEqual([payer, recipient]);

    const blinkHeader = inspectSerializedTransactionHeader(base64);
    expect(blinkHeader.programIds).toEqual([sysId]);

    const reviewCode = createSolTransferReviewCode(base64, parsed.instructions);
    expect(reviewCode).toMatch(/^SS1\.[0-9a-f]{64}\./);

    const simulateSpy = vi.fn<typeof simulateSolanaTransactionRpc>(async (unsignedB64) => {
      const zeroedBytes = Buffer.from(unsignedB64, "base64");
      const zeroed = decodeSolanaTransaction(zeroedBytes);
      expect(zeroed.version).toBe(1);
      // txv1 puts signatures after messageBytes (messageFirst): verify decoded signature cleared & trailing 64B zeroed
      expect(zeroed.signatures).toEqual([null]);
      expect(zeroedBytes.subarray(zeroedBytes.length - 64)).toEqual(Buffer.alloc(64));
      return {
        status: "SIMULATED_OK",
        network: "mainnet",
        rpcError: null,
        unitsConsumed: 150,
        balanceDiffs: [],
        authorityChanges: [],
        hiddenCpiPrograms: [],
        discoveredMints: [],
        tokenAudits: [],
        logsPreview: [],
        claimEffects: {
          wallet: payer,
          feeLamports: 5000,
          feePaidByWallet: true,
          effects: [{ kind: "balance", account: payer, asset: "SOL", amount: "-0.250005", rawAmount: "-250005000" }],
          warnings: [],
          partial: false,
        },
      };
    });

    const airdropRes = await checkAirdrop(
      parseClaimInput({ kind: "transaction", input: base64 }),
      { claimTransaction: vi.fn(), simulate: simulateSpy }
    );
    expect(simulateSpy).toHaveBeenCalledOnce();
    expect(airdropRes.status).toBe("simulated");
  });

  it("blocks CRITICAL SystemProgram::Assign owner hijacks encoded inside txv1 messages", () => {
    const victim = Keypair.generate().publicKey.toBase58();
    const attackerProg = Keypair.generate().publicKey.toBase58();
    const sysId = SystemProgram.programId.toBase58();

    const assignIx = SystemProgram.assign({
      accountPubkey: new PublicKey(victim),
      programId: new PublicKey(attackerProg),
    });

    const { base64 } = buildTxV1Base64({
      payer: victim,
      staticAccounts: [victim, sysId],
      numReadonlyNonSignerAccounts: 1,
      instructions: [
        {
          programIndex: 1,
          accountIndices: [0],
          data: new Uint8Array(assignIx.data),
        },
      ],
    });

    const report = analyzeBase64Transaction(base64);
    expect(report.deterministicClassification).toBe("CRITICAL");
    expect(report.threatFlags.some((f) => f.code === "OWNER_AUTHORITY_HIJACK")).toBe(true);
  });

  it("resolves single-mint ATA balances via getMultipleAccounts without calling deprecated getTokenAccountsByOwner", async () => {
    const owner = Keypair.generate().publicKey.toBase58();
    const mint = Keypair.generate().publicKey.toBase58();
    const atas = deriveSplAndToken2022Atas(owner, mint);
    expect(atas).toHaveLength(2);

    const methods: string[] = [];
    const mockFetch: typeof fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      methods.push(body.method);
      if (body.method === "getAccountInfo") {
        return Response.json({
          result: {
            value: {
              data: { parsed: { info: { decimals: 6, supply: "999000000000000", mintAuthority: null, freezeAuthority: null } } },
            },
          },
        });
      }
      if (body.method === "getMultipleAccounts") {
        return Response.json({
          result: {
            value: [
              {
                owner: TOKEN_PROGRAM_ID.toBase58(),
                data: {
                  parsed: {
                    type: "account",
                    info: {
                      mint,
                      owner,
                      tokenAmount: { amount: "250000000000", uiAmountString: "250000" },
                    },
                  },
                },
              },
              null,
            ],
          },
        });
      }
      throw new Error(`Unexpected deprecated RPC method called: ${body.method}`);
    }) as typeof fetch;

    const tierRes = await verifyShieldHolderTier(owner, { fetchImpl: mockFetch, mint });
    expect(tierRes.balanceUi).toBe(250_000);
    expect(tierRes.tier.id).toBe("SCOUT");
    expect(methods).not.toContain("getTokenAccountsByOwner");
    expect(methods).toContain("getMultipleAccounts");

    // When both ATAs are absent and getTokenAccountsByOwner is disabled on Agave v4.5+, still reports rpcOk: true, 0 balance
    const scanDisabledRes = await resolveOwnerSingleMintBalance({
      owner,
      mint,
      rpcCall: async <T>(method: string): Promise<T | null> => {
        if (method === "getMultipleAccounts") {
          return { value: [null, null] } as T;
        }
        return null;
      },
    });
    expect(scanDisabledRes).toEqual({
      balanceRaw: "0",
      balanceUi: 0,
      rpcOk: true,
      source: "ata-multiple-accounts",
    });
  });

  it("falls back to DAS getTokenAccounts + getMultipleAccounts in detox-monitor when getTokenAccountsByOwner fails", async () => {
    const owner = Keypair.generate().publicKey.toBase58();
    const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const tokAcct = Keypair.generate().publicKey.toBase58();
    const delegate = Keypair.generate().publicKey.toBase58();
    process.env.SOLANA_DAS_RPC_URL = "https://das-rpc.example.test";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body.method).toBe("getTokenAccounts");
        expect(body.params.owner).toBe(owner);
        return Response.json({
          result: { token_accounts: [{ address: tokAcct, mint, owner, amount: 100 }] },
        });
      })
    );

    const permissions = await snapshotPermissions(
      { network: "solana", address: owner },
      {
        sol: async <T>(method: string) => {
          if (method === "getTokenAccountsByOwner") {
            return { error: { code: -32601, message: "Method deprecated/disabled" } } as T;
          }
          expect(method).toBe("getMultipleAccounts");
          return {
            result: {
              value: [
                {
                  owner: TOKEN_2022_PROGRAM_ID.toBase58(),
                  data: {
                    parsed: {
                      type: "account",
                      info: {
                        owner,
                        mint,
                        delegate,
                        delegatedAmount: { amount: "5000000" },
                      },
                    },
                  },
                },
              ],
            },
          } as T;
        },
        evm: async () => null,
        evmSnapshot: async () => {
          throw new Error("unexpected EVM snapshot call");
        },
      }
    );

    expect(permissions).toHaveLength(1);
    expect(permissions[0].key).toBe(
      `spl:${TOKEN_2022_PROGRAM_ID.toBase58()}:${tokAcct}:${mint}:${delegate}`
    );
  });

  it("normalizes Agave v4.5.0 simulateTransaction error messages", async () => {
    expect(normalizeSolanaRpcErrorMessage("failed to deserialize transaction")).toContain(
      "Malformed serialized transaction bytes"
    );
    expect(normalizeSolanaRpcErrorMessage("base64 encoded data too large: 1700")).toContain(
      "exceeds RPC size limit"
    );
    expect(normalizeSolanaRpcErrorMessage("invalid transaction message")).toContain(
      "Invalid or malformed Solana transaction message"
    );
    expect(normalizeSolanaRpcErrorMessage("", -32016)).toContain("-32016");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32602, message: "failed to deserialize transaction" },
        })
      )
    );

    const simRes = await simulateSolanaTransactionRpc("AQ==", {
      rpcUrl: "https://rpc.example.test",
      inspectTokens: false,
    });
    expect(simRes.status).toBe("RPC_UNAVAILABLE");
    expect(simRes.rpcError).toContain("Malformed serialized transaction bytes");
  });
});
