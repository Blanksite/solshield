"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";


import { WalletLabel, useWalletLabel } from "@/components/tools/WalletLabel";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Loader2,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { VerifyLeanRepoPayload } from "@/lib/buildcheck/lean-audit";

const PRESET_REPOS = [
  { repo: "Blanksite/solshield", label: "SolShield", tag: "Policy + Firewall + sBPF" },
  { repo: "MidTermDev/lean-Solana-client", label: "Lean Client", tag: "MidTermDev · Validator + JIT" },
  { repo: "aeyakovenko/lean-svm", label: "lean-svm", tag: "Toly · sBPF Compiler" },
  { repo: "aeyakovenko/lean-svm-jit", label: "lean-svm-jit", tag: "Toly · x86-64 JIT" },
  { repo: "solana-foundation/leanprover-solanalib", label: "solanalib", tag: "Solana Foundation" },
] as const;

function statusMeta(status: VerifyLeanRepoPayload["leanAudit"]["status"]) {
  switch (status) {
    case "ZERO_SORRY_PROVED":
      return {
        label: "ZERO-SORRY PROVED",
        badgeClass: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
        accentHex: "#34D399",
        icon: "ok" as const,
      };
    case "CUSTOM_AXIOM_BYPASS":
      return {
        label: "CUSTOM AXIOM BYPASS",
        badgeClass: "bg-rose-500/15 border-rose-500/45 text-rose-300",
        accentHex: "#FB7185",
        icon: "crit" as const,
      };
    case "INCOMPLETE_PROOFS":
      return {
        label: "INCOMPLETE PROOFS (SORRY)",
        badgeClass: "bg-amber-500/15 border-amber-500/45 text-amber-300",
        accentHex: "#FBBF24",
        icon: "warn" as const,
      };
    case "SCAFFOLD_ONLY":
      return {
        label: "SCAFFOLD ONLY (0 THEOREMS)",
        badgeClass: "bg-amber-500/15 border-amber-500/40 text-amber-300",
        accentHex: "#FBBF24",
        icon: "warn" as const,
      };
    default:
      return {
        label: "NO LEAN 4 PROOFS FOUND",
        badgeClass: "bg-white/[0.06] border-white/15 text-slate-300",
        accentHex: "#94A3B8",
        icon: "none" as const,
      };
  }
}

