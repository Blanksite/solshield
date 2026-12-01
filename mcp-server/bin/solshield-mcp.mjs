#!/usr/bin/env node
/**
 * @usesolshield/mcp — Zero-dependency Model Context Protocol (MCP) stdio bridge
 *
 * Connects local MCP hosts (Claude Code, Cursor, Codex, Antigravity, OpenClaw)
 * to SolShield's live non-custodial security MCP endpoint (`https://sol-shield.xyz/api/mcp`)
 * using newline-delimited JSON-RPC 2.0 over stdio.
 *
 * Environment variables:
 *   SOLSHIELD_MCP_URL       Override endpoint (default: https://sol-shield.xyz/api/mcp)
 *   SOLSHIELD_API_KEY       Optional API key for elevated quota
 *   SOLSHIELD_HOLDER_WALLET Optional Solana wallet address for $SHIELD holder tier
 */

import readline from "node:readline";

const MCP_ENDPOINT = (
  process.env.SOLSHIELD_MCP_URL?.trim() || "https://sol-shield.xyz/api/mcp"
).replace(/\/+$/, "");
const API_KEY = process.env.SOLSHIELD_API_KEY?.trim() || "";
const HOLDER_WALLET = process.env.SOLSHIELD_HOLDER_WALLET?.trim() || "";
const PROTOCOL_VERSION = "2025-03-26";

const LOCAL_SERVER_INFO = {
  name: "@usesolshield/mcp",
  version: "1.2.0",
};

function writeMessage(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function makeError(id, code, message) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  };
}

async function forwardToRemote(request) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "solshield-mcp/1.2.0",
  };
  if (API_KEY) headers["x-solshield-api-key"] = API_KEY;
  if (HOLDER_WALLET) headers["x-solshield-holder-wallet"] = HOLDER_WALLET;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(MCP_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return makeError(
        request.id,
        -32603,
        `SolShield MCP endpoint returned non-JSON HTTP ${res.status}`
      );
    }
  } catch (err) {
    return makeError(
      request.id,
      -32603,
      `SolShield MCP network error: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method } = msg;

  // Notifications without an id do not expect a JSON-RPC response
  if (method === "notifications/initialized" && id === undefined) {
    return;
  }

  if (method === "ping") {
    writeMessage({ jsonrpc: "2.0", id: id ?? null, result: {} });
    return;
  }

  if (method === "initialize") {
    writeMessage({
      jsonrpc: "2.0",
      id: id ?? null,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: LOCAL_SERVER_INFO,
        instructions:
          "SolShield MCP is a read-only, zero-retention Web3 security bodyguard. Call solshield_guard_trade before signing unknown swaps, solshield_simulate_lean to replay Solana transactions inside the Lean 4 VM (leansol v0.19.0) against RPC spoofing & owner hijacks, solshield_trace_tx for EIP-7702/Relay drain autopsies, solshield_check_eip7702 for 10-chain SetCode audits, and solshield_verify_lean4_repo for Solana Lean 4 formal proof checks.",
      },
    });
    return;
  }

  const response = await forwardToRemote(msg);
  if (id !== undefined) {
    writeMessage(response);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  // Gracefully ignore Content-Length header lines if a host sends LSP framing
  if (/^content-length:/i.test(trimmed)) return;
  try {
    const parsed = JSON.parse(trimmed);
    void handleJsonRpcMessage(parsed);
  } catch (err) {
    writeMessage(
      makeError(
        null,
        -32700,
        `Parse error: ${err instanceof Error ? err.message : "invalid JSON"}`
      )
    );
  }
});
