import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { explainSigningRequest as preview, callTool, listTools, verifyDomain } from "../index.js";

const contract = "0x" + "1".repeat(40);
const operator = "0x" + "2".repeat(40);
const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
const word = value => BigInt(value).toString(16).padStart(64, "0");
const tx = (selector, n) => ({ to: contract, data: "0x" + selector + operator.slice(2).padStart(64, "0") + word(n) });
const fields = pairs => pairs.map(([name, type]) => ({ name, type }));
const domain = { name: "Fixture", chainId: 1, verifyingContract: contract };
const domainType = fields([["name", "string"], ["chainId", "uint256"], ["verifyingContract", "address"]]);
const max = ((1n << 256n) - 1n).toString();

test("distinguishes a collection grant from revocation and does not round native value", () => {
  const grant = preview(JSON.stringify({ method: "eth_sendTransaction", params: [{ ...tx("a22cb465", 1), value: "0x1" }] }));
  assert.equal(grant.status, "decoded");
  assert.equal(grant.permissions[0].action, "grant-collection-access");
  assert.equal(grant.permissions[0].permissionRecipient, operator);
  assert.equal(grant.permissions[0].contract, contract);
  assert.equal(grant.permissions[0].attachedNativeWei, "1");
  assert.match(grant.permissions[0].attachedValueNotice, /native currency/);
  assert.equal(preview(tx("a22cb465", 0)).permissions[0].action, "revoke-collection-access");
});

test("does not label a shared approve selector as ERC-20 or interpret token ID zero as a revoke", () => {
  const result = preview(tx("095ea7b3", max)).permissions[0];
  assert.equal(result.amountOrTokenId, max);
  assert.match(result.explanation, /ERC-721/);
  assert.equal(preview(tx("095ea7b3", 0)).permissions[0].action, "approve");
  assert.equal(preview(tx("39509351", max)).permissions[0].amountRaw, max);
});

test("malformed requests, invalid booleans, missing data, unsupported extensions and lone hashes fail closed", () => {
  for (const input of [null, operator, "0x" + "a".repeat(64), "{", {}, { to: contract },
    tx("aaaaaaaa", 0), tx("a22cb465", 2), { ...tx("a22cb465", 0), data: "0xa22cb465" },
    { ...tx("a22cb465", 0), authorizationList: [] }, { ...tx("a22cb465", 0), value: -1 },
    { to: contract, data: "0xa22cb465" + "1".repeat(64) + word(0) },
    { to: contract, data: tx("a22cb465", 0).data + "00" }, " ".repeat(131073)]) {
    const result = preview(input);
    assert.equal(result.status, "unknown");
    assert.equal(result.summary, "Couldn't decode this request.");
    assert.equal(result.permissions, undefined);
  }
});

test("wallet batches preserve every permission or return unknown for the whole batch", () => {
  const batch = { version: "2.0.0", chainId: "0x1", calls: [tx("a22cb465", 1), tx("a22cb465", 0)] };
  const envelope = { method: "wallet_sendCalls", params: [batch] };
  assert.deepEqual(preview(envelope).permissions.map(row => row.action), ["grant-collection-access", "revoke-collection-access"]);
  batch.calls.push(tx("aaaaaaaa", 0));
  assert.equal(preview(envelope).status, "unknown");
});

test("EIP-2612 preserves signed fields and rejects imprecise amounts or altered schema", () => {
  const permit = {
    primaryType: "Permit", domain,
    types: { EIP712Domain: domainType, Permit: fields([["owner", "address"], ["spender", "address"], ["value", "uint256"], ["nonce", "uint256"], ["deadline", "uint256"]]) },
    message: { owner: contract, spender: operator, value: max, nonce: 0, deadline: "1800000000" },
  };
  const result = preview({ method: "eth_signTypedData_v4", params: [contract, JSON.stringify(permit)] }).permissions[0];
  assert.equal(result.signer, contract);
  assert.equal(result.signatureDeadline, "1800000000");
  assert.equal(result.amountRaw, max);
  assert.equal(result.maximumAllowance, true);
  assert.equal(preview({ ...permit, message: { ...permit.message, value: Number(max) } }).status, "unknown");
  permit.types.Permit[2].type = "bytes32";
  assert.equal(preview(permit).status, "unknown");
});

