import { describe, expect, it } from "vitest";
import { Keypair, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { AuthorityType, createApproveCheckedInstruction, createSetAuthorityInstruction } from "@solana/spl-token";
import { analyzeBase64Transaction } from "../src/lib/solana-parser";
import { getTransactionEffectPreview } from "../src/lib/tx-effect-preview";
import type { RpcTxSimulationReport } from "../src/lib/tx-simulator";

const payer = Keypair.generate().publicKey;
const recipient = Keypair.generate().publicKey;
const mint = Keypair.generate().publicKey;
const tokenAccount = Keypair.generate().publicKey;

function decode(...instructions: TransactionInstruction[]) {
  const transaction = new Transaction({
    feePayer: payer,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
  }).add(...instructions);
  return analyzeBase64Transaction(transaction.serialize({ requireAllSignatures: false }).toString("base64"));
}

const emptyRpc: RpcTxSimulationReport = {
  status: "RPC_UNAVAILABLE",
  network: "devnet",
  rpcError: "Timed out",
  unitsConsumed: null,
  balanceDiffs: [], authorityChanges: [], hiddenCpiPrograms: [],
  discoveredMints: [], tokenAudits: [], logsPreview: [],
};

describe("Tx Firewall effects preview", () => {
  it("shows the same decoded SOL request from either wallet's perspective during an RPC timeout", () => {
    const report = decode(SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 2_000_000_001 }));
    const outgoing = getTransactionEffectPreview(report, emptyRpc, "");
    expect(outgoing).toMatchObject({
      fee: null, partial: true, simulated: false,
      movements: [{ amount: "2.000000001", direction: "OUT", address: recipient.toBase58() }],
    });
    const incoming = getTransactionEffectPreview(report, emptyRpc, recipient.toBase58());
    expect(incoming.movements).toMatchObject([{ amount: "2.000000001", direction: "IN", address: payer.toBase58() }]);
  });

  it("identifies the delegate separately from the mint and decodes the precise approval limit", () => {
    const report = decode(createApproveCheckedInstruction(tokenAccount, mint, recipient, payer, 100_250_000n, 6));
    expect(getTransactionEffectPreview(report, null, "").permissions).toEqual([{
      kind: "grant", account: tokenAccount.toBase58(), target: recipient.toBase58(),
      asset: mint.toBase58(), amount: "100.25", rawUnits: false,
    }]);
    expect(report.instructions[0].warnings[0]).toContain(recipient.toBase58());
  });

  it("retains the complete new authority and distinguishes authority removal", () => {
    const report = decode(
      createSetAuthorityInstruction(tokenAccount, payer, AuthorityType.AccountOwner, recipient),
      createSetAuthorityInstruction(mint, payer, AuthorityType.MintTokens, null),
    );
    expect(getTransactionEffectPreview(report, null, "").permissions).toMatchObject([
      { kind: "authority", authority: "owner", target: recipient.toBase58(), removed: false },
      { kind: "authority", authority: "mint", removed: true },
    ]);
  });

  it("shows wallet-scoped simulated assets and fee without treating a different wallet's data as current", () => {
    const report = decode(SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 2_000_000_000 }));
    const rpc: RpcTxSimulationReport = {
      ...emptyRpc, rpcError: null, status: "SIMULATED_OK",
      claimEffects: {
        wallet: payer.toBase58(), feeLamports: 5000, feePaidByWallet: true, partial: false,
        effects: [
          { kind: "balance", account: payer.toBase58(), asset: "SOL", amount: "-2.000005" },
          { kind: "balance", account: tokenAccount.toBase58(), asset: mint.toBase58(), amount: "100.25" },
        ],
      },
    };
    expect(getTransactionEffectPreview(report, rpc, "")).toMatchObject({
      fee: "0.000005", partial: false, simulated: true,
      movements: [
        { direction: "OUT", asset: "SOL", amount: "2.000005" },
        { direction: "IN", asset: mint.toBase58(), amount: "100.25" },
      ],
    });
    expect(getTransactionEffectPreview(report, rpc, recipient.toBase58())).toMatchObject({
      fee: null, partial: true, simulated: false, movements: [{ direction: "IN", asset: "SOL", amount: "2" }],
    });
  });
});