function buildXShareUrl(result: VerifyLeanRepoPayload): string {
  const { repo, leanAudit } = result;
  const totalThm = leanAudit.theoremCount + leanAudit.lemmaCount;
  const totalSorry = leanAudit.sorryCount + leanAudit.admitCount;
  const meta = statusMeta(leanAudit.status);
  const aristotleSuffix = leanAudit.aristotleAudit?.verified
    ? ` · Harmonic Aristotle ${leanAudit.aristotleAudit.verifiedModuleCount}/${leanAudit.aristotleAudit.moduleCount} (${leanAudit.aristotleAudit.totalProvedProperties} proved)`
    : "";
  const verdictLine = leanAudit.detected
    ? `${meta.label} · ${totalThm} proved theorems · ${totalSorry} sorry/admit · ${leanAudit.customAxiomCount} custom axioms${aristotleSuffix}${leanAudit.toolchain ? ` (${leanAudit.toolchain})` : ""}`
    : "No Lean 4 toolchain, lakefile, or .lean proof files detected in this public repo.";
  const shareUrl = `https://sol-shield.xyz/proofs?repo=${encodeURIComponent(repo.fullName)}`;
  const text = `Lean 4 Proof Audit for ${repo.fullName} via @usesolshield BuildCheck V2:\n\n${verdictLine}\n\nVerify any Solana Lean 4 repo in 1 click:\n${shareUrl}`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

function downloadReceiptPng(result: VerifyLeanRepoPayload) {
  const { repo, leanAudit } = result;
  const meta = statusMeta(leanAudit.status);
  const totalThm = leanAudit.theoremCount + leanAudit.lemmaCount;
  const totalSorry = leanAudit.sorryCount + leanAudit.admitCount;

  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 1200, 675);
  bg.addColorStop(0, "#070B14");
  bg.addColorStop(1, "#05070C");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 675);

  // Subtle glow & border
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 1160, 635);

  // Header
  ctx.fillStyle = "#93C5FD";
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("SOLSHIELD® BUILDCHECK V2 · LEAN 4 PROOF VERIFIER RECEIPT", 56, 76);

  // Status pill
  ctx.fillStyle = meta.accentHex;
  ctx.font = "800 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`● ${meta.label}`, 56, 122);

  // Repo title
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 44px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(repo.fullName.slice(0, 42), 56, 186);

  // Summary line (wrapped)
  ctx.fillStyle = "#CBD5E1";
  ctx.font = "400 20px system-ui, -apple-system, Segoe UI, sans-serif";
  const words = leanAudit.summary.split(/\s+/);
  let line = "";
  let y = 232;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 1080) {
      ctx.fillText(line, 56, y);
      line = w;
      y += 30;
      if (y > 292) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 292) ctx.fillText(line, 56, y);

  // 4 Metric cards
  const cards = [
    { k: "PROVED THEOREMS", v: String(totalThm), c: "#FFFFFF" },
    { k: "SORRY / ADMIT", v: String(totalSorry), c: totalSorry === 0 ? "#34D399" : "#FBBF24" },
    { k: "CUSTOM AXIOMS", v: String(leanAudit.customAxiomCount), c: leanAudit.customAxiomCount === 0 ? "#34D399" : "#FB7185" },
    { k: "LEAN CI WORKFLOW", v: leanAudit.hasLeanCiWorkflow ? "ACTIVE" : "NOT FOUND", c: leanAudit.hasLeanCiWorkflow ? "#34D399" : "#94A3B8" },
  ];
  cards.forEach((card, i) => {
    const x = 56 + i * 276;
    const cy = 330;
    ctx.fillStyle = "#0B101D";
    ctx.fillRect(x, cy, 256, 128);
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, cy, 256, 128);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(card.k, x + 20, cy + 38);
    ctx.fillStyle = card.c;
    ctx.font = "800 36px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(card.v, x + 20, cy + 94);
  });

  // Toolchain & Solana linkage
  ctx.fillStyle = "#94A3B8";
  ctx.font = "600 16px ui-monospace, SFMono-Regular, Menlo, monospace";
  const aristotlePngSuffix = leanAudit.aristotleAudit?.verified
    ? `   |   Aristotle: ${leanAudit.aristotleAudit.verifiedModuleCount}/${leanAudit.aristotleAudit.moduleCount} (${leanAudit.aristotleAudit.totalProvedProperties} proved)`
    : "";
  const toolchainText = `Toolchain: ${leanAudit.toolchain || "unspecified"}   |   Files: ${leanAudit.inspectedFileCount}/${leanAudit.leanFileCount}${aristotlePngSuffix}   |   Stars: ${repo.stars}`;
  ctx.fillText(toolchainText.slice(0, 96), 56, 514);

  const linkageText =
    leanAudit.solanaLinkage.length > 0
      ? `Solana Linkage: ${leanAudit.solanaLinkage.join(" · ")}`
      : "Solana Linkage: General Lean 4 / non-Solana proof suite";
  ctx.fillStyle = "#93C5FD";
  ctx.fillText(linkageText.slice(0, 96), 56, 548);

  // Footer
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.moveTo(56, 586);
  ctx.lineTo(1144, 586);
  ctx.stroke();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 17px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("sol-shield.xyz/proofs  ·  sol-shield.xyz/buildcheck", 56, 624);
  ctx.fillStyle = "#6EE7B7";
  ctx.fillText("@usesolshield · @SolShieldScan", 830, 624);

  const link = document.createElement("a");
  link.download = `solshield-lean4-${repo.fullName.replace(/[^a-z0-9_-]/gi, "-").toLowerCase()}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export function LeanRepoVerifier() {
  const locale = useOptionalSiteLanguage()?.lang ?? "en";

  const walletLabel = useWalletLabel();
  const [input, setInput] = useState("Blanksite/solshield");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyLeanRepoPayload | null>(null);

  const runVerify = useCallback(async (repoTarget: string) => {
    const clean = repoTarget.trim();
    if (!clean) return;
    setInput(clean);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/proofs/verify-repo?repo=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as VerifyLeanRepoPayload | { ok: false; error?: string };
      if (!res.ok || !data.ok) {
        setResult(null);
        setError(("error" in data && data.error) || `Verification failed (HTTP ${res.status}).`);
        return;
      }
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Network error while checking repository.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialRepo = params.get("repo");
    if (initialRepo && initialRepo.trim()) {
      void runVerify(initialRepo.trim());
    }
  }, [runVerify]);

  const meta = result ? statusMeta(result.leanAudit.status) : null;

  return (
    <section
      id="lean-verifier"
      className="rounded-2xl border border-[#2934FF]/40 bg-gradient-to-b from-[#2934FF]/[0.08] via-[#0B0E15] to-[#080A0F] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#93C5FD]">
            <Search className="w-3.5 h-3.5" />
            <span><WalletLabel value={"1-Click Solana Lean 4 Repo Verifier · Live Anti-LARP Check"} /></span>
          </div>
          <h2 className="text-xl font-semibold text-white"><WalletLabel value={"Verify Any Public GitHub Repo's Lean 4 Proofs Right Now"} /></h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl"><WalletLabel value={"Paste any public GitHub repo (or pick a Solana formal verification preset below). SolShield inspects"} />{" "}<code className="text-slate-200">lakefile</code>,{" "}
            <code className="text-slate-200">lean-toolchain</code><WalletLabel value={", CI workflows, and"} />{" "}
            <code className="text-slate-200">.lean</code>{" "}<WalletLabel value={"modules to verify zero-sorry proofs vs"} />{" "}
            <code className="text-amber-300">sorry</code>{" "}<WalletLabel value={"/ custom"} />{" "}
            <code className="text-rose-300">axiom</code>{" "}<WalletLabel value={"shortcuts — then generates a shareable receipt card."} /></p>
        </div>
      </div>

      {/* 1-Click Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 mr-1"><WalletLabel value={"1-Click Presets:"} /></span>
        {PRESET_REPOS.map((preset) => (
          <button
            key={preset.repo}
            type="button"
            disabled={loading}
            onClick={() => void runVerify(preset.repo)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#080A0F] hover:border-[#2934FF]/60 hover:bg-[#2934FF]/15 text-xs font-mono text-slate-200 transition-colors disabled:opacity-50"
          >
            <span className="font-semibold text-white"><WalletLabel value={preset.label} /></span>
            <span className="text-[10px] text-slate-400 hidden sm:inline">· <WalletLabel value={preset.tag} /></span>
          </button>
        ))}
      </div>

      {/* Input form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runVerify(input);
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={walletLabel("owner/repo or https://github.com/aeyakovenko/lean-svm")}
          aria-label={walletLabel("GitHub repository URL or owner/repo")}
          className="flex-1 rounded-xl border border-white/12 bg-[#06070A] px-4 py-2.5 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#2934FF]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2934FF] hover:bg-[#1E28E6] disabled:opacity-50 text-xs font-mono font-semibold text-white transition-colors shrink-0"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span><WalletLabel value={"Auditing Repo..."} /></span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4" />
              <span><WalletLabel value={"Verify Lean 4 Proofs"} /></span>
            </>
          )}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-mono text-rose-200">
          <WalletLabel value={error} />
        </div>
      )}

      {/* Result Receipt Card */}
      {result && meta && (
        <div className="rounded-xl border border-white/12 bg-[#06070A] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono font-semibold ${meta.badgeClass}`}
                >
                  {meta.icon === "ok" && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {meta.icon === "warn" && <AlertTriangle className="w-3.5 h-3.5" />}
                  {meta.icon === "crit" && <ShieldAlert className="w-3.5 h-3.5" />}
                  <span><WalletLabel value={meta.label} /></span>
                </span>
                {result.leanAudit.toolchain && (
                  <span className="px-2.5 py-1 rounded-full border border-white/10 bg-white/[0.04] text-[11px] font-mono text-slate-300">
                    {result.leanAudit.toolchain}
                  </span>
                )}
                {result.leanAudit.hasLeanVerifyConfig && (
                  <span className="px-2.5 py-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-[11px] font-mono text-emerald-300"><WalletLabel value={"lean-verify Reproducible"} /></span>
                )}
                {result.leanAudit.hasCertifyPipeline && (
                  <span className="px-2.5 py-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-[11px] font-mono text-emerald-300"><WalletLabel value={"--certify Verified ELF"} /></span>
                )}
                {result.leanAudit.usesTypedDsl && (
                  <span className="px-2.5 py-1 rounded-full border border-[#93C5FD]/35 bg-[#2934FF]/15 text-[11px] font-mono text-[#93C5FD]"><WalletLabel value={"Typed DSL"} /></span>
                )}
                {result.leanAudit.hasHygieneAudit && (
                  <span className="px-2.5 py-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-[11px] font-mono text-emerald-300"><WalletLabel value={"Hygiene Gate v3"} /></span>
                )}
                {result.leanAudit.hasCustomLeanCompiler && (
                  <span className="px-2.5 py-1 rounded-full border border-sky-500/35 bg-sky-500/10 text-[11px] font-mono text-sky-300"><WalletLabel value={"Custom leanc Compiler"} /></span>
                )}
                {result.leanAudit.aristotleAudit?.verified && (
                  <span className="px-2.5 py-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 text-[11px] font-mono text-cyan-200">
                    <WalletLabel value={"Harmonic Aristotle Verified"} /> ·{" "}
                    {result.leanAudit.aristotleAudit.verifiedModuleCount}/
                    {result.leanAudit.aristotleAudit.moduleCount} (
                    {result.leanAudit.aristotleAudit.totalProvedProperties})
                  </span>
                )}
                {(result.leanAudit.hygieneWarnings?.length ?? 0) > 0 && (
                  <span className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/15 text-[11px] font-mono text-amber-300">
                    {result.leanAudit.hygieneWarnings!.length}{" "}<WalletLabel value={"Hygiene Warning(s)"} />
                  </span>
                )}
                {(result.leanAudit.inlineProofObligationCount ?? 0) > 0 && (
                  <span className="px-2.5 py-1 rounded-full border border-indigo-400/30 bg-indigo-500/10 text-[11px] font-mono text-indigo-200">
                    +{result.leanAudit.inlineProofObligationCount}{" "}<WalletLabel value={"inline bounds proofs"} /></span>
                )}
                {result.cached && (
                  <span className="text-[10px] font-mono text-slate-500"><WalletLabel value={"cached receipt"} /></span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={result.repo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-lg font-semibold text-white hover:text-[#93C5FD] inline-flex items-center gap-1"
                >
                  <span>{result.repo.fullName}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <span className="text-xs font-mono text-slate-400">
                  ★ {result.repo.stars.toLocaleString(locale)}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed"><WalletLabel value={result.leanAudit.summary} source /></p>
            </div>

            {/* Share & Export actions */}
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={buildXShareUrl(result)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-xs font-mono font-semibold text-white transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span><WalletLabel value={"Share on X"} /></span>
              </a>
              <button
                type="button"
                onClick={() => downloadReceiptPng(result)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:border-white/30 bg-white/[0.04] text-xs font-mono text-slate-200 hover:text-white transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span><WalletLabel value={"Receipt PNG"} /></span>
              </button>
              <Link
                href={`/buildcheck?target=${encodeURIComponent(result.repo.url)}`}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-white/10 hover:border-white/25 text-xs font-mono text-[#93C5FD] hover:text-white transition-colors"
              >
                <span><WalletLabel value={"Full BuildCheck"} /></span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* 4 Metric tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
            <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
              <div className="text-[10px] text-slate-400"><WalletLabel value={"PROVED THEOREMS"} /></div>
              <div className="text-xl font-bold text-white tabular-nums mt-0.5">
                {result.leanAudit.theoremCount + result.leanAudit.lemmaCount}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
              <div className="text-[10px] text-slate-400"><WalletLabel value={"SORRY / ADMIT"} /></div>
              <div
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  result.leanAudit.sorryCount + result.leanAudit.admitCount === 0
                    ? "text-emerald-300"
                    : "text-amber-300"
                }`}
              >
                {result.leanAudit.sorryCount + result.leanAudit.admitCount}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
              <div className="text-[10px] text-slate-400"><WalletLabel value={"CUSTOM AXIOMS"} /></div>
              <div
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  result.leanAudit.customAxiomCount === 0 ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {result.leanAudit.customAxiomCount}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
              <div className="text-[10px] text-slate-400"><WalletLabel value={"LEAN CI / FILES"} /></div>
              <div className="text-sm font-bold text-slate-200 mt-1">
                {result.leanAudit.hasLeanCiWorkflow ? <WalletLabel value={"CI Active"} /> : <WalletLabel value={"No Lean CI"} />} ·{" "}
                {result.leanAudit.inspectedFileCount}/{result.leanAudit.leanFileCount}
              </div>
            </div>
          </div>

          {result.leanAudit.solanaLinkage.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <span className="text-slate-400 mr-1"><WalletLabel value={"Solana Linkage:"} /></span>
              {result.leanAudit.solanaLinkage.map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 text-[#BFD0FF]"
                >
                  <WalletLabel value={tag} />
                </span>
              ))}
            </div>
          )}

          {result.leanAudit.files.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400"><WalletLabel value={"Sampled .lean Proof Modules ("} />{result.leanAudit.files.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-xs">
                {result.leanAudit.files.slice(0, 6).map((f) => (
                  <div
                    key={f.path}
                    className="rounded-lg border border-white/[0.07] bg-[#0B0E15] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-200 truncate">{f.path}</span>
                    <span className="text-[11px] shrink-0 text-slate-400">
                      <span className="text-white font-semibold">
                        {f.theoremCount + f.lemmaCount}
                      </span>{" "}<WalletLabel value={"thm ·"} />{" "}
                      <span
                        className={
                          f.sorryCount + f.admitCount === 0 ? "text-emerald-300" : "text-amber-300"
                        }
                      >
                        {f.sorryCount + f.admitCount} sorry
                      </span>
                      {f.customAxiomCount > 0 && (
                        <span className="text-rose-300"> · {f.customAxiomCount}{" "}<WalletLabel value={"ax"} /></span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
