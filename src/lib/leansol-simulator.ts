/**
 * Anti-RPC-Spoofing Shadow Transaction Simulator (`MidTermDev/lean-Solana-client` `leansol tx`)
 * + Live 5,000 B Certified Lean 4 sBPF Policy Guard (`solshield_policy.so`) Runner.
 *
 * Independently replays a Solana Base64 transaction (or resolved tx signature) locally
 * inside the formally bounds-checked Lean 4 Solana VM (`leansol-x86_64-linux` v0.19.0)
 * using either live RPC pre-state accounts (`getMultipleAccounts`) or bounded sandbox
 * pre-state fixtures, then cross-checks execution outcome, lamport deltas, and account
 * owner changes against standard RPC simulation.
 *
 * Security invariants:
 * - Uses `execFile` (zero shell interpolation / zero command injection).
 * - Strictly bounds transaction payload (<= 2,048 B), account count (<= 24),
 *   account data hex size (<= 65,536 B), and execution timeout (6,000 ms).
 * - Only mounts our SHA-256 verified `solshield_policy.so` when `usePolicyGuardProgram` is set
 *   (never accepts arbitrary user-supplied `.so` paths).
 * - Degrades gracefully on platforms where `leansol` is not installed (or forwards securely
 *   from Vercel to the configured Linux x86-64 worker via `SOLSHIELD_API_SECRET`).
 */

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { PublicKey } from "@solana/web3.js";
import { decodeSolanaTransaction } from "./solana-tx-codec";
import {
  SOLSHIELD_POLICY_SBPF_BYTES,
  SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
  SOLSHIELD_POLICY_SBPF_SHA256,
  type LeansolSandboxAccount,
} from "./leansol-presets";

const execFileAsync = promisify(execFile);

export const LEANSOL_PINNED_VERSION = "v0.19.0";
export const LEANSOL_PINNED_SHA256 =
  "e7555412c5e9b8c78414be79181c7f0e8fa2eae8c0ed3bab5125e8b43631d157";
export const LEANSOL_PROXY_HOP_HEADER = "x-solshield-leansol-proxy";
export function remoteLeansolLabel(origin: string) {
  return origin === "https://leansol.sol-shield.xyz"
    ? "sumopod-linux-x86_64" as const
    : "remote-linux-x86_64" as const;
}

const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,96}$/;
const MAX_TX_BYTES = 2048;
const MAX_ACCOUNTS = 24;
const MAX_SANDBOX_ACCOUNTS = 8;
const MAX_SANDBOX_DATA_HEX = 1024; // 512 bytes
const MAX_ACCOUNT_DATA_BYTES = 65_536;

export interface LeansolAccountDiff {
  address: string;
  beforeLamports: number;
  afterLamports: number;
  deltaLamports: number;
  changeKind: "created" | "closed" | "changed";
  newOwner: string | null;
  dataHex: string | null;
}

export interface ParsedLeansolTxResult {
  ok: boolean;
  result: string;
  feeLamports: number | null;
  computeUnits: number | null;
  computeUnitLimit: number | null;
  logs: string[];
  accountDiffs: LeansolAccountDiff[];
}

export interface PolicyGuardEnforcementInfo {
  programId: string;
  binarySha256: string;
  binaryBytes: number;
  outcome: "ALLOWED" | "BLOCKED_BY_PROVED_INVARIANT";
  errorCode: number | null;
  errorName: string | null;
  provedTheorem: string | null;
}

export interface RpcParityComparison {
  status:
    | "VERIFIED_PARITY"
    | "RPC_DISCREPANCY_WARNING"
    | "RPC_UNAVAILABLE"
    | "SANDBOX_VERIFIED"
    | "SANDBOX_SECURITY_ALERT"
    | "POLICY_GUARD_ALLOWED"
    | "POLICY_GUARD_BLOCKED";
  warnings: string[];
  rpcSuccess: boolean | null;
  leansolSuccess: boolean;
  rpcUnitsConsumed: number | null;
  leansolUnitsConsumed: number | null;
}

