import { localTools, runLocalTool } from "./local-tools.js";
export { explainSigningRequest, approvalDemo } from "./signing-preview.js";
const endpoint = "https://sol-shield.xyz/api/mcp";

async function request(method, params) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) {
    throw new Error(`SolShield returned HTTP ${response.status}. No check result is available.`);
  }
  const reply = await response.json();
  if (reply.error) throw new Error(reply.error.message);
  if (reply.jsonrpc !== "2.0" || reply.id !== 1 || !reply.result) {
    throw new Error("SolShield returned an unexpected response.");
  }
  return reply.result;
}

export async function listTools() {
  const { tools } = await request("tools/list", {});
  if (!Array.isArray(tools)) throw new Error("SolShield returned an invalid tool list.");
  return [...tools.filter(tool => !localTools.some(local => local.name === tool.name)), ...localTools];
}

export async function callTool(name, args = {}) {
  if (localTools.some(tool => tool.name === name)) return runLocalTool(name, args);
  const result = await request("tools/call", { name, arguments: args });
  if (result.isError) {
    const message = result.content?.find(item => item.type === "text")?.text;
    throw new Error(message || "The SolShield check failed.");
  }
  return result.structuredContent ?? result.content;
}

export function verifyDomain(hostname) {
  return callTool("solshield_verify_domain", { url: hostname });
}
