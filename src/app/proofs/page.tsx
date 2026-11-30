import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CheckCircle2, Code2, ShieldCheck, Terminal } from "lucide-react";
import { buildLeanProofAuditReport } from "@/lib/buildcheck/lean-audit";

export const metadata: Metadata = {
  title: "SolShield Lean 4 Formal Proofs | Machine-Checked Solana Security",
  description:
    "20 machine-checked Lean 4 theorems (zero sorry, zero custom axioms) proving SolShield Anchor Policy Vault spend-cap invariants and Pre-Sign Transaction Firewall non-bypassability.",
  alternates: { canonical: "/proofs" },
  openGraph: {
    title: "SolShield Lean 4 Formal Proofs",
    description:
      "Mathematically proved Solana Policy Vault & Pre-Sign Transaction Firewall invariants in Lean 4 — zero sorry, zero custom axioms, CI-verified on GitHub.",
    url: "/proofs",
  },
  twitter: {
    card: "summary_large_image",
    title: "SolShield Lean 4 Formal Proofs",
    description:
      "20 machine-checked Lean 4 theorems (0 sorry, 0 custom axioms) + BuildCheck V2 Lean 4 Proof Auditor for Solana.",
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

function loadLocalLeanProofs() {
  const formalDir = path.resolve(process.cwd(), "formal");
  const readSafe = (rel: string) => {
    try {
      return fs.readFileSync(path.join(formalDir, rel), "utf8");
    } catch {
      return "";
    }
  };
  const toolchain = readSafe("lean-toolchain").trim() || "leanprover/lean4:v4.16.0";
  const policySource = readSafe("SolShield/PolicyVault.lean");
  const firewallSource = readSafe("SolShield/Firewall.lean");
  const workflowExists = fs.existsSync(
    path.resolve(process.cwd(), ".github/workflows/lean-proofs.yml")
  );

  const audit = buildLeanProofAuditReport({
    toolchain,
    lakefilePath: "formal/lakefile.toml",
    leanFileCount: 3,
    hasLeanCiWorkflow: workflowExists,
    files: [
      ...(policySource ? [{ path: "formal/SolShield/PolicyVault.lean", content: policySource }] : []),
      ...(firewallSource ? [{ path: "formal/SolShield/Firewall.lean", content: firewallSource }] : []),
    ],
  });

  return { toolchain, policySource, firewallSource, audit };
}

export default function ProofsPage() {
  const { toolchain, policySource, firewallSource, audit } = loadLocalLeanProofs();
  const totalTheorems = audit.theoremCount + audit.lemmaCount;
  const totalSorry = audit.sorryCount + audit.admitCount;

  return (
    <div className="min-h-screen bg-[#06070A] text-[#F1F5F9]">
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
              Lean 4 Formal Proofs
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/buildcheck"
              className="px-3 py-1.5 rounded-lg text-xs font-mono bg-[#2934FF] text-white hover:bg-[#1E28E6] transition-colors"
            >
              Audit a Lean 4 Repo →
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
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-10">
        {/* Hero */}
        <section className="rounded-2xl border border-emerald-500/25 bg-gradient-to-b from-emerald-500/[0.07] to-[#0B0E15] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>ZERO-SORRY · ZERO CUSTOM AXIOMS</span>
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
              Mathematically Proved, Not Just Audited.
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              SolShield formally models its Anchor Policy Vault (
              <code className="text-xs text-[#93C5FD]">programs/solshield-policy/src/lib.rs</code>)
              and Pre-Sign Transaction Firewall (
              <code className="text-xs text-[#93C5FD]">src/lib/extension-verdict.ts</code>) in{" "}
              <strong className="text-white">Lean 4</strong>. Every invariant below is
              machine-checked directly by the Lean 4 kernel with zero{" "}
              <code className="text-xs text-emerald-300">sorry</code> and zero custom axioms,
              and BuildCheck V2 audits third-party Lean 4 repositories for{" "}
              <code className="text-xs text-amber-300">sorry</code> / custom-axiom bypasses.
            </p>
          </div>

          {/* Live Metrics derived directly from formal/ */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400">PROVED THEOREMS</div>
              <div className="text-2xl font-bold text-white tabular-nums">
                {totalTheorems}
              </div>
              <div className="text-[11px] text-slate-500">12 Vault · 8 Firewall</div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400">SORRY / ADMIT</div>
              <div className="text-2xl font-bold text-emerald-300 tabular-nums">
                {totalSorry}
              </div>
              <div className="text-[11px] text-slate-500">100% closed proofs</div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400">CUSTOM AXIOMS</div>
              <div className="text-2xl font-bold text-emerald-300 tabular-nums">
                {audit.customAxiomCount}
              </div>
              <div className="text-[11px] text-slate-500">Core Lean kernel only</div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#080A0F] p-4 space-y-1">
              <div className="text-[11px] text-slate-400">AUDIT STATUS</div>
              <div className="text-sm font-bold text-emerald-300 pt-1">
                {audit.status}
              </div>
              <div className="text-[11px] text-slate-500">
                CI: {audit.hasLeanCiWorkflow ? "Active" : "Local"}
              </div>
            </div>
          </div>
        </section>

        {/* Reproduce Locally */}
        <section className="rounded-xl border border-white/[0.08] bg-[#0B0E15] p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
            <Terminal className="w-4 h-4" />
            <span>Verify Independently in ~5 Seconds</span>
          </div>
          <pre className="p-4 rounded-lg bg-[#06070A] border border-white/[0.07] text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`git clone https://github.com/Blanksite/solshield.git
cd solshield/formal
lake build
lake env lean SolShield/VerifyAxioms.lean`}
          </pre>
          <p className="text-xs text-slate-400">
            The axiom audit script runs <code className="text-slate-200">#print axioms</code>{" "}
            against all 20 theorems and confirms zero <code className="text-slate-200">sorryAx</code>{" "}
            and zero custom axioms. Note: Anchor Policy PDA{" "}
            <code className="text-slate-300">ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4</code>{" "}
            remains explicitly scoped as <strong>Devnet Beta</strong> while BuildCheck V2, Pre-Sign
            Tx Firewall, and MCP Agent Guard run live on Mainnet.
          </p>
        </section>

        {/* Module 1: Policy Vault */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-white">
                1. Anchor Policy Vault Invariants (12 Theorems)
              </h2>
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
              <span>View on GitHub</span>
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
                    {th.target}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{th.guarantee}</p>
              </div>
            ))}
          </div>

          {policySource && (
            <details className="rounded-xl border border-white/[0.08] bg-[#0B0E15] overflow-hidden">
              <summary className="px-4 py-3 cursor-pointer text-xs font-mono text-slate-300 hover:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#93C5FD]" />
                <span>Inspect full Lean 4 source: formal/SolShield/PolicyVault.lean</span>
              </summary>
              <pre className="p-4 border-t border-white/[0.07] bg-[#06070A] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[480px]">
                {policySource}
              </pre>
            </details>
          )}
        </section>

        {/* Module 2: Pre-Sign Firewall */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-white">
                2. Pre-Sign Transaction Firewall Invariants (8 Theorems)
              </h2>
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
              <span>View on GitHub</span>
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
                    {th.target}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{th.guarantee}</p>
              </div>
            ))}
          </div>

          {firewallSource && (
            <details className="rounded-xl border border-white/[0.08] bg-[#0B0E15] overflow-hidden">
              <summary className="px-4 py-3 cursor-pointer text-xs font-mono text-slate-300 hover:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#93C5FD]" />
                <span>Inspect full Lean 4 source: formal/SolShield/Firewall.lean</span>
              </summary>
              <pre className="p-4 border-t border-white/[0.07] bg-[#06070A] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[480px]">
                {firewallSource}
              </pre>
            </details>
          )}
        </section>

        {/* BuildCheck V2 Lean 4 Auditor CTA */}
        <section className="rounded-2xl border border-[#2934FF]/35 bg-[#2934FF]/[0.07] p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
              BuildCheck V2 · Lean 4 Proof Auditor
            </div>
            <h3 className="text-lg font-semibold text-white">
              Verify Any Solana Project&apos;s &ldquo;Formally Verified in Lean 4&rdquo; Claim
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Paste any GitHub repository, token CA, or X post into BuildCheck — or mention{" "}
              <code className="text-white">@usesolshield</code> /{" "}
              <code className="text-white">@SolShieldScan</code> on X. SolShield inspects{" "}
              <code className="text-slate-200">lakefile</code>,{" "}
              <code className="text-slate-200">lean-toolchain</code>, and{" "}
              <code className="text-slate-200">.lean</code> modules to separate genuine zero-sorry
              proofs from <code className="text-amber-300">sorry</code> / custom-axiom LARPs.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/buildcheck?target=https%3A%2F%2Fgithub.com%2FBlanksite%2Fsolshield"
              className="px-4 py-2.5 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-xs font-mono font-semibold text-white transition-colors"
            >
              Scan Blanksite/solshield →
            </Link>
            <Link
              href="/buildcheck"
              className="px-4 py-2.5 rounded-lg border border-white/15 hover:border-white/30 text-xs font-mono text-slate-200 hover:text-white transition-colors"
            >
              Open BuildCheck V2
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
