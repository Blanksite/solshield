import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import {
  buildSafeTokenBurnTransaction,
  deriveBurnTokenAccount,
  formatTokenRawToUi,
  inspectMintAndOwnerBurnBalance,
  parseTokenUiAmountToRaw,
  prepareSafeShieldBurnTransaction,
} from "../src/lib/shield-burn";
import { SHIELD_LAUNCH_MINT } from "../src/lib/token-config";

const sampleBlockhash = Keypair.generate().publicKey.toBase58();
const sampleOwner = Keypair.generate().publicKey.toBase58();

describe("Token-2022 Safe $SHIELD Burn builder", () => {
  it("parses and formats decimal token amounts exactly in BigInt base units", () => {
    expect(parseTokenUiAmountToRaw("1000")).toBe(1_000_000_000n);
    expect(parseTokenUiAmountToRaw("0.000001")).toBe(1n);
    expect(parseTokenUiAmountToRaw("3,130,000.25")).toBe(3_130_000_250_000n);
    expect(formatTokenRawToUi(3_130_000_250_000n)).toBe("3130000.25");
    expect(formatTokenRawToUi(1_000_000_000n)).toBe("1000");

    for (const bad of ["0", "0.000000", "-1", "1e6", "1.1234567", "abc", ""]) {
      expect(() => parseTokenUiAmountToRaw(bad)).toThrow();
    }
  });

  it("derives the canonical Token-2022 ATA for SHIELD_LAUNCH_MINT", () => {
    const t22Ata = deriveBurnTokenAccount(sampleOwner, SHIELD_LAUNCH_MINT, "token-2022");
    const splAta = deriveBurnTokenAccount(sampleOwner, SHIELD_LAUNCH_MINT, "spl-token");
    expect(new PublicKey(t22Ata).toBase58()).toBe(t22Ata);
    expect(t22Ata).not.toBe(splAta);
  });

  it("constructs a single-instruction Token2022::BurnChecked tx that passes SolShield pre-flight SAFE", () => {
    const artifact = buildSafeTokenBurnTransaction({
      owner: sampleOwner,
      mint: SHIELD_LAUNCH_MINT,
      decimals: 6,
      tokenProgram: "token-2022",
      amountRaw: 500_000_000n, // 500 $SHIELD
      recentBlockhash: sampleBlockhash,
    });

    expect(artifact.tokenProgramId).toBe(TOKEN_2022_PROGRAM_ID.toBase58());
    expect(artifact.amountUi).toBe("500");
    expect(artifact.preflight.deterministicClassification).toBe("SAFE");
    expect(artifact.preflight.deterministicRiskScore).toBe(8);
    expect(artifact.preflight.threatFlags).toHaveLength(0);
    expect(artifact.preflight.instructions).toHaveLength(1);
    expect(artifact.preflight.instructions[0]).toMatchObject({
      programId: TOKEN_2022_PROGRAM_ID.toBase58(),
      instructionName: "Token2022::BurnChecked",
    });
    expect(artifact.preflight.instructions[0].accounts[0].pubkey).toBe(artifact.tokenAccount);
    expect(artifact.preflight.instructions[0].accounts[1].pubkey).toBe(SHIELD_LAUNCH_MINT);
    expect(artifact.preflight.instructions[0].accounts[2]).toMatchObject({
      pubkey: sampleOwner,
      isSigner: true,
    });
  });

  it("inspects Token-2022 mint metadata and wallet balance in one getMultipleAccounts RPC call", async () => {
    const t22Ata = deriveBurnTokenAccount(sampleOwner, SHIELD_LAUNCH_MINT, "token-2022");
    const rpcFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              {
                owner: TOKEN_2022_PROGRAM_ID.toBase58(),
                data: { parsed: { info: { decimals: 6 } } },
              },
              {
                owner: TOKEN_2022_PROGRAM_ID.toBase58(),
                data: {
                  parsed: {
                    info: {
                      mint: SHIELD_LAUNCH_MINT,
                      owner: sampleOwner,
                      tokenAmount: { amount: "3130000000000" },
                    },
                  },
                },
              },
              null,
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    ) as unknown as typeof fetch;

    const snapshot = await inspectMintAndOwnerBurnBalance({
      owner: sampleOwner,
      fetchImpl: rpcFetch,
      rpcUrl: "https://rpc.example",
    });

    expect(snapshot.rpcOk).toBe(true);
    expect(snapshot.tokenProgram).toBe("token-2022");
    expect(snapshot.tokenAccount).toBe(t22Ata);
    expect(snapshot.balanceRaw).toBe("3130000000000");
    expect(snapshot.balanceUi).toBe("3130000");
    expect(rpcFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects burn amounts that exceed live Token-2022 balance", async () => {
    const rpcFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              {
                owner: TOKEN_2022_PROGRAM_ID.toBase58(),
                data: { parsed: { info: { decimals: 6 } } },
              },
              {
                owner: TOKEN_2022_PROGRAM_ID.toBase58(),
                data: {
                  parsed: {
                    info: {
                      mint: SHIELD_LAUNCH_MINT,
                      owner: sampleOwner,
                      tokenAmount: { amount: "100000000" }, // 100 SHIELD
                    },
                  },
                },
              },
              null,
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    ) as unknown as typeof fetch;

    await expect(
      prepareSafeShieldBurnTransaction({
        owner: sampleOwner,
        amountUi: "250",
        rpcUrl: "https://rpc.example",
        fetchImpl: rpcFetch,
        blockhashOverride: sampleBlockhash,
      })
    ).rejects.toThrow(/exceeds wallet balance/i);

    const prepared = await prepareSafeShieldBurnTransaction({
      owner: sampleOwner,
      amountUi: "100",
      rpcUrl: "https://rpc.example",
      fetchImpl: rpcFetch,
      blockhashOverride: sampleBlockhash,
    });
    expect(prepared.amountRaw).toBe("100000000");
    expect(prepared.balanceUi).toBe("100");
    expect(prepared.preflight.deterministicClassification).toBe("SAFE");
    expect(TOKEN_PROGRAM_ID.toBase58()).not.toBe(prepared.tokenProgramId);
  });

  it("constructs and inspects an SPL Token BurnChecked tx for the Bond $SHIELD mint", async () => {
    const splAta = deriveBurnTokenAccount(sampleOwner, SHIELD_LAUNCH_MINT, "spl-token");
    const rpcFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              {
                owner: TOKEN_PROGRAM_ID.toBase58(),
                data: { parsed: { info: { decimals: 6 } } },
              },
              null,
              {
                owner: TOKEN_PROGRAM_ID.toBase58(),
                data: {
                  parsed: {
                    info: {
                      mint: SHIELD_LAUNCH_MINT,
                      owner: sampleOwner,
                      tokenAmount: { amount: "250000000" },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    ) as unknown as typeof fetch;

    const prepared = await prepareSafeShieldBurnTransaction({
      owner: sampleOwner,
      amountUi: "250",
      rpcUrl: "https://rpc.example",
      fetchImpl: rpcFetch,
      blockhashOverride: sampleBlockhash,
    });
    expect(prepared.tokenProgram).toBe("spl-token");
    expect(prepared.tokenProgramId).toBe(TOKEN_PROGRAM_ID.toBase58());
    expect(prepared.tokenAccount).toBe(splAta);
    expect(prepared.preflight.deterministicClassification).toBe("SAFE");
  });
});