export interface LeansolShadowSimReport {
  available: boolean;
  engine: string;
  pinnedVersion: string;
  pinnedSha256: string;
  executionOrigin?: "local-linux-x86_64" | ReturnType<typeof remoteLeansolLabel> | "unavailable";
  mode: "rpc-snapshot" | "sandbox" | "policy-guard-sbpf";
  cluster: "mainnet-beta" | "devnet";
  resolvedFromSignature?: string | null;
  accountsLoaded: number;
  execution: ParsedLeansolTxResult | null;
  parity: RpcParityComparison | null;
  policyGuard?: PolicyGuardEnforcementInfo | null;
  rawOutputPreview?: string;
  reason?: string;
  latencyMs: number;
}

const POLICY_GUARD_ERRORS: Record<
  number,
  { name: string; theorem: string }
> = {
  1: {
    name: "ERR_INVALID_RISK_THRESHOLD",
    theorem: "initialize_establishes_valid_and_cap_safe",
  },
  2: {
    name: "ERR_INVALID_DAILY_CAP",
    theorem: "initialize_establishes_valid_and_cap_safe",
  },
  3: {
    name: "ERR_EMERGENCY_LOCKED",
    theorem: "policy_svm_emergency_lock_blocks_execution",
  },
  4: {
    name: "ERR_UNVERIFIED_HOOK_BLOCKED",
    theorem: "policy_svm_unverified_hook_blocked",
  },
  5: {
    name: "ERR_RISK_EXCEEDS_POLICY",
    theorem: "policy_svm_risk_exceeds_policy_rejected",
  },
  6: {
    name: "ERR_DAILY_SPEND_EXCEEDED",
    theorem: "policy_svm_daily_cap_exceeded_rejected",
  },
};

export function decodePolicyGuardEnforcement(
  execution: ParsedLeansolTxResult
): PolicyGuardEnforcementInfo {
  if (execution.ok) {
    return {
      programId: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
      binarySha256: SOLSHIELD_POLICY_SBPF_SHA256,
      binaryBytes: SOLSHIELD_POLICY_SBPF_BYTES,
      outcome: "ALLOWED",
      errorCode: null,
      errorName: null,
      provedTheorem: "policy_svm_verify_exec_spec",
    };
  }
  const customMatch = execution.result.match(/Custom\((\d+)\)/);
  const code = customMatch ? Number(customMatch[1]) : null;
  const meta = code !== null ? POLICY_GUARD_ERRORS[code] : undefined;
  const invalidAccountData = execution.result.includes("InvalidAccountData");
  return {
    programId: SOLSHIELD_POLICY_SBPF_PROGRAM_ID,
    binarySha256: SOLSHIELD_POLICY_SBPF_SHA256,
    binaryBytes: SOLSHIELD_POLICY_SBPF_BYTES,
    outcome: "BLOCKED_BY_PROVED_INVARIANT",
    errorCode: code,
    errorName:
      meta?.name ??
      (invalidAccountData
        ? "InvalidAccountData (Token-2022 TLV Custody Gate)"
        : execution.result),
    provedTheorem:
      meta?.theorem ??
      (execution.result.includes("ArithmeticOverflow")
        ? "policy_svm_spend_overflow_rejected"
        : execution.result.includes("MissingRequiredSignature")
          ? "policy_svm_unsigned_rejected"
          : invalidAccountData
            ? "policy_svm_op3_chain_token2022_rejected"
            : null),
  };
}

export function isSolanaTxSignature(input: string): boolean {
  const clean = input.trim();
  return BASE58_SIG_RE.test(clean) && !/[+/=]/.test(clean);
}

