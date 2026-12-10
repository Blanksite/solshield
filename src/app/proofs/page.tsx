import { WalletLabel } from "@/components/tools/WalletLabel";
import { ToolText } from "@/components/tools/ToolText";
import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CheckCircle2, Code2, ShieldCheck, Terminal } from "lucide-react";
import { buildLeanProofAuditReport } from "@/lib/buildcheck/lean-audit";
import { LeanRepoVerifier } from "@/components/LeanRepoVerifier";
import { LeanShadowSimulator } from "@/components/LeanShadowSimulator";
import ThemeToggleButton from "@/components/ThemeToggleButton";

export const metadata: Metadata = {
  title: "SolShield Lean 4 Formal Proofs, sBPF Binary & Repo Verifier",
  description:
    "30 public Lean 4 theorems (0 sorry, 0 custom axioms, Hygiene v3 audited), a certified 5,000-byte Solana sBPF v3 .so Policy Guard (--certify + Token-2022 TLV custody gate + Agave TxForward soundness) verified across LiteSVM, lean-svm-jit & leansol v0.19.0 (CI Run #48366558257), plus lean-verify & 1-click Lean 4 Repo Verifier.",
  alternates: { canonical: "/proofs" },
  openGraph: {
    title: "SolShield Lean 4 Formal Proofs, Certified sBPF Binary & Repo Verifier",
    description:
      "30 public zero-sorry Lean 4 theorems + certified 5,000 B sBPF v3 .so (Typed DSL, Token-2022 TLV, TxForward chain soundness, --certify, Hygiene v3) + lean-verify reproducible build.",
    url: "/proofs",
  },
  twitter: {
    card: "summary_large_image",
    title: "SolShield Lean 4 Proofs, Certified sBPF Binary & Repo Verifier",
    description:
      "30 public Lean 4 theorems (0 sorry) + certified 5,000 B sBPF v3 .so (--certify, Token-2022 TLV, TxForward chain proofs, Hygiene v3 audited).",
  },
};

interface TheoremCard {
  name: string;
  target: string;
  guarantee: string;
}

const POLICY_THEOREMS: TheoremCard[] = [
  {
    name: "initialize_establishes_valid_and_cap_safe",
    target: "initialize_policy",
    guarantee:
      "Every accepted PDA initialization establishes structural bounds (maxDaily > 0, maxRisk ≤ 100, whitelist ≤ 16) with 0 spent and unlocked state.",
  },
  {
    name: "unauthorized_signer_cannot_execute",
    target: "verify_and_record_execution",
    guarantee:
      "Any signer ≠ policy.owner is unconditionally rejected with UnauthorizedOwner across all inputs.",
  },
  {
    name: "unauthorized_signer_cannot_mutate_lock",
    target: "set_emergency_lock",
    guarantee:
      "Non-owner signers can never toggle or disable the emergency circuit breaker.",
  },
  {
    name: "emergency_lock_blocks_execution",
    target: "verify_and_record_execution",
    guarantee:
      "When emergency_locked = true, every guarded execution unconditionally halts with PolicyEmergencyLocked.",
  },
  {
    name: "emergency_lock_blocks_update",
    target: "update_policy",
    guarantee:
      "Policy limit mutations are impossible while the emergency kill-switch is engaged.",
  },
  {
    name: "unverified_transfer_hook_blocked",
    target: "verify_and_record_execution",
    guarantee:
      "Unknown Token-2022 transfer hooks are unconditionally rejected whenever block_unknown_transfer_hooks is enabled.",
  },
  {
    name: "risk_score_threshold_enforced",
    target: "verify_and_record_execution",
    guarantee:
      "Any execution whose Venice AI risk score exceeds max_allowed_risk_score is rejected.",
  },
  {
    name: "program_whitelist_enforced",
    target: "verify_and_record_execution",
    guarantee:
      "When a program allowlist is configured, non-whitelisted target programs can never pass verification.",
  },
  {
    name: "u64_spend_overflow_rejected",
    target: "verify_and_record_execution",
    guarantee:
      "Checked u64 addition rejects any spend that would wrap past 2^64 - 1 inside a 24h window.",
  },
  {
    name: "daily_spend_cap_and_valid_preserved",
    target: "verify_and_record_execution",
    guarantee:
      "Every accepted execution preserves PolicyValid, enforces spent_today ≤ max_daily_spend, preserves owner & cap, and increments audited_tx_count by +1.",
  },
  {
    name: "whitelist_capacity_never_exceeded",
    target: "manage_whitelist",
    guarantee:
      "Adding or removing target programs preserves PolicyValid and never exceeds MAX_WHITELISTED_PROGRAMS (16).",
  },
  {
    name: "same_window_trace_spend_bounded",
    target: "Multi-step induction (n txs)",
    guarantee:
      "By induction over ANY arbitrary sequence of n accepted executions within a 24h rolling window, cumulative outflow NEVER exceeds max_daily_spend_lamports.",
  },
];

