import { explainSigningRequest, approvalDemo } from "./signing-preview.js";

export const localTools = [
  {
    name: "solshield_explain_signing_request",
    description: "Explain the permissions requested by unsigned EVM approval calldata or EIP-712 permit JSON locally. Paste the wallet request, not just a wallet address or transaction hash. Inspect before signing.",
    inputSchema: { type: "object", properties: { request: { description: "Unsigned transaction, EIP-1193 envelope, or typed-data document as JSON.", anyOf: [{ type: "object" }, { type: "string" }] } }, required: ["request"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "solshield_signing_demo",
    description: "Compare two fictional offline examples granting and revoking access to one NFT collection.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

export function runLocalTool(name, args = {}) {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Expected an arguments object.");
  if (name === "solshield_explain_signing_request") {
    if (!Object.hasOwn(args, "request") || Object.keys(args).length !== 1) throw new Error("Supply just the request argument.");
    return explainSigningRequest(args.request);
  }
  if (name === "solshield_signing_demo") {
    if (Object.keys(args).length) throw new Error("The demo takes no arguments.");
    return { examples: approvalDemo() };
  }
  throw new Error("Unknown local tool.");
}
