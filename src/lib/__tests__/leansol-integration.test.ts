import fs from "node:fs";
import path from "node:path";
import { VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { buildLeanProofAuditReport } from "../buildcheck/lean-audit";
import {
  findLeansolPresetById,
  getLeansolDemoPresets,
  getPolicyGuardDemoPresets,
} from "../leansol-presets";
import {
  compareRpcVsLeansolSimulation,
  decodePolicyGuardEnforcement,
  isSolanaTxSignature,
  parseLeansolTxOutput,
  resolveVerifiedPolicyGuardSoPath,
  validateSandboxAccounts,
} from "../leansol-simulator";
import { resolveTelegramMessageAction } from "../../../worker/tg-client";

describe("LeanClient (leansol) Integration — Parser, Parity, Lean-Audit & Verify Kit", () => {
  it("parses exact leansol tx stdout (CUs, fees, logs, lamport deltas, hex data & owner mutations)", () => {
    const sampleStdout = [
      "transaction  5abc123",
      "             legacy · 1 signature · 3 accounts",
      "fee payer    11111111111111111111111111111111",
      "instruction  0: SoLSh1eld1111111111111111111111111111111111 · 2 accounts · 11 bytes",
      "result       success",
      "fee          5,000 lamports",
      "units        96 of 200,000",
      "log          Program SoLSh1eld1111111111111111111111111111111111 invoke [1]",
      "account      CR46NCpeUabJvTvHPV9nrFDhbymbnzUih4aVL2Db6uTv       10,000,000 →        9,995,000 lamports   (changed)",
      "             data 01020304deadbeef",
      "account      vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg        2,039,280 →                0 lamports   (closed)",
      "             owner Bad1wner111111111111111111111111111111111",
    ].join("\n");

    const parsed = parseLeansolTxOutput(sampleStdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.feeLamports).toBe(5000);
    expect(parsed.computeUnits).toBe(96);
    expect(parsed.computeUnitLimit).toBe(200000);
    expect(parsed.logs).toHaveLength(1);
    expect(parsed.accountDiffs).toHaveLength(2);
    expect(parsed.accountDiffs[0].deltaLamports).toBe(-5000);
    expect(parsed.accountDiffs[0].dataHex).toBe("01020304deadbeef");
    expect(parsed.accountDiffs[1].changeKind).toBe("closed");
    expect(parsed.accountDiffs[1].newOwner).toBe(
      "Bad1wner111111111111111111111111111111111"
    );
  });

  it("flags RPC spoofing discrepancies when public RPC disagrees with leansol VM", () => {
    const leansolFail = parseLeansolTxOutput(
      "result       custom program error: 0x3\nfee          5,000 lamports\nunits        76 of 200,000\n"
    );
    const mismatch = compareRpcVsLeansolSimulation({
      leansol: leansolFail,
      rpcResult: { ok: true, unitsConsumed: 76, err: null },
    });
    expect(mismatch.status).toBe("RPC_DISCREPANCY_WARNING");
    expect(mismatch.warnings[0]).toContain("RPC_SPOOF_OR_DIVERGENCE");

    const leansolOk = parseLeansolTxOutput(
      "result       success\nfee          5,000 lamports\nunits        96 of 200,000\n"
    );
    const match = compareRpcVsLeansolSimulation({
      leansol: leansolOk,
      rpcResult: { ok: true, unitsConsumed: 96, err: null },
    });
    expect(match.status).toBe("VERIFIED_PARITY");
    expect(match.warnings).toHaveLength(0);
  });

  it("credits inline bounds/tactic proofs, custom leanc compiler, and lean-verify config in lean-audit", () => {
    const report = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.36.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 133,
      hasLeanCiWorkflow: true,
      hasCustomLeanCompiler: true,
      hasLeanVerifyConfig: true,
      files: [
        {
          path: "lib/Solana/Jit.lean",
          content: `
            theorem mask_lt (n : Nat) : n % 64 < 64 := by omega
            def readByte (arr : ByteArray) (i : Nat) (h : i < arr.size := by omega) : UInt8 :=
              arr[i]'(by omega)
            def checkA : Bool := by decide
            def checkB : Bool := by decide
            def checkC : Bool := by omega
          `,
        },
      ],
    });
    expect(report.status).toBe("ZERO_SORRY_PROVED");
    expect(report.inlineProofObligationCount).toBeGreaterThanOrEqual(5);
    expect(report.hasCustomLeanCompiler).toBe(true);
    expect(report.hasLeanVerifyConfig).toBe(true);
    expect(report.solanaLinkage).toContain("lean-verify (Solscan)");
    expect(report.solanaLinkage).toContain("Custom leanc Compiler");
  });

  it("ships complete verify/ kit matching ghcr.io/midtermdev/lean-verify:4.36.0 conventions", () => {
    const verifyDir = path.resolve(process.cwd(), "verify");
    const cargoToml = fs.readFileSync(path.join(verifyDir, "Cargo.toml"), "utf8");
    const buildSh = fs.readFileSync(path.join(verifyDir, "build.sh"), "utf8");
    expect(cargoToml).toContain('name = "solshield_policy"');
    expect(cargoToml).toContain('path = "build.sh"');
    expect(buildSh).toContain("lake exe build-sbpf");
  });

  it("generates 3 valid deserializable Solana wire presets and strictly validates sandbox accounts", () => {
    const presets = getLeansolDemoPresets();
    expect(presets).toHaveLength(3);
    for (const preset of presets) {
      const raw = Buffer.from(preset.txBase64, "base64");
      const tx = VersionedTransaction.deserialize(raw);
      expect(tx.message.staticAccountKeys.length).toBeGreaterThanOrEqual(2);
      const validated = validateSandboxAccounts(preset.sandboxAccounts);
      expect(validated.length).toBe(preset.sandboxAccounts.length);
    }

    expect(() =>
      validateSandboxAccounts([
        { address: "INVALID_0OIl", owner: "system", lamports: 1000 },
      ])
    ).toThrow(/Invalid sandbox account/);

    expect(
      isSolanaTxSignature(
        "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijk"
      )
    ).toBe(true);
    expect(isSolanaTxSignature(presets[0].txBase64)).toBe(false);

    const parsedHijack = parseLeansolTxOutput(
      [
        "result       success",
        "fee          5,000 lamports",
        "units        150 of 200,000",
        "account      vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg   1,000,000,000 →   999,995,000 lamports   (changed)",
        "             owner Bad1wner111111111111111111111111111111111",
      ].join("\n")
    );
    const sandboxAlert = compareRpcVsLeansolSimulation({
      leansol: parsedHijack,
      rpcResult: null,
      sandboxMode: true,
    });
    expect(sandboxAlert.status).toBe("SANDBOX_SECURITY_ALERT");
    expect(sandboxAlert.warnings[0]).toContain("CRITICAL:");
  });

  it("verifies committed 5,000 B certified solshield_policy.so SHA-256, 6 Policy Guard presets (incl. op=3 Token-2022 TLV), theorem decoder & TG /sim parser", () => {
    const soPath = resolveVerifiedPolicyGuardSoPath();
    expect(soPath).toBeTruthy();

    const policyPresets = getPolicyGuardDemoPresets();
    expect(policyPresets).toHaveLength(6);
    for (const p of policyPresets) {
      expect(p.usePolicyGuardProgram).toBe(true);
      const raw = Buffer.from(p.txBase64, "base64");
      const tx = VersionedTransaction.deserialize(raw);
      const isTlv = p.id.endsWith("-token2022-tlv");
      expect(tx.message.staticAccountKeys.length).toBeGreaterThanOrEqual(isTlv ? 4 : 3);
      const validated = validateSandboxAccounts(p.sandboxAccounts);
      expect(validated).toHaveLength(isTlv ? 3 : 2);
      expect(validated[1].dataHex).toHaveLength(128); // exact 64B Policy state
      if (isTlv) {
        expect(validated[2].owner).toBe("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
        expect((validated[2].dataHex ?? "").length).toBeGreaterThanOrEqual(332);
      }
    }
    expect(findLeansolPresetById("policy-block-risk")?.id).toBe("policy-block-risk");
    expect(findLeansolPresetById("policy-allow-token2022-tlv")?.id).toBe("policy-allow-token2022-tlv");
    expect(findLeansolPresetById("policy-block-token2022-tlv")?.id).toBe("policy-block-token2022-tlv");

    const parsedRiskErr = parseLeansolTxOutput(
      "result       InstructionError(0, Custom(5))\nfee          5,000 lamports\nunits        82 of 200,000\n"
    );
    const decoded = decodePolicyGuardEnforcement(parsedRiskErr);
    expect(decoded.outcome).toBe("BLOCKED_BY_PROVED_INVARIANT");
    expect(decoded.errorCode).toBe(5);
    expect(decoded.errorName).toBe("ERR_RISK_EXCEEDS_POLICY");
    expect(decoded.provedTheorem).toBe("policy_svm_risk_exceeds_policy_rejected");

    const parsedTlvErr = parseLeansolTxOutput(
      "result       InstructionError(0, InvalidAccountData)\nfee          5,000 lamports\nunits        140 of 200,000\n"
    );
    const decodedTlv = decodePolicyGuardEnforcement(parsedTlvErr);
    expect(decodedTlv.outcome).toBe("BLOCKED_BY_PROVED_INVARIANT");
    expect(decodedTlv.errorCode).toBeNull();
    expect(decodedTlv.provedTheorem).toBe("policy_svm_op3_chain_token2022_rejected");

    const tgSim = resolveTelegramMessageAction(
      {
        message_id: 1,
        date: 1,
        chat: { id: 1, type: "private" },
        text: "/sim policy-block-risk",
      },
      "SolShieldBot"
    );
    expect(tgSim).toEqual({
      kind: "sim_lean",
      input: "policy-block-risk",
      cluster: "mainnet-beta",
    });
  });
});
