import { describe, expect, it } from "vitest";
import { assessClaimOnly } from "../extension/src/claim-only-policy";
import { buildEvmRpcInterceptInput } from "../extension/src/provider-wrapper";
import type { InterceptRequestPayload } from "../extension/src/types";
import type { EvmInterceptMethod, EvmTransactionObjectInput } from "../src/lib/evm-tx-parser";

const contract = "0x" + "11".repeat(20);
const account = "0x" + "22".repeat(20);
const operator = "0x" + "ab".repeat(20);
const addressArg = (address: string) => address.slice(2).padStart(64, "0");
const numberArg = (n: bigint | number) => n.toString(16).padStart(64, "0");
const max = "f".repeat(64);
const call = (selector: string, ...words: string[]) => "0x" + selector + words.join("");
function payload(method: EvmInterceptMethod, params?: unknown, providerChainId?: string | number): InterceptRequestPayload {
  return { requestId: "review", hostname: "example.test", originUrl: "https://example.test",
    ...buildEvmRpcInterceptInput("Wallet", method, params, providerChainId) };
}
function transaction(fields: EvmTransactionObjectInput) {
  return assessClaimOnly(payload("eth_sendTransaction", [{ to: contract, from: account, ...fields }]));
}

describe("Claim Only on EVM", () => {
  it("recognizes only a bare account request and explains what the site receives", () => {
    for (const params of [undefined, []]) {
      expect(assessClaimOnly(payload("eth_requestAccounts", params))).toMatchObject({ status: "match", summary: expect.stringContaining("address") });
    }
    for (const params of [{}, null, [{}], [null]]) {
      expect(assessClaimOnly(payload("eth_requestAccounts", params))?.status).toBe("unknown");
    }
    const missingProof = payload("eth_requestAccounts");
    delete missingProof.evmRequest!.accountAccessOnly;
    expect(assessClaimOnly(missingProof)?.status).toBe("unknown");
    const disputed = payload("eth_requestAccounts");
    disputed.evmRequest!.messageHexOrText = "message";
    expect(assessClaimOnly(disputed)?.status).toBe("unknown");
    expect(assessClaimOnly({ ...payload("eth_requestAccounts"), signInInput: {} })?.status).toBe("unknown");
  });

  it("requires matching wallet method and EVM evidence, and leaves Solana to its own review", () => {
    const p = payload("eth_sendTransaction");
    expect(assessClaimOnly({ ...p, walletMethod: "eth_requestAccounts" })?.status).toBe("unknown");
    expect(assessClaimOnly({ ...p, evmRequest: undefined })?.status).toBe("unknown");
    expect(assessClaimOnly({ ...p, evmRequest: undefined, walletMethod: "signTransaction" })).toBeUndefined();
    expect(assessClaimOnly(payload("wallet_requestPermissions", [{ eth_accounts: {} }]))?.status).toBe("unknown");
  });

  it("describes a possible maximum allowance without assuming the contract type or token symbol", () => {
    const approval = transaction({ data: call("095ea7b3", addressArg(operator), max) });
    expect(approval).toMatchObject({ status: "mismatch", detail: expect.stringContaining("unlimited ERC-20 allowance") });
    expect(approval?.detail).toContain(operator);
    expect(approval?.detail).toContain("NFT ID");
    expect(approval?.detail).not.toMatch(/USDC|USDT/);
    const finite = transaction({ input: call("095ea7b3", addressArg(operator), numberArg(10000)) });
    expect(finite?.detail).toContain("10000 raw units");
    expect(finite?.detail).toContain("NFT ID");
    const zero = transaction({ data: call("095ea7b3", addressArg(operator), numberArg(0)) });
    expect(zero?.status).toBe("mismatch");
    expect(zero?.detail).toContain("clears the allowance");
    expect(zero?.detail).toContain("NFT ID");
  });

  it("distinguishes granting and revoking collection access from an invalid bool", () => {
    const op = (bool: number) => transaction({ data: call("a22cb465", addressArg(operator), numberArg(bool)) });
    expect(op(1)).toMatchObject({ status: "mismatch", summary: expect.stringContaining("grants") });
    expect(op(0)).toMatchObject({ status: "mismatch", summary: expect.stringContaining("revokes") });
    expect(op(2)?.status).toBe("unknown");
  });

  it("shows exact, readable allowances only for the matching chain and contract", () => {
    const ethUsdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
    const baseUsdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const approve = (to: string, chainId: string | number | undefined, units: bigint) =>
      transaction({ to, chainId, data: call("095ea7b3", addressArg(operator), numberArg(units)) });
    for (const [token, chain] of [[ethUsdc, "0x1"], [baseUsdc, 8453]] as const) {
      expect(approve(token, chain, 10000000000n)).toMatchObject({
        status: "mismatch", summary: expect.stringContaining("10,000 USDC"), detail: expect.stringContaining(operator),
      });
      expect(approve(token, chain, 10000000000000000001n)?.summary).toContain("10,000,000,000,000.000001 USDC");
      expect(approve(token, chain, BigInt("0x" + max))?.summary).toContain("unlimited USDC allowance");
      expect(approve(token, chain, 0n)?.summary).toContain("clears");
    }
    const bscUsdt = "0x55d398326f99059fF775485246999027B3197955";
    expect(approve(bscUsdt, 56, 1000000000000000001n)?.summary).toContain("1.000000000000000001 USDT");
    for (const result of [approve(ethUsdc, 8453, 10000000000n), approve(ethUsdc, "0xdead", 1n),
      approve(ethUsdc, undefined, 1n), approve(operator, 1, 1n)]) {
      expect(result?.detail).toContain("NFT ID");
      expect(JSON.stringify(result)).not.toContain("USDC");
    }
    const disagreement = payload("eth_sendTransaction", [{ to: ethUsdc, chainId: 8453, data: call("095ea7b3", addressArg(operator), numberArg(5)) }], 1);
    expect(assessClaimOnly(disagreement)?.status).toBe("unknown");
  });

  it("keeps the exact native amount even at one wei or above the JS safe integer range", () => {
    for (const wei of [1n, 1000000000000000001n]) {
      expect(transaction({ value: "0x" + wei.toString(16) })).toMatchObject({
        status: "mismatch", detail: expect.stringContaining(`${wei} native base units`),
      });
    }
    expect(transaction({ value: "1000000000000000001", chainId: 56 })?.detail).toContain("1.000000000000000001 BNB");
    for (const value of ["", "-1", "1.5", "0xZZ", "0x" + "f".repeat(65), "0x0"]) {
      expect(transaction({ value })?.status).toBe("unknown");
    }
  });

  it("handles transfers without treating IDs as quantities or incoming calls as proven payouts", () => {
    const direct = transaction({ input: call("a9059cbb", addressArg(operator), numberArg(50000)) });
    expect(direct).toMatchObject({ status: "mismatch", detail: expect.stringContaining("50000 raw units") });
    const transferFrom = (from: string, to: string) => call("23b872dd", addressArg(from), addressArg(to), numberArg(7));
    expect(transaction({ data: transferFrom(account, operator) })?.status).toBe("mismatch");
    expect(transaction({ data: transferFrom(contract, account) })?.status).toBe("unknown");
    expect(transaction({ data: call("f242432a", addressArg(account), addressArg(operator), numberArg(42), numberArg(1), numberArg(160), numberArg(0)) })?.status).toBe("mismatch");
    expect(transaction({ data: call("b88d4fde", addressArg(account), addressArg(operator), numberArg(3), numberArg(128), numberArg(0)) })?.status).toBe("mismatch");
    expect(transaction({ data: call("b88d4fde", addressArg(account), addressArg(operator), numberArg(3), numberArg(128), numberArg(3)) })?.status).toBe("unknown");
    expect(transaction({ data: call("39509351", addressArg(operator), numberArg(10)) })?.detail).toContain("10 raw units");
  });

  it("recognizes a permit submission and distinguishes typed permits from generic signatures", () => {
    const permit = call("d505accf", addressArg(account), addressArg(operator), numberArg(20), numberArg(60), numberArg(27), numberArg(0), numberArg(0));
    expect(transaction({ data: permit })).toMatchObject({ status: "mismatch", summary: expect.stringContaining("permit"), detail: expect.stringContaining(operator) });
    for (const primaryType of ["Permit", "PermitSingle", "PermitBatchTransferFrom"]) {
      expect(assessClaimOnly(payload("eth_signTypedData_v4", [account, { primaryType, message: { spender: operator } }]))).toMatchObject({ status: "mismatch", summary: expect.stringContaining("labeled as a spending permit") });
    }
    expect(assessClaimOnly(payload("eth_signTypedData_v3", [account, { primaryType: "Claim", message: {} }]))).toMatchObject({ status: "mismatch", summary: expect.stringContaining("structured data") });
    for (const encoded of ["null", "[1]", "invalid", '{"message": null}']) {
      expect(assessClaimOnly(payload("eth_signTypedData", [account, encoded]))?.status).toBe("unknown");
    }
    for (const method of ["personal_sign", "eth_sign"] as const) {
      const res = assessClaimOnly(payload(method, [account, "private message content"]));
      expect(res?.status).toBe("mismatch");
      expect(JSON.stringify(res)).not.toContain("private message content");
    }
  });

  it("keeps batches, opaque claims, truncated ABI and conflicting payloads unverified", () => {
    const approve = call("095ea7b3", addressArg(operator), numberArg(7));
    expect(assessClaimOnly(payload("wallet_sendCalls", [{ calls: [{ to: contract, data: approve }] }]))?.status).toBe("unknown");
    for (const fields of [
      {}, { data: "0x4e71d92d" }, { data: "0x095ea7b3" }, { data: approve + numberArg(0) },
      { data: approve.slice(0, -1) }, { data: approve, input: "0x" }, { data: approve, to: "unverified" },
      { data: call("095ea7b3", max, numberArg(10)) }, { data: approve, input: null },
    ]) expect(transaction(fields as EvmTransactionObjectInput)?.status).toBe("unknown");
    const malformed = payload("eth_sendTransaction");
    malformed.evmRequest!.transactions = [null as unknown as EvmTransactionObjectInput];
    expect(assessClaimOnly(malformed)?.status).toBe("unknown");
  });
});
