import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeLeanSource,
  buildLeanProofAuditReport,
  shouldProbeGitHubForLean,
  stripLeanCommentsAndStrings,
} from "../src/lib/buildcheck/lean-audit";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import { extractClaimsReceiptsLedger } from "../src/lib/buildcheck/claims-receipts";
import { buildReportChatContext } from "../src/lib/buildcheck/chat-context";
import type { BuildCheckReport, GitHubForensicReport } from "../src/lib/buildcheck/types";

describe("Lean 4 Proof Auditor (BuildCheck V2)", () => {
  it("strips line comments, nested block comments, and string literals without false positives", () => {
    const src = `
      /- Zero sorry and zero axiom inside nested /- sorry admit -/ comment -/
      -- sorry axiom unsafe
      def msg : String := "zero sorry and no axiom here"
      theorem ok_proof : 1 + 1 = 2 := rfl
    `;
    const clean = stripLeanCommentsAndStrings(src);
    expect(clean).not.toContain("sorry");
    expect(clean).not.toContain("axiom");
    const { audit } = analyzeLeanSource("SolShield/Sample.lean", src);
    expect(audit.theoremCount).toBe(1);
    expect(audit.sorryCount).toBe(0);
    expect(audit.admitCount).toBe(0);
    expect(audit.customAxiomCount).toBe(0);
  });

  it("detects sorry/admit placeholders as INCOMPLETE_PROOFS", () => {
    const report = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.16.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: false,
      files: [
        {
          path: "Proofs/Vault.lean",
          content: `
            theorem vault_never_drains : True := by
              sorry
          `,
        },
      ],
    });
    expect(report.detected).toBe(true);
    expect(report.status).toBe("INCOMPLETE_PROOFS");
    expect(report.sorryCount).toBe(1);
    expect(report.theoremCount).toBe(1);
  });

  it("detects custom axioms as CUSTOM_AXIOM_BYPASS", () => {
    const report = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.16.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: false,
      files: [
        {
          path: "Proofs/Fake.lean",
          content: `
            axiom trust_me_bro : False
            theorem anything : 1 = 2 := False.elim trust_me_bro
          `,
        },
      ],
    });
    expect(report.status).toBe("CUSTOM_AXIOM_BYPASS");
    expect(report.customAxiomCount).toBe(1);
  });

  it("verifies SolShield's own formal & formal-svm Lean 4 modules as ZERO_SORRY_PROVED with 26+ theorems", () => {
    const formalDir = path.resolve(process.cwd(), "formal");
    const formalSvmDir = path.resolve(process.cwd(), "formal-svm");
    const policySrc = fs.readFileSync(
      path.join(formalDir, "SolShield", "PolicyVault.lean"),
      "utf8"
    );
    const firewallSrc = fs.readFileSync(
      path.join(formalDir, "SolShield", "Firewall.lean"),
      "utf8"
    );
    const svmPolicySrc = fs.readFileSync(
      path.join(formalSvmDir, "SolShieldSVM", "PolicyGuard.lean"),
      "utf8"
    );
    const toolchain = fs.readFileSync(path.join(formalDir, "lean-toolchain"), "utf8").trim();

    const audit = buildLeanProofAuditReport({
      toolchain,
      lakefilePath: "formal/lakefile.toml",
      leanFileCount: 5,
      hasLeanCiWorkflow: true,
      files: [
        { path: "formal/SolShield/PolicyVault.lean", content: policySrc },
        { path: "formal/SolShield/Firewall.lean", content: firewallSrc },
        { path: "formal-svm/SolShieldSVM/PolicyGuard.lean", content: svmPolicySrc },
      ],
    });

    expect(audit.detected).toBe(true);
    expect(audit.status).toBe("ZERO_SORRY_PROVED");
    expect(audit.sorryCount).toBe(0);
    expect(audit.admitCount).toBe(0);
    expect(audit.customAxiomCount).toBe(0);
    expect(audit.theoremCount).toBeGreaterThanOrEqual(26);
    expect(audit.solanaLinkage).toContain("Solana Anchor / PDA");
    expect(audit.solanaLinkage).toContain("Pre-Sign Firewall");
    expect(audit.solanaLinkage).toContain("lean-svm / sBPF");
  });

  it("probes repos with formal/ folder, Lean language, or Lean 4 description", () => {
    expect(shouldProbeGitHubForLean(["src", "formal", "package.json"], ["TypeScript"])).toBe(true);
    expect(shouldProbeGitHubForLean(["src", "README.md"], ["Lean", "Rust"])).toBe(true);
    expect(shouldProbeGitHubForLean(["src", "README.md"], ["TypeScript"], "Regular web app")).toBe(
      false
    );
  });

  it("flags contradicted Lean 4 marketing claims when repo contains sorry or no proofs", () => {
    const fakeGithub: GitHubForensicReport = {
      queried: true,
      exists: true,
      fullName: "larp/fake-lean-dex",
      url: "https://github.com/larp/fake-lean-dex",
      description: "Formally verified in Lean 4",
      stars: 12,
      forks: 1,
      openIssues: 0,
      isFork: false,
      forkParent: null,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-11-29T00:00:00Z",
      ageDays: 60,
      ownerAccountAgeDays: 400,
      recentCommitCount: 14,
      uniqueAuthorCount: 2,
      burstCommitRatio: 0.2,
      topLanguages: ["Lean", "Rust"],
      topLevelFiles: ["lakefile.toml", "src", "README.md"],
      hasTestsOrCi: true,
      hasPackageManifest: true,
      leanAudit: buildLeanProofAuditReport({
        toolchain: "leanprover/lean4:v4.16.0",
        lakefilePath: "lakefile.toml",
        leanFileCount: 1,
        hasLeanCiWorkflow: false,
        files: [
          {
            path: "Main.lean",
            content: "theorem safe : True := by sorry",
          },
        ],
      }),
      signals: [
        {
          code: "LEAN4_SORRY_DETECTED",
          severity: "WARNING",
          message: "Lean 4 proofs are incomplete: found 1 sorry/admit placeholder(s).",
        },
      ],
    };

    const result = buildDeterministicBuildCheck({
      id: "bc_lean_test",
      createdAt: "2026-11-30T00:00:00Z",
      elapsedMs: 1200,
      target: {
        rawInput: "https://github.com/larp/fake-lean-dex",
        kind: "github_repo",
        githubOwnerRepo: "larp/fake-lean-dex",
      },
      browser: {
        mode: "http-fallback",
        executableLabel: "test",
        stops: [
          {
            url: "https://fake-lean-dex.xyz",
            title: "Fake Lean DEX — 100% Formally Verified in Lean 4",
            stepLabel: "Landing",
            screenshotBase64: "",
            textExcerpt: "Our Solana AMM is formally verified in Lean 4 with zero-sorry proofs.",
            outboundGithub: ["larp/fake-lean-dex"],
            outboundX: [],
            outboundSolanaAddresses: [],
            networkHosts: [],
            xhrCount: 0,
            loadTimeMs: 100,
            hasPlaceholderCopy: false,
          },
        ],
        discoveredGithubRepos: ["larp/fake-lean-dex"],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: ["https://fake-lean-dex.xyz"],
        totalXhrObserved: 0,
        notes: [],
      },
      github: fakeGithub,
      chain: null,
      domain: null,
      xPost: null,
    });

    expect(
      result.claimsVsProof.some(
        (r) => r.claim === "Lean 4 formal verification claim" && r.status === "CONTRADICTED"
      )
    ).toBe(true);

    const fullReport: BuildCheckReport = {
      ...result,
      modelsUsed: ["deterministic"],
      visionSummary: null,
      inferenceMode: "deterministic-fallback",
    };

    const ledger = extractClaimsReceiptsLedger(fullReport);
    expect(
      ledger.items.some(
        (item) =>
          item.category === "security_audit" &&
          item.claim.includes("Lean 4") &&
          item.status === "CONTRADICTED"
      )
    ).toBe(true);

    const legacyLedger = extractClaimsReceiptsLedger({
      ...fullReport,
      evidenceVersion: undefined,
      claimsVsProof: [],
    });
    expect(legacyLedger.items.some((item) => item.id === "claim-lean4-proofs")).toBe(true);

    const chatCtx = buildReportChatContext(fullReport);
    expect(chatCtx).toContain("LEAN4_AUDIT: status=INCOMPLETE_PROOFS");
  });

  it("rejects trivial ': True' LARP theorems and flags native_decide/bv_decide/decide +kernel while rewarding Hygiene v3 + Typed DSL + --certify", () => {
    const larpReport = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.36.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: false,
      files: [
        {
          path: "Proofs/Larp.lean",
          content: `
            theorem vault_never_drains : True := trivial
            theorem user_funds_safe : ∃ x : Nat, True := ⟨0, trivial⟩
          `,
        },
      ],
    });
    expect(larpReport.status).toBe("SCAFFOLD_ONLY");
    expect(larpReport.trivialTheoremCount).toBe(2);
    expect(larpReport.hygieneWarnings?.length).toBeGreaterThan(0);

    const bypassTacticReport = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.36.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: true,
      files: [
        {
          path: "Proofs/Tactics.lean",
          content: `
            theorem real_arith : 2 + 2 = 4 := by native_decide
            theorem bv_check (x : UInt64) : x = x := by bv_decide
            theorem dispatch_ok : 1 < 2 := by decide +kernel
          `,
        },
      ],
    });
    expect(bypassTacticReport.nativeDecideCount).toBe(1);
    expect(bypassTacticReport.bvDecideCount).toBe(1);
    expect(bypassTacticReport.decideKernelCount).toBe(1);
    expect(bypassTacticReport.hygieneWarnings).toHaveLength(3);

    const cleanTypedReport = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.36.0",
      lakefilePath: "lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: true,
      hasCertifyPipeline: true,
      files: [
        {
          path: "SolShieldSVM/PolicyGuard.lean",
          content: `
            import LeanSVM.Verify
            import LeanSVM.Verify.Hygiene
            svm_struct PolicyState where
              | maxDaily : u64 @ 32
            svm_accounts PolicyAccs where
              | owner : signer
            theorem cap_safe : 1 + 1 = 2 := by omega
            #eval Hygiene.auditNamespace "SolShieldSVM."
          `,
        },
      ],
    });
    expect(cleanTypedReport.status).toBe("ZERO_SORRY_PROVED");
    expect(cleanTypedReport.usesTypedDsl).toBe(true);
    expect(cleanTypedReport.hasHygieneAudit).toBe(true);
    expect(cleanTypedReport.hasCertifyPipeline).toBe(true);
    expect(cleanTypedReport.hygieneWarnings).toEqual([]);
    expect(cleanTypedReport.solanaLinkage).toContain("Typed DSL (svm_struct)");
    expect(cleanTypedReport.solanaLinkage).toContain("Hygiene Gate v3");
    expect(cleanTypedReport.solanaLinkage).toContain("Certified ELF (--certify)");
  });

  it("verifies SolShield's 3 Harmonic Aristotle Rust reports (27/27 proved) and rejects spoofed or refuted reports", () => {
    const expDir = path.resolve(process.cwd(), "experiments");
    const realAristotleFiles = [
      "aristotle-reward/aristotle-result.md",
      "aristotle-policy-vault/aristotle-result.md",
      "aristotle-wallet-incident/aristotle-result.md",
    ].map((rel) => ({
      path: `experiments/${rel}`,
      content: fs.readFileSync(path.join(expDir, rel), "utf8"),
    }));

    const fullReport = buildLeanProofAuditReport({
      toolchain: "leanprover/lean4:v4.36.0",
      lakefilePath: "formal/lakefile.toml",
      leanFileCount: 1,
      hasLeanCiWorkflow: true,
      files: [
        {
          path: "formal/SolShield/PolicyVault.lean",
          content: "theorem cap_safe : 1 + 1 = 2 := by omega",
        },
      ],
      aristotleFiles: realAristotleFiles,
    });

    expect(fullReport.aristotleAudit).toBeTruthy();
    expect(fullReport.aristotleAudit?.verified).toBe(true);
    expect(fullReport.aristotleAudit?.moduleCount).toBe(3);
    expect(fullReport.aristotleAudit?.verifiedModuleCount).toBe(3);
    expect(fullReport.aristotleAudit?.totalProvedProperties).toBe(27);
    expect(fullReport.aristotleAudit?.totalRefutedProperties).toBe(0);
    expect(fullReport.solanaLinkage).toContain("Harmonic Aristotle Verified");
    expect(fullReport.summary).toContain("Harmonic Aristotle 3/3 (27 properties proved)");

    // Anti-spoofing: a report without a real Aristotle project UUID link is ignored
    const spoofed = buildLeanProofAuditReport({
      toolchain: null,
      lakefilePath: null,
      leanFileCount: 0,
      hasLeanCiWorkflow: false,
      files: [],
      aristotleFiles: [
        {
          path: "experiments/fake/aristotle-result.md",
          content: "# Verified! **99 Proved** and **0 Refuted** (no link)",
        },
      ],
    });
    expect(spoofed.detected).toBe(false);
    expect(spoofed.aristotleAudit).toBeNull();

    // Refuted property must never earn a verified badge
    const refuted = buildLeanProofAuditReport({
      toolchain: null,
      lakefilePath: null,
      leanFileCount: 0,
      hasLeanCiWorkflow: false,
      files: [],
      aristotleFiles: [
        {
          path: "experiments/broken/aristotle-result.md",
          content: [
            "[Project](https://aristotle.harmonic.fun/projects/11111111-2222-3333-4444-555555555555)",
            "Recorded **4 Proved** and **1 Refuted**.",
            "| Property | Status |",
            "| --- | --- |",
            "| p1 | Proved |",
            "| p2 | Refuted |",
          ].join("\n"),
        },
      ],
    });
    expect(refuted.detected).toBe(true);
    expect(refuted.status).toBe("INCOMPLETE_PROOFS");
    expect(refuted.aristotleAudit?.verified).toBe(false);
    expect(refuted.aristotleAudit?.totalRefutedProperties).toBe(1);
  });
});