export function validateSandboxAccounts(
  raw: unknown
): LeansolSandboxAccount[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_SANDBOX_ACCOUNTS) {
    throw new Error(
      `Sandbox mode supports at most ${MAX_SANDBOX_ACCOUNTS} pre-state accounts.`
    );
  }
  const out: LeansolSandboxAccount[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw new Error("Invalid sandbox account object.");
    }
    const rec = item as Record<string, unknown>;
    const address = typeof rec.address === "string" ? rec.address.trim() : "";
    const owner = typeof rec.owner === "string" ? rec.owner.trim() : "system";
    const lamports = Number(rec.lamports);
    const dataHex =
      typeof rec.dataHex === "string" ? rec.dataHex.trim().toLowerCase() : "";

    if (!BASE58_PUBKEY_RE.test(address)) {
      throw new Error(`Invalid sandbox account Base58 address: "${address}".`);
    }
    if (owner !== "system" && !BASE58_PUBKEY_RE.test(owner)) {
      throw new Error(`Invalid sandbox account owner: "${owner}".`);
    }
    if (
      !Number.isSafeInteger(lamports) ||
      lamports < 0 ||
      lamports > 1_000_000_000_000_000
    ) {
      throw new Error(`Invalid sandbox account lamports for ${address}.`);
    }
    if (
      dataHex.length > MAX_SANDBOX_DATA_HEX ||
      dataHex.length % 2 !== 0 ||
      (dataHex.length > 0 && !/^[0-9a-f]+$/.test(dataHex))
    ) {
      throw new Error(`Invalid sandbox hex data for ${address}.`);
    }
    out.push({
      address,
      owner: owner === SYSTEM_PROGRAM_ID ? "system" : owner,
      lamports,
      dataHex,
    });
  }
  return out;
}

export function resolveLeansolBinaryPath(): string | null {
  const candidates = [
    process.env.LEANSOL_BIN?.trim(),
    "/usr/local/bin/leansol",
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      // try next
    }
  }
  return null;
}

let cachedVerifiedPolicySoPath: string | null | undefined = undefined;

/**
 * Resolves and cryptographically verifies (SHA-256) SolShield's committed
 * 5,000-byte Certified Lean 4 -> sBPF v3 Policy Guard ELF binary (`solshield_policy.so`).
 */
export function resolveVerifiedPolicyGuardSoPath(): string | null {
  if (cachedVerifiedPolicySoPath !== undefined) {
    return cachedVerifiedPolicySoPath;
  }
  const candidates = [
    path.resolve(process.cwd(), "formal-svm", "artifacts", "solshield_policy.so"),
    path.resolve("/app", "formal-svm", "artifacts", "solshield_policy.so"),
  ];
  for (const p of candidates) {
    try {
      const bytes = fs.readFileSync(p);
      const digest = crypto.createHash("sha256").update(bytes).digest("hex");
      if (digest === SOLSHIELD_POLICY_SBPF_SHA256 && bytes.length === SOLSHIELD_POLICY_SBPF_BYTES) {
        cachedVerifiedPolicySoPath = p;
        return p;
      }
    } catch {
      // try next
    }
  }
  cachedVerifiedPolicySoPath = null;
  return null;
}

/**
 * Deterministically parses stdout emitted by `leansol tx` (`client/RunTx.lean`).
 */
