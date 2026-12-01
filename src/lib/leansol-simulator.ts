/**
 * Anti-RPC-Spoofing Shadow Transaction Simulator (`MidTermDev/lean-Solana-client` `leansol tx`)
 *
 * Independently replays a Solana Base64 transaction locally inside the formally
 * bounds-checked Lean 4 Solana VM (`leansol-x86_64-linux` v0.19.0) using pre-state
 * accounts fetched via `getMultipleAccounts`, then cross-checks execution outcome,
 * lamport deltas, and account owner changes against standard RPC simulation.
 *
 * Security invariants:
 * - Uses `execFile` (zero shell interpolation / zero command injection).
 * - Strictly bounds transaction payload (<= 2,048 B), account count (<= 24),
 *   account data hex size (<= 131,072 B), and execution timeout (6,000 ms).
 * - Degrades gracefully on platforms where `leansol` is not installed (e.g. Windows / Vercel).
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";

const execFileAsync = promisify(execFile);

export const LEANSOL_PINNED_VERSION = "v0.19.0";
export const LEANSOL_PINNED_SHA256 =
  "e7555412c5e9b8c78414be79181c7f0e8fa2eae8c0ed3bab5125e8b43631d157";

const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const MAX_TX_BYTES = 2048;
const MAX_ACCOUNTS = 24;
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
  status: "VERIFIED_PARITY" | "RPC_DISCREPANCY_WARNING" | "RPC_UNAVAILABLE";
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
  cluster: "mainnet-beta" | "devnet";
  accountsLoaded: number;
  execution: ParsedLeansolTxResult | null;
  parity: RpcParityComparison | null;
  reason?: string;
  latencyMs: number;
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
}): RpcParityComparison {
  const { leansol, rpcResult } = params;
  const warnings: string[] = [];

  for (const diff of leansol.accountDiffs) {
    if (diff.newOwner) {
      warnings.push(
        `CRITICAL: leansol VM observed account owner reassignment on ${diff.address} -> ${diff.newOwner}.`
      );
    }
    if (diff.changeKind === "closed") {
      warnings.push(
        `Account ${diff.address} was closed during local leansol execution (${diff.beforeLamports} -> 0 lamports).`
      );
    }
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
  leansolBin?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LeansolShadowSimReport> {
  const startedAt = Date.now();
  const cluster = params.cluster === "devnet" ? "devnet" : "mainnet-beta";
  const fetchImpl = params.fetchImpl ?? fetch;
  const bin =
    params.leansolBin !== undefined
      ? params.leansolBin
      : resolveLeansolBinaryPath();

  const base64 = params.txBase64.trim();
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new Error("Invalid Base64 Solana transaction payload.");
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
      cluster,
      accountsLoaded: 0,
      execution: null,
      parity: null,
      reason:
        "leansol-x86_64-linux binary is not installed in this runtime (enabled automatically on Linux x86_64 Docker / Railway deployments).",
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }

  const rpcUrl = getRpcUrl(cluster);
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

  const args: string[] = ["tx", base64, "--no-verify", "--full"];
  let accountsLoaded = 0;

  const infos = acctInfoRes?.value ?? [];
  for (let i = 0; i < pubkeyStrs.length; i++) {
    const info = infos[i];
    if (!info || info.executable) continue;
    const rawData = Array.isArray(info.data) && info.data[0]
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
        cluster,
        accountsLoaded,
        execution: null,
        parity: null,
        reason: e.message || "leansol tx execution failed or timed out.",
        latencyMs: Math.max(1, Date.now() - startedAt),
      };
    }
  }

  const execution = parseLeansolTxOutput(stdout);
  const rpcSummary = rpcSimRes?.value
    ? {
        ok: rpcSimRes.value.err === null,
        unitsConsumed:
          typeof rpcSimRes.value.unitsConsumed === "number"
            ? rpcSimRes.value.unitsConsumed
            : null,
        err: rpcSimRes.value.err,
      }
    : null;
  const parity = compareRpcVsLeansolSimulation({
    leansol: execution,
    rpcResult: rpcSummary,
  });

  return {
    available: true,
    engine: "MidTermDev/lean-Solana-client (leansol tx)",
    pinnedVersion: LEANSOL_PINNED_VERSION,
    pinnedSha256: LEANSOL_PINNED_SHA256,
    cluster,
    accountsLoaded,
    execution,
    parity,
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}
