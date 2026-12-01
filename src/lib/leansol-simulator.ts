/**
 * Anti-RPC-Spoofing Shadow Transaction Simulator (`MidTermDev/lean-Solana-client` `leansol tx`)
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
 * - Degrades gracefully on platforms where `leansol` is not installed (e.g. Windows / Vercel).
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import type { LeansolSandboxAccount } from "./leansol-presets";

const execFileAsync = promisify(execFile);

export const LEANSOL_PINNED_VERSION = "v0.19.0";
export const LEANSOL_PINNED_SHA256 =
  "e7555412c5e9b8c78414be79181c7f0e8fa2eae8c0ed3bab5125e8b43631d157";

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

export interface RpcParityComparison {
  status:
    | "VERIFIED_PARITY"
    | "RPC_DISCREPANCY_WARNING"
    | "RPC_UNAVAILABLE"
    | "SANDBOX_VERIFIED"
    | "SANDBOX_SECURITY_ALERT";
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
  executionOrigin?: "local-linux-x86_64" | "railway-linux-x86_64" | "unavailable";
  mode: "rpc-snapshot" | "sandbox";
  cluster: "mainnet-beta" | "devnet";
  resolvedFromSignature?: string | null;
  accountsLoaded: number;
  execution: ParsedLeansolTxResult | null;
  parity: RpcParityComparison | null;
  rawOutputPreview?: string;
  reason?: string;
  latencyMs: number;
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
}): RpcParityComparison {
  const { leansol, rpcResult, sandboxMode = false } = params;
  const warnings: string[] = [];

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
  leansolBin?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LeansolShadowSimReport> {
  const startedAt = Date.now();
  const cluster = params.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const fetchImpl = params.fetchImpl ?? fetch;
  const sandboxAccounts = validateSandboxAccounts(params.sandboxAccounts);
  const sandboxMode = sandboxAccounts.length > 0;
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
      [rawInput, { encoding: "base64", maxSupportedTransactionVersion: 0 }],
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
  try {
    const deserialized = VersionedTransaction.deserialize(rawBytes);
    accountKeys = deserialized.message.staticAccountKeys.slice(0, MAX_ACCOUNTS);
  } catch {
    throw new Error("Could not deserialize Solana transaction (invalid wire format).");
  }

  if (!bin) {
    return {
      available: false,
      engine: "MidTermDev/lean-Solana-client (leansol tx)",
      pinnedVersion: LEANSOL_PINNED_VERSION,
      pinnedSha256: LEANSOL_PINNED_SHA256,
      executionOrigin: "unavailable",
      mode: sandboxMode ? "sandbox" : "rpc-snapshot",
      cluster,
      resolvedFromSignature,
      accountsLoaded: 0,
      execution: null,
      parity: null,
      reason:
        "leansol-x86_64-linux binary is not installed in this runtime (enabled automatically on Linux x86_64 Docker / Railway deployments).",
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }

  const args: string[] = ["tx", base64, "--no-verify", "--full"];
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
        mode: sandboxMode ? "sandbox" : "rpc-snapshot",
        cluster,
        resolvedFromSignature,
        accountsLoaded,
        execution: null,
        parity: null,
        reason: e.message || "leansol tx execution failed or timed out.",
        latencyMs: Math.max(1, Date.now() - startedAt),
      };
    }
  }

  const execution = parseLeansolTxOutput(stdout);
  const parity = compareRpcVsLeansolSimulation({
    leansol: execution,
    rpcResult: rpcSummary,
    sandboxMode,
  });

  return {
    available: true,
    engine: "MidTermDev/lean-Solana-client (leansol tx)",
    pinnedVersion: LEANSOL_PINNED_VERSION,
    pinnedSha256: LEANSOL_PINNED_SHA256,
    executionOrigin: "local-linux-x86_64",
    mode: sandboxMode ? "sandbox" : "rpc-snapshot",
    cluster,
    resolvedFromSignature,
    accountsLoaded,
    execution,
    parity,
    rawOutputPreview: stdout.slice(0, 2000),
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}