export function parseLeansolTxOutput(stdout: string): ParsedLeansolTxResult {
  const resultMatch = stdout.match(/^result\s+(.+)$/m);
  const feeMatch = stdout.match(/^fee\s+([\d,]+)\s+lamports/m);
  const unitsMatch = stdout.match(/^units\s+([\d,]+)\s+of\s+([\d,]+)/m);
  const logs = [...stdout.matchAll(/^log\s+(.+)$/gm)].map((m) => m[1].trim());

  const accountDiffs: LeansolAccountDiff[] = [];
  const lines = stdout.split(/\r?\n/);
  let current: LeansolAccountDiff | null = null;

  for (const line of lines) {
    const accMatch = line.match(
      /^account\s+([1-9A-HJ-NP-Za-km-z]{32,44})\s+([\d,]+)\s+→\s+([\d,]+)\s+lamports\s+\((created|closed|changed)\)/
    );
    if (accMatch) {
      const beforeLamports = Number(accMatch[2].replace(/,/g, ""));
      const afterLamports = Number(accMatch[3].replace(/,/g, ""));
      current = {
        address: accMatch[1],
        beforeLamports,
        afterLamports,
        deltaLamports: afterLamports - beforeLamports,
        changeKind: accMatch[4] as LeansolAccountDiff["changeKind"],
        newOwner: null,
        dataHex: null,
      };
      accountDiffs.push(current);
      continue;
    }
    if (current) {
      const dataMatch = line.match(/^\s+data\s+([0-9a-fA-F]+)$/);
      if (dataMatch) {
        current.dataHex = dataMatch[1].toLowerCase();
        continue;
      }
      const ownerMatch = line.match(/^\s+owner\s+([1-9A-HJ-NP-Za-km-z]{32,44})$/);
      if (ownerMatch) {
        current.newOwner = ownerMatch[1];
      }
    }
  }

  const result = resultMatch ? resultMatch[1].trim() : "unknown";
  return {
    ok: result === "success",
    result,
    feeLamports: feeMatch ? Number(feeMatch[1].replace(/,/g, "")) : null,
    computeUnits: unitsMatch ? Number(unitsMatch[1].replace(/,/g, "")) : null,
    computeUnitLimit: unitsMatch ? Number(unitsMatch[2].replace(/,/g, "")) : null,
    logs,
    accountDiffs,
  };
}

/**
 * Compares standard RPC simulation output against independent Lean 4 `leansol tx` execution.
 */
export function compareRpcVsLeansolSimulation(params: {
  leansol: ParsedLeansolTxResult;
  rpcResult: {
    ok: boolean;
    unitsConsumed: number | null;
    err: unknown;
  } | null;
  sandboxMode?: boolean;
  policyGuardMode?: boolean;
}): RpcParityComparison {
  const {
    leansol,
    rpcResult,
    sandboxMode = false,
    policyGuardMode = false,
  } = params;
  const warnings: string[] = [];

  if (policyGuardMode) {
    const info = decodePolicyGuardEnforcement(leansol);
    if (!leansol.ok) {
      warnings.push(
        `POLICY GUARD ENFORCED: ${SOLSHIELD_POLICY_SBPF_BYTES.toLocaleString("en-US")} B certified Lean 4 sBPF binary rejected tx with ${info.errorName ?? leansol.result}${info.provedTheorem ? ` (proved by ${info.provedTheorem})` : ""}.`
      );
    }
    return {
      status: leansol.ok ? "POLICY_GUARD_ALLOWED" : "POLICY_GUARD_BLOCKED",
      warnings,
      rpcSuccess: null,
      leansolSuccess: leansol.ok,
      rpcUnitsConsumed: null,
      leansolUnitsConsumed: leansol.computeUnits,
    };
  }

  for (const diff of leansol.accountDiffs) {
    if (diff.newOwner) {
      warnings.push(
        `CRITICAL: leansol VM observed account owner reassignment on ${diff.address} -> ${diff.newOwner}.`
      );
    }
    if (diff.changeKind === "closed") {
      warnings.push(
        `Account ${diff.address} was closed during local leansol execution (${diff.beforeLamports.toLocaleString()} -> 0 lamports).`
      );
    }
  }

  if (sandboxMode) {
    return {
      status: warnings.length > 0 ? "SANDBOX_SECURITY_ALERT" : "SANDBOX_VERIFIED",
      warnings,
      rpcSuccess: null,
      leansolSuccess: leansol.ok,
      rpcUnitsConsumed: null,
      leansolUnitsConsumed: leansol.computeUnits,
    };
  }

  if (!rpcResult) {
    return {
      status: "RPC_UNAVAILABLE",
      warnings,
      rpcSuccess: null,
      leansolSuccess: leansol.ok,
      rpcUnitsConsumed: null,
      leansolUnitsConsumed: leansol.computeUnits,
    };
  }

  if (rpcResult.ok !== leansol.ok) {
    warnings.push(
      `RPC_SPOOF_OR_DIVERGENCE: Public RPC reported ${rpcResult.ok ? "SUCCESS" : "FAILURE"} while independent Lean 4 leansol VM reported ${leansol.ok ? "SUCCESS" : `FAILURE (${leansol.result})`}.`
    );
  }

  return {
    status:
      rpcResult.ok !== leansol.ok ||
      leansol.accountDiffs.some((d) => Boolean(d.newOwner))
        ? "RPC_DISCREPANCY_WARNING"
        : "VERIFIED_PARITY",
    warnings,
    rpcSuccess: rpcResult.ok,
    leansolSuccess: leansol.ok,
    rpcUnitsConsumed: rpcResult.unitsConsumed,
    leansolUnitsConsumed: leansol.computeUnits,
  };
}