test("Permit2 single and batch preserve each amount, allowance expiry and submission deadline", () => {
  const detail = { token: contract, amount: ((1n << 160n) - 1n).toString(), expiration: "1800000000", nonce: 0 };
  for (const name of ["PermitSingle", "PermitBatch"]) {
    const many = name === "PermitBatch";
    const permit = {
      primaryType: name,
      domain: { ...domain, name: "Permit2", verifyingContract: "0x000000000022D473030F116dDEE9F6B43aC78BA3" },
      types: { EIP712Domain: domainType,
        [name]: fields([["details", many ? "PermitDetails[]" : "PermitDetails"], ["spender", "address"], ["sigDeadline", "uint256"]]),
        PermitDetails: fields([["token", "address"], ["amount", "uint160"], ["expiration", "uint48"], ["nonce", "uint48"]]),
      },
      message: { spender: operator, sigDeadline: 1799999999, details: many ? [detail, { ...detail, amount: "0", expiration: "0" }] : detail },
    };
    const report = preview(permit).permissions[0];
    assert.equal(report.allowances[0].maximumAllowance, true);
    assert.equal(report.allowances[0].amountRaw, detail.amount);
    assert.equal(report.allowances[0].allowanceExpiration, "1800000000");
    assert.equal(report.signatureDeadline, "1799999999");
    if (many) assert.equal(report.allowances[1].amountRaw, "0");
    assert.equal(preview({ ...permit, domain }).status, "unknown");
  }
});

test("local calls never use fetch while existing hosted domain checks still use the expected endpoint", async t => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw Error("Network called"); });
  assert.equal((await callTool("solshield_signing_demo")).examples.length, 2);
  assert.equal((await callTool("solshield_explain_signing_request", { request: tx("a22cb465", 1) })).status, "decoded");
  assert.equal(network.mock.callCount(), 0);
  network.mock.mockImplementation(async (url, opts) => {
    assert.equal(url, "https://sol-shield.xyz/api/mcp");
    const { method, params } = JSON.parse(opts.body);
    if (method === "tools/list") return Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [{ name: "solshield_verify_domain" }] } });
    assert.deepEqual(params, { name: "solshield_verify_domain", arguments: { url: "example.org" } });
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { hostname: "example.org" } } });
  });
  assert.equal((await verifyDomain("example.org")).hostname, "example.org");
  assert.ok((await listTools()).some(tool => tool.name === "solshield_explain_signing_request"));
});

test("CLI demo, stdin and unsupported inputs", () => {
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input });
  const demo = run(["demo"]);
  assert.equal(demo.status, 0);
  assert.match(demo.stdout, /grant-collection-access\s*\| revoke-collection-access/);
  assert.equal(JSON.parse(run(["demo", "--json"]).stdout).examples.length, 2);
  const report = run(["explain", "-"], JSON.stringify(tx("a22cb465", 0)));
  assert.equal(report.status, 0);
  assert.equal(JSON.parse(report.stdout).permissions[0].action, "revoke-collection-access");
  const bad = run(["explain", "-"], contract);
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).status, "unknown");
});

test("official MCP client initializes, discovers both local tools and calls a preview over stdio", async () => {
  const client = new Client({ name: "solshield-test", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "serve"] }));
    assert.equal(client.getServerVersion().version, "0.2.0");
    const list = await client.listTools();
    assert.equal(list.tools.length, 2);
    const res = await client.callTool({ name: "solshield_explain_signing_request", arguments: { request: tx("a22cb465", 0) } });
    assert.equal(res.structuredContent.permissions[0].action, "revoke-collection-access");
    const demo = await client.callTool({ name: "solshield_signing_demo", arguments: {} });
    assert.equal(demo.structuredContent.examples.length, 2);
  } finally { await client.close(); }
});