const FIREWALL_THEOREMS: TheoremCard[] = [
  {
    name: "critical_flag_always_blocks",
    target: "buildExtensionVerdict",
    guarantee:
      "Any CRITICAL deterministic threat flag unconditionally produces Decision.block and enforces typed ALLOW confirmation.",
  },
  {
    name: "set_authority_hijack_non_bypassable_by_padding",
    target: "SPL SetAuthority::AccountOwner",
    guarantee:
      "Wrapping an account authority hijack inside arbitrary prefix/suffix decoy instructions can NEVER downgrade Decision.block.",
  },
  {
    name: "authority_change_simulation_always_blocks",
    target: "RPC simulation diff",
    guarantee:
      "Any simulated account authority mutation unconditionally triggers Decision.block.",
  },
  {
    name: "typosquat_domain_always_blocks",
    target: "Domain Guard",
    guarantee:
      "Critical typosquat phishing domains unconditionally block signing even if the transaction payload appears benign.",
  },
  {
    name: "high_risk_score_always_blocks",
    target: "Composite score ≥ 70",
    guarantee:
      "Any composite risk score ≥ 70 unconditionally yields Decision.block.",
  },
  {
    name: "strict_mode_timeout_fail_closed",
    target: "Strict Mode",
    guarantee:
      "Under strictMode = true, server timeout or unreachable backend fails closed with Decision.block.",
  },
  {
    name: "non_strict_timeout_never_safe",
    target: "Fail-safe floor",
    guarantee:
      "Even with strictMode = false, an unverified server timeout can NEVER silently degrade to Decision.safe.",
  },
  {
    name: "firewall_monotonic_under_extra_flags",
    target: "Monotonicity",
    guarantee:
      "Appending additional threat flags can NEVER weaken the resulting firewall decision tier.",
  },
];

const LEAN_SVM_THEOREMS: TheoremCard[] = [
  {
    name: "policy_svm_emergency_lock_blocks_execution",
    target: "verifyExecutionCore",
    guarantee:
      "When emergencyLocked != 0 in SVM account memory, execution unconditionally returns ERR_EMERGENCY_LOCKED (custom 3) with zero memory mutation.",
  },
  {
    name: "policy_svm_unverified_hook_blocked",
    target: "verifyExecutionCore",
    guarantee:
      "When hook protection is active and an unverified Token-2022 transfer hook is flagged, execution returns ERR_UNVERIFIED_HOOK_BLOCKED (custom 4) with unchanged SVM state.",
  },
  {
    name: "policy_svm_risk_exceeds_policy_rejected",
    target: "verifyExecutionCore",
    guarantee:
      "Any Venice AI risk score above maxAllowedRiskScore returns ERR_RISK_EXCEEDS_POLICY (custom 5) without modifying SVM account data.",
  },
  {
    name: "policy_svm_spend_overflow_rejected",
    target: "checkedAdd64",
    guarantee:
      "Any u64 wraparound on spentToday + spendLamports returns Err.arithmeticOverflow and leaves SVM state completely untouched.",
  },
  {
    name: "policy_svm_daily_cap_exceeded_rejected",
    target: "verifyExecutionCore",
    guarantee:
      "Any spend pushing spentToday + spendLamports past maxDailySpendLamports returns ERR_DAILY_SPEND_EXCEEDED (custom 6) with zero mutation.",
  },
  {
    name: "policy_svm_unsigned_rejected",
    target: "PolicyAccs.unpack",
    guarantee:
      "Any transaction where the owner account is not a signer immediately fails with Err.missingRequiredSignature and unchanged SVM memory.",
  },
  {
    name: "policy_svm_verify_exec_spec",
    target: "PolicyState.read",
    guarantee:
      "Pure-record functional spec proving any halting verifyExecutionCore execution enforces all 5 guards without overflow and mutates only spentToday and auditedCount.",
  },
  {
    name: "policy_svm_token2022_rejected_extension_blocked",
    target: "verifyExecutionWithMintTlv",
    guarantee:
      "On-chain Token-2022 TLV custody gate rejects any mint containing PermanentDelegate, TransferHook, NonTransferable, Pausable, or other forbidden custody extensions when blockHooks != 0.",
  },
  {
    name: "policy_svm_op2_chain_sound",
    target: "entrypoint (op=2)",
    guarantee:
      "Full Agave serialized transaction soundness for op=2: requires owner in signers, initialized 64B PolicyState, all 5 guards without overflow, mutates only spentToday & auditedCount via commitTx, and leaves all non-dirty accounts untouched.",
  },
  {
    name: "policy_svm_op3_chain_token2022_rejected",
    target: "entrypoint (op=3)",
    guarantee:
      "Full Agave serialized transaction rejection for op=3: no transaction carrying PermanentDelegate, TransferHook, NonTransferable, Pausable, or other forbidden Token-2022 TLV extensions can halt cleanly when blockHooks != 0.",
  },
];

