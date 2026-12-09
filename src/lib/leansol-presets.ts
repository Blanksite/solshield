/**
 * Deterministic Solana legacy wire transaction presets for the SolShield
 * Lean 4 Shadow Simulator (`MidTermDev/lean-Solana-client` `leansol tx v0.19.0`)
 * AND the Live 5,000-byte Certified Lean 4 sBPF Policy Guard (`solshield_policy.so`).
 *
 * Every preset produces a real, valid Solana wire transaction + bounded sandbox
 * pre-state accounts so users can test live `leansol tx` execution with zero
 * wallet connection and zero mainnet funds.
 */

import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

export interface LeansolSandboxAccount {
  address: string;
  owner: string;
  lamports: number;
  dataHex?: string;
}

export type LeansolPresetId =
  | "clean-transfer"
  | "drain-close"
  | "owner-hijack"
  | "policy-allow-2sol"
  | "policy-block-risk"
  | "policy-block-cap"
  | "policy-block-lock";

export interface LeansolDemoPreset {
  id: LeansolPresetId;
  category: "wallet-tx" | "policy-guard";
  label: string;
  shortLabel: string;
  badge: "SAFE" | "WARNING" | "CRITICAL" | "ENFORCED";
  expectedTheorem?: string;
  description: string;
  txBase64: string;
  usePolicyGuardProgram?: boolean;
  sandboxAccounts: LeansolSandboxAccount[];
}

export const SOLSHIELD_POLICY_SBPF_SHA256 =
  "9a0aad59880a17ccce11cf04b577383df4a8c079bf04790a7a4a69821a5f228c";
export const SOLSHIELD_POLICY_SBPF_BYTES = 5000;

const DETERMINISTIC_BLOCKHASH = "11111111111111111111111111111111";

function deterministicPubkey(fillByte: number): PublicKey {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = (fillByte + i * 7) & 0xff;
  }
  return new PublicKey(bytes);
}

export const SOLSHIELD_POLICY_SBPF_PROGRAM_KEY = deterministicPubkey(0x99);
export const SOLSHIELD_POLICY_SBPF_PROGRAM_ID =
  SOLSHIELD_POLICY_SBPF_PROGRAM_KEY.toBase58();

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function writeU64Le(target: Uint8Array, offset: number, val: bigint): void {
  let n = val;
  for (let i = 0; i < 8; i++) {
    target[offset + i] = Number(n & 0xffn);
    n >>= 8n;
  }
}

/**
 * Encodes the exact 64-byte SolShield PolicyGuard PDA state layout verified in
 * `formal-svm/SolShieldSVM/PolicyGuard.lean` and `formal-svm/leansol-diff.mjs`.
 */
function encodePolicyStateHex(params: {
  owner: PublicKey;
  maxDailyLamports: bigint;
  spentTodayLamports: bigint;
  auditedTxCount: bigint;
  maxRiskScore: number;
  blockUnknownHooks: boolean;
  emergencyLocked: boolean;
  initialized: boolean;
}): string {
  const buf = new Uint8Array(64);
  buf.set(params.owner.toBytes(), 0);
  writeU64Le(buf, 32, params.maxDailyLamports);
  writeU64Le(buf, 40, params.spentTodayLamports);
  writeU64Le(buf, 48, params.auditedTxCount);
  buf[56] = params.maxRiskScore & 0xff;
  buf[57] = params.blockUnknownHooks ? 1 : 0;
  buf[58] = params.emergencyLocked ? 1 : 0;
  buf[59] = params.initialized ? 1 : 0;
  return bytesToHex(buf);
}

/**
 * Encodes VerifyAndRecordExec (op=2): [2, spendLamports(u64 LE), risk(u8), hasHook(u8)]
 */
function encodeVerifyExecData(
  spendLamports: bigint,
  veniceRisk: number,
  hasHook: boolean
): Uint8Array {
  const buf = new Uint8Array(11);
  buf[0] = 2;
  writeU64Le(buf, 1, spendLamports);
  buf[9] = veniceRisk & 0xff;
  buf[10] = hasHook ? 1 : 0;
  return buf;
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

function buildPolicyExecTxBase64(
  owner: PublicKey,
  policyAccount: PublicKey,
  spendLamports: bigint,
  veniceRisk: number,
  hasHook: boolean
): string {
  const data = encodeVerifyExecData(spendLamports, veniceRisk, hasHook);
  const ix = new TransactionInstruction({
    programId: SOLSHIELD_POLICY_SBPF_PROGRAM_KEY,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: policyAccount, isSigner: false, isWritable: true },
    ],
    data: Buffer.from(data),
  });
  const tx = new Transaction({
    recentBlockhash: DETERMINISTIC_BLOCKHASH,
    feePayer: owner,
  }).add(ix);
  return serializeUnsignedLegacyBase64(tx);
}

let cachedWalletPresets: LeansolDemoPreset[] | null = null;
let cachedPolicyPresets: LeansolDemoPreset[] | null = null;