function getRpcUrl(cluster: "mainnet-beta" | "devnet"): string {
  if (cluster === "devnet") {
    return (
      process.env.SOLANA_DEVNET_RPC_URL?.trim() ||
      "https://api.devnet.solana.com"
    );
  }
  return (
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    process.env.SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com"
  );
}

async function solRpc<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: unknown };
    return json.error ? null : (json.result ?? null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function shadowSimulateWithLeansol(params: {
  txBase64: string;
  cluster?: "mainnet-beta" | "devnet";
  compareWithRpc?: boolean;
  sandboxAccounts?: LeansolSandboxAccount[];
  usePolicyGuardProgram?: boolean;
  leansolBin?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LeansolShadowSimReport> {
  const startedAt = Date.now();
  const cluster = params.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const fetchImpl = params.fetchImpl ?? fetch;
  const sandboxAccounts = validateSandboxAccounts(params.sandboxAccounts);
  const usePolicyGuard = Boolean(params.usePolicyGuardProgram);
  const sandboxMode = sandboxAccounts.length > 0 || usePolicyGuard;
  const mode: LeansolShadowSimReport["mode"] = usePolicyGuard
    ? "policy-guard-sbpf"
    : sandboxMode
      ? "sandbox"
      : "rpc-snapshot";
  const bin =
    params.leansolBin !== undefined
      ? params.leansolBin
      : resolveLeansolBinaryPath();

  const rawInput = params.txBase64.trim();
  let base64 = rawInput;
  let resolvedFromSignature: string | null = null;
  const rpcUrl = getRpcUrl(cluster);

  if (isSolanaTxSignature(rawInput)) {
    const txLookup = await solRpc<{
      transaction?: [string, string];
    }>(
      rpcUrl,
      "getTransaction",
      [rawInput, { encoding: "base64", maxSupportedTransactionVersion: 1 }],
      fetchImpl
    );
    const resolvedB64 = txLookup?.transaction?.[0]?.trim();
    if (!resolvedB64) {
      throw new Error(
        `Could not fetch transaction "${rawInput.slice(0, 12)}..." on ${cluster}. Confirm the signature & cluster.`
      );
    }
    base64 = resolvedB64;
    resolvedFromSignature = rawInput;
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new Error(
      "Provide a valid Base64 Solana transaction or a Base58 transaction signature."
    );
  }
  const rawBytes = Buffer.from(base64, "base64");
  if (rawBytes.length === 0 || rawBytes.length > MAX_TX_BYTES) {
    throw new Error(`Transaction payload must be between 1 and ${MAX_TX_BYTES} bytes.`);
  }

  let accountKeys: PublicKey[];
  let txVersion: "legacy" | 0 | 1;
  try {
    const decoded = decodeSolanaTransaction(rawBytes);
    txVersion = decoded.version;
    accountKeys = decoded.staticAccounts
      .slice(0, MAX_ACCOUNTS)
      .map((addr) => new PublicKey(addr));
  } catch {
    throw new Error("Could not deserialize Solana transaction (invalid wire format).");
  }

  if (txVersion === 1 && !sandboxMode && params.compareWithRpc === false) {
    // leansol v0.19.0 executes Legacy/v0 transactions; continue below so runtime outcome is explicit.
  }

  if (!bin) {
    return {
      available: false,
      engine: "MidTermDev/lean-Solana-client (leansol tx)",
      pinnedVersion: LEANSOL_PINNED_VERSION,
      pinnedSha256: LEANSOL_PINNED_SHA256,
      executionOrigin: "unavailable",
      mode,
      cluster,
      resolvedFromSignature,
      accountsLoaded: 0,
      execution: null,
      parity: null,
      policyGuard: null,
      reason:
        "LeanSol is unavailable. Install the Linux x86_64 binary or configure LEANSOL_REMOTE_URL.",
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }

  const args: string[] = ["tx", base64, "--no-verify", "--full"];
  if (usePolicyGuard) {
    const policySo = resolveVerifiedPolicyGuardSoPath();
    if (!policySo) {
      throw new Error(
        "SHA-256 verified SolShield Policy Guard sBPF binary (solshield_policy.so) is not present in this runtime."
      );
    }
    args.push("--program", `${SOLSHIELD_POLICY_SBPF_PROGRAM_ID}=${policySo}`);
  }

  let accountsLoaded = 0;
  let rpcSummary: { ok: boolean; unitsConsumed: number | null; err: unknown } | null = null;

  if (sandboxMode) {
    for (const acc of sandboxAccounts) {
      args.push(
        "--account",
        `${acc.address}:${acc.owner}:${acc.lamports}:${acc.dataHex ?? ""}`
      );
      accountsLoaded += 1;
    }
  } else {
    const pubkeyStrs = accountKeys.map((k) => k.toBase58());
    const [acctInfoRes, rpcSimRes] = await Promise.all([
      solRpc<{
        value?: Array<{
          lamports: number;
          owner: string;
          data: [string, string];
          executable?: boolean;
        } | null>;
      }>(rpcUrl, "getMultipleAccounts", [pubkeyStrs, { encoding: "base64" }], fetchImpl),
      params.compareWithRpc !== false
        ? solRpc<{
            value?: { err: unknown; unitsConsumed?: number };
          }>(
            rpcUrl,
            "simulateTransaction",
            [base64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true }],
            fetchImpl
          )
        : Promise.resolve(null),
    ]);

    const infos = acctInfoRes?.value ?? [];
    for (let i = 0; i < pubkeyStrs.length; i++) {
      const info = infos[i];
      if (!info || info.executable) continue;
      const rawData =
        Array.isArray(info.data) && info.data[0]
          ? Buffer.from(info.data[0], "base64")
          : Buffer.alloc(0);
      if (rawData.length > MAX_ACCOUNT_DATA_BYTES) continue;
      const ownerArg =
        info.owner === SYSTEM_PROGRAM_ID ? "system" : info.owner;
      args.push(
        "--account",
        `${pubkeyStrs[i]}:${ownerArg}:${info.lamports}:${rawData.toString("hex")}`
      );
      accountsLoaded += 1;
    }

    if (rpcSimRes?.value) {
      rpcSummary = {
        ok: rpcSimRes.value.err === null,
        unitsConsumed:
          typeof rpcSimRes.value.unitsConsumed === "number"
            ? rpcSimRes.value.unitsConsumed
            : null,
        err: rpcSimRes.value.err,
      };
    }
  }

  let stdout = "";
  try {
    const execRes = await execFileAsync(bin, args, {
      encoding: "utf8",
      timeout: 6000,
      maxBuffer: 2 * 1024 * 1024,
    });
    stdout = execRes.stdout ?? "";
  } catch (err) {
    const e = err as { stdout?: string; message?: string };
    stdout = typeof e.stdout === "string" ? e.stdout : "";
    if (!stdout) {
      return {
        available: true,
        engine: "MidTermDev/lean-Solana-client (leansol tx)",
        pinnedVersion: LEANSOL_PINNED_VERSION,
        pinnedSha256: LEANSOL_PINNED_SHA256,
        executionOrigin: "local-linux-x86_64",
        mode,
        cluster,
        resolvedFromSignature,
        accountsLoaded,
        execution: null,
        parity: null,
        policyGuard: null,
        reason: e.message || "leansol tx execution failed or timed out.",
        latencyMs: Math.max(1, Date.now() - startedAt),
      };
    }
  }

  const execution = parseLeansolTxOutput(stdout);
  const policyGuard = usePolicyGuard
    ? decodePolicyGuardEnforcement(execution)
    : null;
  const parity = compareRpcVsLeansolSimulation({
    leansol: execution,
    rpcResult: rpcSummary,
    sandboxMode,
    policyGuardMode: usePolicyGuard,
  });

  return {
    available: true,
    engine: "MidTermDev/lean-Solana-client (leansol tx)",
    pinnedVersion: LEANSOL_PINNED_VERSION,
    pinnedSha256: LEANSOL_PINNED_SHA256,
    executionOrigin: "local-linux-x86_64",
    mode,
    cluster,
    resolvedFromSignature,
    accountsLoaded,
    execution,
    parity,
    policyGuard,
    rawOutputPreview: stdout.slice(0, 2000),
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}

export function resolveRemoteLeansolWorkerOrigin(
  currentHostname?: string | null,
  alreadyProxied = false
): string | null {
  if (alreadyProxied) return null;
  // Never forward the service secret to a former hosting provider by default.
  const base = process.env.LEANSOL_REMOTE_URL?.trim();
  if (!base) return null;
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    if (currentHostname && parsed.hostname === currentHostname) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Unified executor used by `/api/simulate-lean`, `/api/mcp`, `/api/audit`, and bots:
 * runs local `leansol` when present, or securely forwards to the configured Linux worker
 * via `SOLSHIELD_API_SECRET` when running on serverless Vercel.
 */
export async function executeLeansolShadowSimulation(params: {
  txBase64: string;
  cluster?: "mainnet-beta" | "devnet";
  compareWithRpc?: boolean;
  sandboxAccounts?: LeansolSandboxAccount[];
  usePolicyGuardProgram?: boolean;
  currentHostname?: string | null;
  alreadyProxied?: boolean;
  timeoutMs?: number;
}): Promise<LeansolShadowSimReport> {
  const localBin = resolveLeansolBinaryPath();
  if (!localBin) {
    const remoteOrigin = resolveRemoteLeansolWorkerOrigin(
      params.currentHostname,
      params.alreadyProxied
    );
    const apiSecret = process.env.SOLSHIELD_API_SECRET?.trim();
    if (remoteOrigin && apiSecret) {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.min(15_000, Math.max(2000, params.timeoutMs ?? 12_000))
      );
      try {
        const upstream = await fetch(`${remoteOrigin}/api/simulate-lean`, {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiSecret}`,
            [LEANSOL_PROXY_HOP_HEADER]: "1",
          },
          body: JSON.stringify({
            txBase64: params.txBase64.trim(),
            cluster: params.cluster === "devnet" ? "devnet" : "mainnet-beta",
            compareWithRpc: params.compareWithRpc !== false,
            ...(params.usePolicyGuardProgram
              ? { usePolicyGuardProgram: true }
              : {}),
            ...(params.sandboxAccounts && params.sandboxAccounts.length > 0
              ? { sandboxAccounts: params.sandboxAccounts }
              : {}),
          }),
          cache: "no-store",
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        const upstreamData = (await upstream.json().catch(() => null)) as
          | (LeansolShadowSimReport & { error?: string })
          | null;

        if (upstream.ok && upstreamData) {
          return {
            ...upstreamData,
            executionOrigin: remoteLeansolLabel(remoteOrigin),
          };
        }
        if (upstreamData?.error) {
          throw new Error(upstreamData.error);
        }
      } catch (err) {
        if (err instanceof Error && !/abort/i.test(err.name)) {
          throw err;
        }
      }
    }
  }

  return shadowSimulateWithLeansol({
    txBase64: params.txBase64,
    cluster: params.cluster,
    compareWithRpc: params.compareWithRpc,
    sandboxAccounts: params.sandboxAccounts,
    usePolicyGuardProgram: params.usePolicyGuardProgram,
  });
}