function loadLocalLeanProofs() {
  const formalDir = path.resolve(process.cwd(), "formal");
  const formalSvmDir = path.resolve(process.cwd(), "formal-svm");
  const readSafe = (dir: string, rel: string) => {
    try {
      return fs.readFileSync(path.join(dir, rel), "utf8");
    } catch {
      return "";
    }
  };
  const toolchain = readSafe(formalDir, "lean-toolchain").trim() || "leanprover/lean4:v4.36.0";
  const policySource = readSafe(formalDir, "SolShield/PolicyVault.lean");
  const firewallSource = readSafe(formalDir, "SolShield/Firewall.lean");
  const svmPolicySource = readSafe(formalSvmDir, "SolShieldSVM/PolicyGuard.lean");
  const workflowExists = fs.existsSync(
    path.resolve(process.cwd(), ".github/workflows/lean-proofs.yml")
  );

  const experimentsDir = path.resolve(process.cwd(), "experiments");
  const aristotleResultPaths = [
    "aristotle-reward/aristotle-result.md",
    "aristotle-policy-vault/aristotle-result.md",
    "aristotle-wallet-incident/aristotle-result.md",
  ];
  const aristotleFiles = aristotleResultPaths
    .map((rel) => ({
      path: `experiments/${rel}`,
      content: readSafe(experimentsDir, rel),
    }))
    .filter((entry) => entry.content.length > 0);

  const audit = buildLeanProofAuditReport({
    toolchain,
    lakefilePath: "formal/lakefile.toml",
    leanFileCount: 5,
    hasLeanCiWorkflow: workflowExists,
    files: [
      ...(policySource ? [{ path: "formal/SolShield/PolicyVault.lean", content: policySource }] : []),
      ...(firewallSource ? [{ path: "formal/SolShield/Firewall.lean", content: firewallSource }] : []),
      ...(svmPolicySource ? [{ path: "formal-svm/SolShieldSVM/PolicyGuard.lean", content: svmPolicySource }] : []),
    ],
    aristotleFiles,
  });

  return { toolchain, policySource, firewallSource, svmPolicySource, audit };
}