export function getLeansolDemoPresets(): LeansolDemoPreset[] {
  if (cachedWalletPresets) return cachedWalletPresets;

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

  cachedWalletPresets = [
    {
      id: "clean-transfer",
      category: "wallet-tx",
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
      category: "wallet-tx",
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
      category: "wallet-tx",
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

  return cachedWalletPresets;
}

export function getPolicyGuardDemoPresets(): LeansolDemoPreset[] {
  if (cachedPolicyPresets) return cachedPolicyPresets;

  const ONE_SOL = 1_000_000_000n;
  const owner = deterministicPubkey(0xa1);
  const policyAcc = deterministicPubkey(0xb2);

  const cleanPolicyHex = encodePolicyStateHex({
    owner,
    maxDailyLamports: 5n * ONE_SOL,
    spentTodayLamports: 0n,
    auditedTxCount: 0n,
    maxRiskScore: 40,
    blockUnknownHooks: true,
    emergencyLocked: false,
    initialized: true,
  });

  const cappedPolicyHex = encodePolicyStateHex({
    owner,
    maxDailyLamports: 5n * ONE_SOL,
    spentTodayLamports: 5n * ONE_SOL,
    auditedTxCount: 2n,
    maxRiskScore: 40,
    blockUnknownHooks: true,
    emergencyLocked: false,
    initialized: true,
  });

  const lockedPolicyHex = encodePolicyStateHex({
    owner,
    maxDailyLamports: 5n * ONE_SOL,
    spentTodayLamports: 0n,
    auditedTxCount: 0n,
    maxRiskScore: 40,
    blockUnknownHooks: true,
    emergencyLocked: true,
    initialized: true,
  });

  cachedPolicyPresets = [
    {
      id: "policy-allow-2sol",
      category: "policy-guard",
      label: "Allow 2 SOL Spend (risk=25 ≤ 40)",
      shortLabel: "Allow 2 SOL",
      badge: "SAFE",
      expectedTheorem: "policy_svm_verify_exec_spec",
      description:
        "Invokes the live 5,000 B certified Lean 4 sBPF Policy Guard (op=2) within the 5 SOL daily cap and 40 risk ceiling, updating the 64B state account.",
      txBase64: buildPolicyExecTxBase64(owner, policyAcc, 2n * ONE_SOL, 25, false),
      usePolicyGuardProgram: true,
      sandboxAccounts: [
        { address: owner.toBase58(), owner: "system", lamports: 10_000_000_000, dataHex: "" },
        {
          address: policyAcc.toBase58(),
          owner: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
          lamports: 10_000_000,
          dataHex: cleanPolicyHex,
        },
      ],
    },
    {
      id: "policy-block-risk",
      category: "policy-guard",
      label: "Block High Risk (risk=41 > max 40)",
      shortLabel: "Block Risk=41",
      badge: "ENFORCED",
      expectedTheorem: "policy_svm_risk_exceeds_policy_rejected",
      description:
        "Submits a transaction with Venice AI risk score 41 against a 40 ceiling. The 5,000 B certified sBPF binary rejects it with Custom(5) and zero memory mutation.",
      txBase64: buildPolicyExecTxBase64(owner, policyAcc, 1n, 41, false),
      usePolicyGuardProgram: true,
      sandboxAccounts: [
        { address: owner.toBase58(), owner: "system", lamports: 10_000_000_000, dataHex: "" },
        {
          address: policyAcc.toBase58(),
          owner: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
          lamports: 10_000_000,
          dataHex: cleanPolicyHex,
        },
      ],
    },
    {
      id: "policy-block-cap",
      category: "policy-guard",
      label: "Block Daily Cap Overflow (5 SOL + 1L)",
      shortLabel: "Block Cap +1L",
      badge: "ENFORCED",
      expectedTheorem: "policy_svm_daily_cap_exceeded_rejected",
      description:
        "Attempts to spend 1 extra lamport when 5.0 / 5.0 SOL daily cap is already exhausted. Rejected deterministically with Custom(6).",
      txBase64: buildPolicyExecTxBase64(owner, policyAcc, 1n, 10, false),
      usePolicyGuardProgram: true,
      sandboxAccounts: [
        { address: owner.toBase58(), owner: "system", lamports: 10_000_000_000, dataHex: "" },
        {
          address: policyAcc.toBase58(),
          owner: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
          lamports: 10_000_000,
          dataHex: cappedPolicyHex,
        },
      ],
    },
    {
      id: "policy-block-lock",
      category: "policy-guard",
      label: "Block Under Emergency Kill-Switch",
      shortLabel: "Kill-Switch",
      badge: "ENFORCED",
      expectedTheorem: "policy_svm_emergency_lock_blocks_execution",
      description:
        "Attempts a 0-lamport, 0-risk execution while emergency_locked = 1. Halted unconditionally with Custom(3).",
      txBase64: buildPolicyExecTxBase64(owner, policyAcc, 0n, 0, false),
      usePolicyGuardProgram: true,
      sandboxAccounts: [
        { address: owner.toBase58(), owner: "system", lamports: 10_000_000_000, dataHex: "" },
        {
          address: policyAcc.toBase58(),
          owner: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
          lamports: 10_000_000,
          dataHex: lockedPolicyHex,
        },
      ],
    },
  ];

  return cachedPolicyPresets;
}

export function findLeansolPresetById(id: string): LeansolDemoPreset | null {
  const all = [...getLeansolDemoPresets(), ...getPolicyGuardDemoPresets()];
  return all.find((p) => p.id === id.trim()) ?? null;
}
