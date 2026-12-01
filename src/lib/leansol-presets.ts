/**
 * Deterministic Solana legacy wire transaction presets for the SolShield
 * Lean 4 Shadow Simulator (`MidTermDev/lean-Solana-client` `leansol tx v0.19.0`).
 *
 * Every preset produces a real, valid Solana wire transaction + bounded sandbox
 * pre-state accounts so users can test live `leansol tx` execution with zero
 * wallet connection and zero mainnet funds.
 */

import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

export interface LeansolSandboxAccount {
  address: string;
  owner: string;
  lamports: number;
  dataHex?: string;
}

export interface LeansolDemoPreset {
  id: "clean-transfer" | "drain-close" | "owner-hijack";
  label: string;
  shortLabel: string;
  badge: "SAFE" | "WARNING" | "CRITICAL";
  description: string;
  txBase64: string;
  sandboxAccounts: LeansolSandboxAccount[];
}

const DETERMINISTIC_BLOCKHASH = "11111111111111111111111111111111";

function deterministicPubkey(fillByte: number): PublicKey {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = (fillByte + i * 7) & 0xff;
  }
  return new PublicKey(bytes);
}

function serializeUnsignedLegacyBase64(tx: Transaction): string {
  const raw = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });
  let binary = "";
  for (let i = 0; i < raw.length; i++) {
    binary += String.fromCharCode(raw[i]);
  }
  if (typeof btoa === "function") {
    return btoa(binary);
  }
  return Buffer.from(raw).toString("base64");
}

let cachedPresets: LeansolDemoPreset[] | null = null;

export function getLeansolDemoPresets(): LeansolDemoPreset[] {
  if (cachedPresets) return cachedPresets;

  const alice = deterministicPubkey(0x11);
  const bob = deterministicPubkey(0x22);
  const sponsor = deterministicPubkey(0x33);
  const drainVictim = deterministicPubkey(0x44);
  const drainer = deterministicPubkey(0x55);
  const hijackVictim = deterministicPubkey(0x66);
  const attackerProgram = deterministicPubkey(0x77);

  // 1. Clean 0.5 SOL transfer
  const txClean = new Transaction({
    recentBlockhash: DETERMINISTIC_BLOCKHASH,
    feePayer: alice,
  }).add(
    SystemProgram.transfer({
      fromPubkey: alice,
      toPubkey: bob,
      lamports: 500_000_000,
    })
  );

  // 2. Full account drain + close (1.5 SOL -> 0 lamports)
  const txDrain = new Transaction({
    recentBlockhash: DETERMINISTIC_BLOCKHASH,
    feePayer: sponsor,
  }).add(
    SystemProgram.transfer({
      fromPubkey: drainVictim,
      toPubkey: drainer,
      lamports: 1_500_000_000,
    })
  );

  // 3. Account owner hijack via SystemProgram::Assign
  const txHijack = new Transaction({
    recentBlockhash: DETERMINISTIC_BLOCKHASH,
    feePayer: hijackVictim,
  }).add(
    SystemProgram.assign({
      accountPubkey: hijackVictim,
      programId: attackerProgram,
    })
  );

  cachedPresets = [
    {
      id: "clean-transfer",
      label: "Clean 0.5 SOL Transfer",
      shortLabel: "Clean 0.5 SOL",
      badge: "SAFE",
      description:
        "Standard SystemProgram::Transfer moving 0.5 SOL between two sandbox accounts. Verifies exact fee (5,000 lamports), CUs (150), and zero unexpected owner changes.",
      txBase64: serializeUnsignedLegacyBase64(txClean),
      sandboxAccounts: [
        { address: alice.toBase58(), owner: "system", lamports: 2_000_000_000, dataHex: "" },
        { address: bob.toBase58(), owner: "system", lamports: 100_000_000, dataHex: "" },
      ],
    },
    {
      id: "drain-close",
      label: "Full Wallet Drain & Account Close",
      shortLabel: "Drain + Close",
      badge: "WARNING",
      description:
        "Empties 100% of a victim account (1.5 SOL → 0 lamports) to a fresh drainer address. Demonstrates how leansol tx flags closed accounts and exact balance sweeps.",
      txBase64: serializeUnsignedLegacyBase64(txDrain),
      sandboxAccounts: [
        { address: sponsor.toBase58(), owner: "system", lamports: 1_000_000_000, dataHex: "" },
        { address: drainVictim.toBase58(), owner: "system", lamports: 1_500_000_000, dataHex: "" },
      ],
    },
    {
      id: "owner-hijack",
      label: "CRITICAL: Owner Hijack (System::Assign)",
      shortLabel: "Owner Hijack",
      badge: "CRITICAL",
      description:
        "Reassigns account ownership from System Program to an untrusted program ID via SystemProgram::Assign. Triggers SolShield's CRITICAL owner-reassignment alert inside leansol.",
      txBase64: serializeUnsignedLegacyBase64(txHijack),
      sandboxAccounts: [
        { address: hijackVictim.toBase58(), owner: "system", lamports: 1_000_000_000, dataHex: "" },
      ],
    },
  ];

  return cachedPresets;
}