export default function ProofsPage() {
  const { toolchain, policySource, firewallSource, svmPolicySource, audit } = loadLocalLeanProofs();
  const totalTheorems = audit.theoremCount + audit.lemmaCount;
  const totalSorry = audit.sorryCount + audit.admitCount;

  return (
    <div className="solshield-subpage min-h-screen bg-[#06070A] text-[#F1F5F9]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#06070A]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>SolShield</span>
            </Link>
            <span className="text-slate-700">/</span>
            <span className="text-xs font-mono text-[#93C5FD] uppercase tracking-wider">
              <ToolText message={"Lean 4 Formal Proofs"} />
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/buildcheck"
              className="px-3 py-1.5 rounded-lg text-xs font-mono bg-[#2934FF] text-white hover:bg-[#1E28E6] transition-colors"
            >
              <ToolText message={"Audit a Lean 4 Repo →"} />
            </Link>
            <a
              href="https://github.com/Blanksite/solshield/tree/main/formal"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-mono border border-white/10 text-slate-300 hover:text-white hover:border-white/20 transition-colors"
            >
              <span>formal/</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <ThemeToggleButton />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-10">
        {/* Hero */}
        <section className="rounded-2xl border border-emerald-500/25 bg-gradient-to-b from-emerald-500/[0.07] to-[#0B0E15] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span><WalletLabel value={"ZERO-SORRY · ZERO CUSTOM AXIOMS"} /></span>
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 text-slate-300">
              {toolchain}
            </span>
            <a
              href="https://github.com/Blanksite/solshield/actions/workflows/lean-proofs.yml"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2934FF]/15 border border-[#2934FF]/35 text-[#93C5FD] hover:text-white transition-colors"
            >
              <span>GitHub Actions CI</span>
              <ArrowUpRight className="w-3 h-3" />
            </a>
          </div>

          <div className="space-y-3 max-w-3xl">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              <ToolText message={"Mathematically Proved, Not Just Audited."} />
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              <ToolText message={"SolShield formally models its Anchor Policy Vault ("} />
              <code className="text-xs text-[#93C5FD]">programs/solshield-policy/src/lib.rs</code><ToolText message={") and Pre-Sign Transaction Firewall ("} />
              <code className="text-xs text-[#93C5FD]">src/lib/extension-verdict.ts</code><ToolText message={") in"} />{" "}
              <strong className="text-white">Lean 4</strong><ToolText message={". Every invariant below is machine-checked directly by the Lean 4 kernel with zero"} />{" "}
              <code className="text-xs text-emerald-300">sorry</code> <ToolText message={"and zero custom axioms, and BuildCheck V2 audits third-party Lean 4 repositories for"} />{" "}
              <code className="text-xs text-amber-300">sorry</code> <ToolText message={"/ custom-axiom bypasses."} />
            </p>
          </div>

          {/* Live Metrics derived directly from formal/ & formal-svm/ */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400"><ToolText message={"PROVED THEOREMS"} /></div>
              <div className="text-2xl font-bold text-white tabular-nums">
                {totalTheorems}
              </div>
              <div className="text-[11px] text-slate-500"><WalletLabel value={"30 explicit + 3 helpers"} /></div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400"><ToolText message={"NATIVE sBPF .SO"} /></div>
              <div className="text-2xl font-bold text-[#93C5FD] tabular-nums">
                5,000 B
              </div>
              <div className="text-[11px] text-slate-500">--certify · Token-2022 TLV</div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400"><ToolText message={"SORRY / AXIOMS"} /></div>
              <div className="text-2xl font-bold text-emerald-300 tabular-nums">
                {totalSorry} / {audit.customAxiomCount}
              </div>
              <div className="text-[11px] text-slate-500"><WalletLabel value={"100% closed kernel proofs"} /></div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400"><ToolText message={"4-VM PARITY"} /></div>
              <div className="text-sm font-bold text-emerald-300 pt-1"><WalletLabel value={"48 / 48 PASS"} /></div>
              <div className="text-[11px] text-slate-500">
                1f8b057 baseline · Hygiene v3
              </div>
            </div>
          </div>
        </section>

        {/* Interactive 1-Click Solana Lean 4 Repo Verifier */}
        <LeanRepoVerifier />

        {/* Interactive Anti-RPC-Spoofing Shadow VM Tester (leansol tx v0.19.0) */}
        <LeanShadowSimulator />

        {/* Native lean-svm sBPF v3 Compilation Receipt */}
        <section className="rounded-2xl border border-[#2934FF]/35 bg-gradient-to-br from-[#2934FF]/[0.09] via-[#0B0E15] to-[#080A0F] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
                <span><WalletLabel value={"aeyakovenko/lean-svm · Native Lean 4 → Solana sBPF v3"} /></span>
              </div>
              <h2 className="text-xl font-semibold text-white">
                <ToolText message={"Zero Model-vs-Code Gap: Executable SolShield Policy Guard (.so)"} />
              </h2>
            </div>
            <a
              href="https://github.com/Blanksite/solshield/tree/main/formal-svm"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#2934FF]/40 bg-[#2934FF]/15 text-xs font-mono text-[#BFD0FF] hover:text-white transition-colors"
            >
              <span>formal-svm/</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-4xl"><WalletLabel value={"In addition to formally verifying our Anchor specification and TypeScript firewall,"} />{" "}
            <code className="text-[#93C5FD]">formal-svm/SolShieldSVM/PolicyGuard.lean</code>{" "}<WalletLabel value={"is an"} />{" "}
            <strong className="text-white"><WalletLabel value={"executable Solana program written directly in Lean 4"} /></strong>{" "}<WalletLabel value={"on top of"} />{" "}<code className="text-slate-200">aeyakovenko/lean-svm</code>{" "}<WalletLabel value={"(pinned at commit"} />{" "}
            <code className="text-slate-200">dbba08b</code><WalletLabel value={"). The exact same code proved below compiles via"} />{" "}<code className="text-emerald-300">--certify</code>{" "}<WalletLabel value={"directly from Lean LCNF IR into a verified"} />{" "}<strong className="text-white"><WalletLabel value={"5,000-byte"} /></strong>{" "}
            Solana sBPF v3 ELF64 <code className="text-emerald-300">.so</code>{" "}<WalletLabel value={"binary with on-chain Token-2022 TLV validation, compile-time Hygiene v3 gate (158 theorems), 32 bytes stack frame, and 0 bytes heap allocation."} /></p>

          <p className="text-xs text-slate-400"><WalletLabel value="Original compiler output" /></p>

          <pre lang="en" className="p-4 rounded-lg bg-[#06070A] border border-white/[0.08] text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">{`[Hygiene & Axiom Audit PASSED] 158 theorems under \`SolShieldSVM.\`: 0 unconstrained existentials, strictly [propext, Classical.choice, Quot.sound].
[lean-svm] Compiled SolShieldSVM.PolicyGuard.entrypoint (sBPF v3)
  instructions : 583 (helpers: 5)
  .text size   : 4664 bytes   |  .rodata size : 0 bytes
  stack frame  : 32 bytes     |  heap alloc   : 0 bytes (zero-allocation)
  ELF .so size : 5000 bytes   |  CPU Version  : sBPF v3 (ELF64 LSB eBPF)
  lower cert   : CERTIFIED (certifyLoweredProg = true)
  opt cert     : CERTIFIED (validateOptProgram = true, 85 verified pass steps)
  refinement   : CERTIFIED (validateProgramRefinement = true, 0 unverified peephole rewrites)
  SHA-256      : 9a0aad59880a17ccce11cf04b577383df4a8c079bf04790a7a4a69821a5f228c`}
          </pre>

          {/* Baseline 4-Way LiteSVM vs lean-svm-jit vs MidTermDev/lean-Solana-client Benchmark Receipt */}
          <div className="rounded-xl border border-emerald-500/25 bg-[#06070A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span><WalletLabel value={"Baseline 4-Way Differential Execution (1f8b057 · 2,008 B): LiteSVM vs lean-svm-jit vs leansol v0.19.0 (48/48 PASS)"} /></span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="https://github.com/Blanksite/solshield/actions/runs/48366558257"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-300 hover:text-white transition-colors"
                >
                  <span><WalletLabel value={"CI Run #48366558257 (5,000 B)"} /></span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
                <a
                  href="https://github.com/Blanksite/solshield/actions/runs/46606072168"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white transition-colors"
                >
                  <span><WalletLabel value={"CI Run #46606072168"} /></span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
                <a
                  href="https://github.com/Blanksite/solshield/blob/main/formal-svm/leansol-diff.mjs"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#93C5FD] hover:text-white transition-colors"
                >
                  <span>leansol-diff.mjs</span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
                <a
                  href="https://github.com/Blanksite/solshield/tree/main/formal-svm/litesvm-tests"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#93C5FD] hover:text-white transition-colors"
                >
                  <span>litesvm-tests/</span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono">
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">InitializePolicy (op=0)</span>
                <span className="text-sm font-bold text-emerald-300 tabular-nums">75 CUs</span>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">SetEmergencyLock (op=1)</span>
                <span className="text-sm font-bold text-emerald-300 tabular-nums">76 CUs</span>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">VerifyAndRecordExec (op=2)</span>
                <span className="text-sm font-bold text-[#93C5FD] tabular-nums">96 CUs</span>
              </div>
            </div>

            {/* 4-Engine Differential Comparison Table (x86_64 CI) */}
            <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#080A0F]">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="border-b border-white/[0.08] text-slate-400 uppercase">
                  <tr>
                    <th className="px-3 py-2"><WalletLabel value={"Solana VM Engine (x86_64 CI)"} /></th>
                    <th className="px-3 py-2 text-right"><WalletLabel value={"Latency / tx"} /></th>
                    <th className="px-3 py-2 text-right"><WalletLabel value={"Parity"} /></th>
                    <th className="px-3 py-2 text-right">CUs (ΔCU)</th>
                    <th className="px-3 py-2 text-right"><WalletLabel value={"Notes"} /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-slate-200">
                  <tr>
                    <td className="px-3 py-2">litesvm 0.18.x (Agave sBPF)</td>
                    <td className="px-3 py-2 text-right tabular-nums">69.54 µs</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300"><WalletLabel value={"12/12 PASS"} /></td>
                    <td className="px-3 py-2 text-right tabular-nums"><WalletLabel value={"75 / 76 / 96 (baseline)"} /></td>
                    <td className="px-3 py-2 text-right text-slate-400">1.00× Rust Agave</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-white font-semibold">lean-svm-jit (Eager x86-64 · rev 7ea4c09)</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300 font-semibold">1.82 µs</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300"><WalletLabel value={"12/12 PASS"} /></td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300">75 / 76 / 96 (0 ΔCU)</td>
                    <td className="px-3 py-2 text-right text-emerald-300 font-bold"><WalletLabel value={"38.30× vs LiteSVM"} /></td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-white font-semibold">lean-svm-jit (OnTheFly Lazy JIT · rev 7ea4c09)</td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#93C5FD] font-semibold">1.79 µs</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300"><WalletLabel value={"12/12 PASS"} /></td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300">75 / 76 / 96 (0 ΔCU)</td>
                    <td className="px-3 py-2 text-right text-[#93C5FD] font-bold"><WalletLabel value={"38.81× vs LiteSVM"} /></td>
                  </tr>
                  <tr className="bg-emerald-500/[0.06]">
                    <td className="px-3 py-2 text-white font-semibold">MidTermDev/lean-Solana-client (leansol tx v0.19.0)</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300 font-semibold">~4.1 ms/cli</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300 font-semibold"><WalletLabel value={"12/12 PASS"} /></td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-300 font-semibold">75 / 76 / 96 (0 ΔCU)</td>
                    <td className="px-3 py-2 text-right text-emerald-300"><WalletLabel value={"Pure Lean 4 VM + Ed25519"} /></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-xs text-slate-400"><WalletLabel value="Original test output" /></p>

            <pre lang="en" className="p-3.5 rounded-lg bg-[#080A0F] border border-white/[0.06] text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">{`[PASS] 01. Strict sBPF v3 ELF64 Header    | .so = 2008 B (SIMD-0178/0189/0377/0500)
[PASS] 02. Invalid Init Bounds Rejected   | Custom(1) risk>100 & Custom(2) cap=0
[PASS] 03. InitializePolicy (op=0)        | CUs =   75 | 64B state initialized
[PASS] 04. Double Init Rejected           | AccountAlreadyInitialized
[PASS] 05. VerifyAndRecordExec #1 (2 SOL) | CUs =   96 | spent=2.0 SOL, count=1
[PASS] 06. VerifyAndRecordExec #2 (3 SOL) | CUs =   96 | spent=5.0 SOL (exact cap), count=2
[PASS] 07. Daily Spend Cap Enforced (+1L) | Custom(6) · state unchanged
[PASS] 08. u64 Overflow Rejected          | ArithmeticOverflow · zero wraparound
[PASS] 09. Venice Risk Ceiling Enforced   | Custom(5) (risk=41 > max=40)
[PASS] 10. Transfer Hook Guard Enforced   | Custom(4) (unverified hook blocked)
[PASS] 11. Emergency Lock / Unlock (op=1) | CUs =   76 /   76 | Custom(3) blocks while locked
[PASS] 12. Auth & Ownership Hardening     | MissingRequiredSignature & IllegalOwner
[DIFF PASS] lean-svm-jit (Eager)          | 12/12 PASS | CUs = 75/76/96 | 0 CU delta · bit-exact 64B state
[DIFF PASS] lean-svm-jit (OnTheFly)       | 12/12 PASS | CUs = 75/76/96 | 0 CU delta · bit-exact 64B state
[DIFF PASS] MidTermDev/lean-Solana-client | 12/12 PASS | CUs = 75/76/96 | 0 CU delta · bit-exact 64B state (leansol tx v0.19.0)
[REPRODUCE] verify/build.sh (lean-verify) | SHA-256 6548d1968a78b87bd57a7902cad9ce0985de16a02789da3b44d49db7125d6ff0 (byte-for-byte match)`}
            </pre>

            {/* Reproducible lean-verify + Shadow Simulator Strip */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-emerald-300 font-semibold uppercase tracking-wider"><WalletLabel value={"OtterSec / Solscan lean-verify Kit"} /></span>
                  <a
                    href="https://github.com/Blanksite/solshield/tree/main/verify"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#93C5FD] hover:text-white"
                  >
                    <span>verify/</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={"Includes"} />{" "}<code className="text-slate-200">verify/Cargo.toml</code> +{" "}
                  <code className="text-slate-200">verify/build.sh</code>{" "}<WalletLabel value={"compatible with"} />{" "}
                  <code className="text-emerald-300">ghcr.io/midtermdev/lean-verify:4.36.0</code>{" "}<WalletLabel value={"(matching SolShield's"} />{" "}<code className="text-slate-200">lean4:v4.36.0</code>{" "}<WalletLabel value={"toolchain) and CI-verified byte-for-byte deterministic"} />{" "}<code className="text-slate-200">.so</code>{" "}<WalletLabel value={"output."} /></p>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#93C5FD] font-semibold uppercase tracking-wider"><WalletLabel value={"Anti-RPC-Spoofing Shadow Simulator"} /></span>
                  <div className="flex items-center gap-2.5">
                    <a
                      href="#shadow-simulator"
                      className="text-emerald-300 hover:text-white font-semibold"
                    ><WalletLabel value={"Try Live UI ↑"} /></a>
                    <a
                      href="/api/simulate-lean"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[#93C5FD] hover:text-white"
                    >
                      <span>API</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={"Linux x86-64 deployments bundle SHA-256 pinned"} />{" "}
                  <code className="text-slate-200">leansol v0.19.0</code>{" "}<WalletLabel value={"to cross-check raw Base64 Solana transactions offline against untrusted RPC"} />{" "}
                  <code className="text-slate-200">simulateTransaction</code>{" "}<WalletLabel value={"responses and flag hidden lamport/owner mutations."} /></p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {LEAN_SVM_THEOREMS.map((th) => (
              <div
                key={th.name}
                className="rounded-xl border border-white/[0.08] bg-[#080A0F]/90 p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code className="text-xs font-semibold text-white break-all">
                      {th.name}
                    </code>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 text-[10px] font-mono text-[#93C5FD] shrink-0">
                    <WalletLabel value={th.target} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={th.guarantee} /></p>
              </div>
            ))}
          </div>

          {svmPolicySource && (
            <details className="rounded-xl border border-white/[0.08] bg-[#080A0F] overflow-hidden">
              <summary className="px-4 py-3 cursor-pointer text-xs font-mono text-slate-300 hover:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#93C5FD]" />
                <span><WalletLabel value={"Inspect executable Lean 4 sBPF source: formal-svm/SolShieldSVM/PolicyGuard.lean"} /></span>
              </summary>
              <pre lang="en" className="p-4 border-t border-white/[0.07] bg-[#06070A] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[480px]">
                {svmPolicySource}
              </pre>
            </details>
          )}
        </section>

        {/* Reproduce Locally */}
        <section className="rounded-xl border border-white/[0.08] bg-[#0B0E15] p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
            <Terminal className="w-4 h-4" />
            <span><WalletLabel value={"Verify Proofs & Compile the sBPF .so Binary Independently"} /></span>
          </div>
          <p className="text-xs text-slate-400"><WalletLabel value="Original shell commands" /></p>
          <pre lang="en" className="p-4 rounded-lg bg-[#06070A] border border-white/[0.07] text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`git clone https://github.com/Blanksite/solshield.git

# 1. Verify all 20 Policy Vault + Pre-Sign Firewall model theorems (~5s)
cd solshield/formal && lake build && lake env lean SolShield/VerifyAxioms.lean

# 2. Verify all 10 executable SVM theorems, Hygiene v3 gate & compile certified 5,000 B Solana sBPF .so via lean-svm
cd ../formal-svm && lake build && lake env lean SolShieldSVM/VerifyAxioms.lean
lake exe build-sbpf build/solshield_policy.so --certify

# 3. Execute all 13 LiteSVM + lean-svm-jit differential tests (incl. op=3 Token-2022 TLV) & CU benchmarks
cd litesvm-tests && cargo run --release

# 4. Run 4th-engine differential suite on MidTermDev/lean-Solana-client (leansol tx v0.19.0)
cd ../.. && node formal-svm/leansol-diff.mjs /path/to/leansol formal-svm/build/solshield_policy.so

# 5. Reproduce byte-for-byte deterministic .so via lean-verify (OtterSec solana-verify)
OUT=/tmp/solshield_policy_verified.so sh verify/build.sh
sha256sum formal-svm/build/solshield_policy.so /tmp/solshield_policy_verified.so`}
          </pre>
          <p className="text-xs text-slate-400"><WalletLabel value={"The axiom audit script runs"} />{" "}<code className="text-slate-200">#print axioms</code>{" "}<WalletLabel value={"against all 30 public theorems (20 model + 10 executable SVM) and confirms zero"} />{" "}
            <code className="text-slate-200">sorryAx</code>{" "}<WalletLabel value={"and zero custom axioms, while"} />{" "}
            <code className="text-slate-200">litesvm 0.18.2</code>{" "}<WalletLabel value={"executes the compiled sBPF v3"} />{" "}
            <code className="text-slate-200">.so</code>{" "}<WalletLabel value={"binary end-to-end on every CI run. Note: Anchor Policy PDA"} />{" "}
            <code className="text-slate-300">ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4</code>{" "}<WalletLabel value={"remains explicitly scoped as"} />{" "}<strong><WalletLabel value={"Devnet Beta"} /></strong>{" "}<WalletLabel value={"while BuildCheck V2, Pre-Sign Tx Firewall, and MCP Agent Guard run live on Mainnet."} /></p>
        </section>

        {/* Module 1: Policy Vault */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-white"><WalletLabel value={"1. Anchor Policy Vault Invariants (12 Theorems)"} /></h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                formal/SolShield/PolicyVault.lean ↔ programs/solshield-policy/src/lib.rs
              </p>
            </div>
            <a
              href="https://github.com/Blanksite/solshield/blob/main/formal/SolShield/PolicyVault.lean"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-[#93C5FD] hover:text-white"
            >
              <span><ToolText message={"View on GitHub"} /></span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {POLICY_THEOREMS.map((th) => (
              <div
                key={th.name}
                className="rounded-xl border border-white/[0.08] bg-[#0B0E15] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code className="text-xs font-semibold text-white break-all">
                      {th.name}
                    </code>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[10px] font-mono text-slate-400 shrink-0">
                    <WalletLabel value={th.target} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={th.guarantee} /></p>
              </div>
            ))}
          </div>

          {policySource && (
            <details className="rounded-xl border border-white/[0.08] bg-[#0B0E15] overflow-hidden">
              <summary className="px-4 py-3 cursor-pointer text-xs font-mono text-slate-300 hover:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#93C5FD]" />
                <span><WalletLabel value={"Inspect full Lean 4 source: formal/SolShield/PolicyVault.lean"} /></span>
              </summary>
              <pre lang="en" className="p-4 border-t border-white/[0.07] bg-[#06070A] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[480px]">
                {policySource}
              </pre>
            </details>
          )}
        </section>

        {/* Module 2: Pre-Sign Firewall */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-white"><WalletLabel value={"2. Pre-Sign Transaction Firewall Invariants (8 Theorems)"} /></h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                formal/SolShield/Firewall.lean ↔ src/lib/extension-verdict.ts
              </p>
            </div>
            <a
              href="https://github.com/Blanksite/solshield/blob/main/formal/SolShield/Firewall.lean"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-[#93C5FD] hover:text-white"
            >
              <span><ToolText message={"View on GitHub"} /></span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {FIREWALL_THEOREMS.map((th) => (
              <div
                key={th.name}
                className="rounded-xl border border-white/[0.08] bg-[#0B0E15] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code className="text-xs font-semibold text-white break-all">
                      {th.name}
                    </code>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[10px] font-mono text-slate-400 shrink-0">
                    <WalletLabel value={th.target} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={th.guarantee} /></p>
              </div>
            ))}
          </div>

          {firewallSource && (
            <details className="rounded-xl border border-white/[0.08] bg-[#0B0E15] overflow-hidden">
              <summary className="px-4 py-3 cursor-pointer text-xs font-mono text-slate-300 hover:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#93C5FD]" />
                <span><WalletLabel value={"Inspect full Lean 4 source: formal/SolShield/Firewall.lean"} /></span>
              </summary>
              <pre lang="en" className="p-4 border-t border-white/[0.07] bg-[#06070A] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[480px]">
                {firewallSource}
              </pre>
            </details>
          )}
        </section>

        {/* Module 3: Harmonic Aristotle Rust Verification */}
        <section id="aristotle" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-white">
                <ToolText message={"3. Rust Decision Kernels Verified with Harmonic Aristotle"} />
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                experiments/aristotle-reward (WASM) · experiments/aristotle-policy-vault · experiments/aristotle-wallet-incident
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-mono text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span><ToolText message={"3/3 MODULES PROVED"} /> · 27/27</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-emerald-500/30 bg-[#0B0E15] p-4 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code>verified_reward</code>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300">
                    <ToolText message={"PROVED · 7/7 PROPERTIES"} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  <WalletLabel value={"Proved in Harmonic Aristotle (71 credits) and compiled to WebAssembly inside BuildCheck farm-reward-receipt.ts. Separates deposits and treasury fees from net wallet payouts across the Kamino 23.045016 USDC receipt and full u64/u128 bounds."} />
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
                <span>experiments/aristotle-reward · 12/12 parity</span>
                <a
                  href="https://aristotle.harmonic.fun/projects/52820b7b-084f-46cf-bd37-321d3516abcc"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#93C5FD] hover:text-white shrink-0"
                >
                  <span><ToolText message={"View on Aristotle"} /></span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-[#0B0E15] p-4 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code>verify_and_record_execution</code>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300">
                    <ToolText message={"PROVED · 9/9 PROPERTIES"} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  <WalletLabel value={"Proved in Harmonic Aristotle (72 credits, 9/9 properties, 0 refuted). Enforces Policy Vault daily cap, 24h rolling window reset (86,400s), emergency lock, risk score, TransferHook, and allowlist gates (including 1 SOL cap / 0.8 SOL spent / 0.3 SOL reject)."} />
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
                <span>experiments/aristotle-policy-vault · 12/12 parity</span>
                <a
                  href="https://aristotle.harmonic.fun/projects/c25cdd84-9836-55a4-a5a3-be43a243b289"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#93C5FD] hover:text-white shrink-0"
                >
                  <span><ToolText message={"View on Aristotle"} /></span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-[#0B0E15] p-4 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code>apply_incident_step</code>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300">
                    <ToolText message={"PROVED · 11/11 PROPERTIES"} />
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  <WalletLabel value={"Proved in Harmonic Aristotle (36 credits, 11/11 properties, 0 refuted). Formally enforces Permission vs. Payment conservation: approvals (10,000 USDC or unlimited) move 0 tokens, and later transfers count only moved tokens (200 USDC)."} />
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
                <span>experiments/aristotle-wallet-incident · 10/10 parity</span>
                <a
                  href="https://aristotle.harmonic.fun/projects/1c2023e9-187d-522f-b7e0-14e6ce05228c"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#93C5FD] hover:text-white shrink-0"
                >
                  <span><ToolText message={"View on Aristotle"} /></span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* BuildCheck V2 Lean 4 Auditor CTA */}
        <section className="rounded-2xl border border-[#2934FF]/35 bg-[#2934FF]/[0.07] p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#93C5FD]"><WalletLabel value={"BuildCheck V2 · Lean 4 Proof Auditor"} /></div>
            <h3 className="text-lg font-semibold text-white"><WalletLabel value={"Verify Any Solana Project's “Formally Verified in Lean 4” Claim"} /></h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed"><WalletLabel value={"Paste any GitHub repository, token CA, or X post into BuildCheck — or mention"} />{" "}
              <code className="text-white">@usesolshield</code> /{" "}
              <code className="text-white">@SolShieldScan</code>{" "}<WalletLabel value={"on X. SolShield inspects"} />{" "}
              <code className="text-slate-200">lakefile</code>,{" "}
              <code className="text-slate-200">lean-toolchain</code><WalletLabel value={", and"} />{" "}
              <code className="text-slate-200">.lean</code>{" "}<WalletLabel value={"modules to separate genuine zero-sorry proofs from"} />{" "}<code className="text-amber-300">sorry</code>{" "}<WalletLabel value={"/ custom-axiom LARPs."} /></p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/buildcheck?target=https%3A%2F%2Fgithub.com%2FBlanksite%2Fsolshield"
              className="px-4 py-2.5 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-xs font-mono font-semibold text-white transition-colors"
            ><WalletLabel value={"Scan Blanksite/solshield →"} /></Link>
            <Link
              href="/buildcheck"
              className="px-4 py-2.5 rounded-lg border border-white/15 hover:border-white/30 text-xs font-mono text-slate-200 hover:text-white transition-colors"
            >
              <ToolText message={"Open BuildCheck V2"} />
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
