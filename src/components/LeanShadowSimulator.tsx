"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";


import { WalletLabel, useWalletLabel } from "@/components/tools/WalletLabel";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  Play,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  getLeansolDemoPresets,
  getPolicyGuardDemoPresets,
  SOLSHIELD_POLICY_SBPF_SHA256,
  type LeansolDemoPreset,
  type LeansolPresetId,
  type LeansolSandboxAccount,
} from "@/lib/leansol-presets";
import type { LeansolShadowSimReport } from "@/lib/leansol-simulator";

interface LeanSimTierInfo {
  id: string;
  label: string;
  walletLinked: boolean;
  rateMultiplier: number;
  presetsFree: boolean;
  customReplayLimitPer15m: number;
  upgradeUrl: string;
}

interface EngineStatus {
  available: boolean;
  executionOrigin?: string;
  policyGuardReady?: boolean;
  policyGuardSha256?: string;
  pinnedVersion: string;
  pinnedSha256: string;
  tierInfo?: LeanSimTierInfo;
}

function formatSol(lamports: number, locale = "en-US"): string {
  const sol = lamports / 1_000_000_000;
  return `${sol.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })} SOL`;
}

function shortAddr(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

function parityBadge(report: LeansolShadowSimReport) {
  const status = report.parity?.status;
  if (status === "POLICY_GUARD_ALLOWED") {
    return {
      label: "POLICY GUARD ALLOWED · 5,000 B LEAN 4 sBPF",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
      accentHex: "#34D399",
      tone: "ok" as const,
    };
  }
  if (status === "POLICY_GUARD_BLOCKED") {
    return {
      label: `POLICY GUARD BLOCKED · ${report.policyGuard?.errorName ?? "INVARIANT ENFORCED"}`,
      cls: "bg-[#2934FF]/20 border-[#2934FF]/55 text-[#BFD0FF]",
      accentHex: "#60A5FA",
      tone: "policy" as const,
    };
  }
  if (status === "RPC_DISCREPANCY_WARNING") {
    return {
      label: "CRITICAL · OWNER / RPC DISCREPANCY",
      cls: "bg-rose-500/15 border-rose-500/45 text-rose-300",
      accentHex: "#FB7185",
      tone: "crit" as const,
    };
  }
  if (status === "SANDBOX_SECURITY_ALERT") {
    const hasCritical = report.parity?.warnings.some((w) =>
      w.startsWith("CRITICAL:")
    );
    return {
      label: hasCritical
        ? "CRITICAL · OWNER HIJACK CAUGHT BY LEANSOL"
        : "WARNING · ACCOUNT DRAIN / CLOSE DETECTED",
      cls: hasCritical
        ? "bg-rose-500/15 border-rose-500/45 text-rose-300"
        : "bg-amber-500/15 border-amber-500/45 text-amber-300",
      accentHex: hasCritical ? "#FB7185" : "#FBBF24",
      tone: hasCritical ? ("crit" as const) : ("warn" as const),
    };
  }
  if (status === "VERIFIED_PARITY") {
    return {
      label: "VERIFIED PARITY · RPC MATCHES LEANSOL VM",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
      accentHex: "#34D399",
      tone: "ok" as const,
    };
  }
  if (status === "SANDBOX_VERIFIED") {
    return {
      label: "CLEAN EXECUTION · LEANSOL VM VERIFIED",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
      accentHex: "#34D399",
      tone: "ok" as const,
    };
  }
  return {
    label: "LEANSOL EXECUTED (RPC COMPARISON UNAVAILABLE)",
    cls: "bg-sky-500/15 border-sky-500/40 text-sky-300",
    accentHex: "#38BDF8",
    tone: "info" as const,
  };
}

function buildXShareUrl(
  report: LeansolShadowSimReport,
  scenarioLabel: string
): string {
  const b = parityBadge(report);
  const cuStr =
    report.execution?.computeUnits !== null &&
    report.execution?.computeUnits !== undefined
      ? `${report.execution.computeUnits} CUs`
      : "n/a CUs";
  const theoremLine = report.policyGuard?.provedTheorem
    ? `\nProved Lean 4 theorem: ${report.policyGuard.provedTheorem}`
    : "";
  const text = `Ran live Solana Shadow VM verification on @usesolshield via @LeanClient (leansol ${report.pinnedVersion}):\n\nScenario: ${scenarioLabel}\nVerdict: ${b.label}\nExecution: ${report.execution?.result ?? "unknown"} · ${cuStr} · ${report.latencyMs}ms${theoremLine}\n\nTry it live (no wallet needed):\nhttps://sol-shield.xyz/proofs#shadow-simulator`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

function downloadSimReceiptPng(
  report: LeansolShadowSimReport,
  scenarioLabel: string
) {
  if (!report.execution) return;
  const b = parityBadge(report);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Dark forensic background
  ctx.fillStyle = "#06070A";
  ctx.fillRect(0, 0, 1200, 675);

  const grad = ctx.createLinearGradient(0, 0, 1200, 675);
  grad.addColorStop(0, "rgba(41, 52, 255, 0.14)");
  grad.addColorStop(0.5, "rgba(11, 14, 21, 0.96)");
  grad.addColorStop(1, "rgba(16, 185, 129, 0.10)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 675);

  // Outer border
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, 1144, 619);

  // Top header
  ctx.fillStyle = "#93C5FD";
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    "SOLSHIELD × LEANCLIENT · SHADOW VM EXECUTION RECEIPT",
    60,
    78
  );

  ctx.fillStyle = "#94A3B8";
  ctx.font = "500 16px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "right";
  ctx.fillText(
    `leansol ${report.pinnedVersion} · ${report.executionOrigin ?? "linux-x86_64"} · ${report.latencyMs}ms`,
    1140,
    78
  );
  ctx.textAlign = "left";

  // Scenario title
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(scenarioLabel.slice(0, 56), 60, 136);

  // Verdict pill
  ctx.fillStyle = b.accentHex;
  ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`● ${b.label}`, 60, 178);

  // 4 Metric cards
  const metrics = [
    { label: "VM RESULT", val: report.execution.result.slice(0, 26) },
    {
      label: "COMPUTE UNITS",
      val:
        report.execution.computeUnits !== null
          ? `${report.execution.computeUnits.toLocaleString()} CUs`
          : "—",
    },
    {
      label: "TX FEE",
      val:
        report.execution.feeLamports !== null
          ? `${report.execution.feeLamports.toLocaleString()} L`
          : "—",
    },
    {
      label: "MODE",
      val:
        report.mode === "policy-guard-sbpf"
          ? "5,000 B sBPF .so"
          : report.mode,
    },
  ];

  metrics.forEach((m, i) => {
    const x = 60 + i * 274;
    ctx.fillStyle = "#0B0E15";
    ctx.fillRect(x, 208, 256, 94);
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.strokeRect(x, 208, 256, 94);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(m.label, x + 16, 236);
    ctx.fillStyle = i === 0 ? b.accentHex : "#F8FAFC";
    ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(m.val.slice(0, 18), x + 16, 274);
  });

  // Policy theorem or warning strip
  let nextY = 338;
  if (report.policyGuard) {
    ctx.fillStyle = "rgba(41, 52, 255, 0.14)";
    ctx.fillRect(60, nextY, 1080, 74);
    ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
    ctx.strokeRect(60, nextY, 1080, 74);
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(
      `LEAN 4 sBPF BINARY: solshield_policy.so (5,000 B · SHA-256 ${report.policyGuard.binarySha256.slice(0, 16)}…)`,
      78,
      nextY + 28
    );
    ctx.fillStyle = "#E2E8F0";
    ctx.font = "500 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(
      `Proved Theorem: ${report.policyGuard.provedTheorem ?? "SolShieldSVM.PolicyGuard"}  |  Outcome: ${report.policyGuard.outcome}`,
      78,
      nextY + 56
    );
    nextY += 96;
  } else if (report.parity && report.parity.warnings.length > 0) {
    ctx.fillStyle = "rgba(244, 63, 94, 0.14)";
    ctx.fillRect(60, nextY, 1080, 74);
    ctx.strokeStyle = "rgba(251, 113, 133, 0.45)";
    ctx.strokeRect(60, nextY, 1080, 74);
    ctx.fillStyle = "#FDA4AF";
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(report.parity.warnings[0].slice(0, 102), 78, nextY + 42);
    nextY += 96;
  }

  // Account diffs summary (up to 3 rows)
  ctx.fillStyle = "#94A3B8";
  ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("STATE DIFFS OBSERVED BY LEAN 4 VM:", 60, nextY + 14);
  const rows = report.execution.accountDiffs.slice(0, 3);
  if (rows.length === 0) {
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "500 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(
      "Zero unauthorized account mutations (tx reverted cleanly with state preserved).",
      60,
      nextY + 46
    );
  } else {
    rows.forEach((d, idx) => {
      const y = nextY + 44 + idx * 34;
      ctx.fillStyle = "#E2E8F0";
      ctx.font = "500 15px ui-monospace, SFMono-Regular, Menlo, monospace";
      const ownerTag = d.newOwner ? `  |  OWNER → ${shortAddr(d.newOwner)}` : "";
      ctx.fillText(
        `${shortAddr(d.address)}   ${formatSol(d.beforeLamports)} → ${formatSol(d.afterLamports)}   [${d.changeKind}]${ownerTag}`,
        60,
        y
      );
    });
  }

  // Footer
  ctx.fillStyle = "#64748B";
  ctx.font = "500 15px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `leansol binary SHA-256: ${report.pinnedSha256.slice(0, 24)}…`,
    60,
    616
  );
  ctx.fillStyle = "#93C5FD";
  ctx.textAlign = "right";
  ctx.fillText("https://sol-shield.xyz/proofs#shadow-simulator", 1140, 616);

  const link = document.createElement("a");
  link.download = `solshield-leansol-receipt-${Date.now()}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export function LeanShadowSimulator() {
  const locale = useOptionalSiteLanguage()?.lang ?? "en";

  const walletLabel = useWalletLabel();
  const walletPresets = useMemo(() => getLeansolDemoPresets(), []);
  const policyPresets = useMemo(() => getPolicyGuardDemoPresets(), []);
  const allPresets = useMemo(
    () => [...policyPresets, ...walletPresets],
    [policyPresets, walletPresets]
  );

  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [inputMode, setInputMode] = useState<"policy" | "wallet" | "custom">(
    "policy"
  );
  const [activePresetId, setActivePresetId] =
    useState<LeansolPresetId>("policy-allow-2sol");
  const [lastScenarioLabel, setLastScenarioLabel] = useState<string>(
    "Allow 2 SOL Spend (risk=25 ≤ 40)"
  );
  const [customInput, setCustomInput] = useState("");
  const [cluster, setCluster] = useState<"mainnet-beta" | "devnet">(
    "mainnet-beta"
  );
  const [compareWithRpc, setCompareWithRpc] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tierLimitReached, setTierLimitReached] = useState(false);
  const [report, setReport] = useState<LeansolShadowSimReport | null>(null);

  useEffect(() => {
    fetch("/api/simulate-lean", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: EngineStatus | null) => {
        if (data) setStatus(data);
      })
      .catch(() => {});
  }, []);

  const runSimulation = useCallback(
    async (opts: {
      txBase64: string;
      scenarioLabel: string;
      sandboxAccounts?: LeansolSandboxAccount[];
      usePolicyGuardProgram?: boolean;
      targetCluster?: "mainnet-beta" | "devnet";
      crossCheckRpc?: boolean;
    }) => {
      const cleaned = opts.txBase64.trim();
      if (!cleaned) {
        setError(
          "Paste a Base64 Solana transaction or a Base58 transaction signature, or pick a 1-click preset."
        );
        return;
      }

      setLoading(true);
      setError(null);
      setTierLimitReached(false);
      setLastScenarioLabel(opts.scenarioLabel);
      try {
        const res = await fetch("/api/simulate-lean", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            txBase64: cleaned,
            cluster: opts.targetCluster ?? cluster,
            compareWithRpc: opts.crossCheckRpc ?? compareWithRpc,
            ...(opts.usePolicyGuardProgram
              ? { usePolicyGuardProgram: true }
              : {}),
            ...(opts.sandboxAccounts && opts.sandboxAccounts.length > 0
              ? { sandboxAccounts: opts.sandboxAccounts }
              : {}),
          }),
        });
        const data = (await res.json()) as LeansolShadowSimReport & {
          error?: string;
          code?: string;
        };
        if (!res.ok) {
          setReport(null);
          if (data?.code === "SHIELD_TIER_LIMIT") {
            setTierLimitReached(true);
          }
          setError(data?.error || `Simulation failed (HTTP ${res.status}).`);
          return;
        }
        setReport(data);
      } catch (err) {
        setReport(null);
        setError(
          err instanceof Error
            ? err.message
            : "Network error calling /api/simulate-lean."
        );
      } finally {
        setLoading(false);
      }
    },
    [cluster, compareWithRpc]
  );

  const handlePresetClick = (preset: LeansolDemoPreset) => {
    setActivePresetId(preset.id);
    setCustomInput(preset.txBase64);
    void runSimulation({
      txBase64: preset.txBase64,
      scenarioLabel: preset.label,
      sandboxAccounts: preset.sandboxAccounts,
      usePolicyGuardProgram: Boolean(preset.usePolicyGuardProgram),
      crossCheckRpc: false,
    });
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customInput.trim();
    const label =
      trimmed.length > 24
        ? `Custom Solana Tx (${trimmed.slice(0, 12)}…)`
        : "Custom Solana Tx";
    void runSimulation({
      txBase64: trimmed,
      scenarioLabel: label,
      targetCluster: cluster,
      crossCheckRpc: compareWithRpc,
    });
  };

  const activePreset =
    allPresets.find((p) => p.id === activePresetId) ?? policyPresets[0];
  const badge = report ? parityBadge(report) : null;
  const visiblePresets =
    inputMode === "policy" ? policyPresets : walletPresets;

  return (
    <section
      id="shadow-simulator"
      className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/[0.06] via-[#0B0E15] to-[#080A0F] p-6 space-y-5 scroll-mt-24"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-300">
            <Cpu className="w-3.5 h-3.5" />
            <span><WalletLabel value={"Interactive Lean 4 sBPF Policy Playground & Shadow VM Tester"} /></span>
          </div>
          <h2 className="text-xl font-semibold text-white"><WalletLabel value={"Execute Live on"} />{" "}
            <code className="text-emerald-300 text-lg">leansol tx v0.19.0</code>
            {" + "}
            <code className="text-[#93C5FD] text-lg">solshield_policy.so</code>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed"><WalletLabel value={"Test our live"} />{" "}<strong className="text-white"><WalletLabel value={"5,000-byte Certified Lean 4 → sBPF v3 Policy Guard"} /></strong>{" "}<WalletLabel value={"binary directly inside"} />{" "}<code className="text-slate-200">MidTermDev/lean-Solana-client</code><WalletLabel value={", or replay any raw Base64 wire transaction / Mainnet signature to catch"} />{" "}
            <code className="text-rose-300">SystemProgram::Assign</code>{" "}<WalletLabel value={"owner hijacks and RPC simulation spoofing."} /></p>
        </div>

        {/* Live Engine Pill */}
        <div className="flex flex-col items-end gap-1 font-mono text-[11px]">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              status?.available
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : status === null
                  ? "bg-white/[0.05] border-white/10 text-slate-400"
                  : "bg-amber-500/15 border-amber-500/40 text-amber-300"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status?.available
                  ? "bg-emerald-400 animate-pulse"
                  : status === null
                    ? "bg-slate-500"
                    : "bg-amber-400"
              }`}
            />
            {status === null
              ? <WalletLabel value={"Probing leansol VM..."} />
              : status.available
                ? <WalletLabel value={`LIVE · leansol ${status.pinnedVersion}${status.policyGuardReady ? " + sBPF .so" : ""}`} />
                : <WalletLabel value="leansol worker offline" />}
          </span>
          {status?.pinnedSha256 && (
            <span className="text-[10px] text-slate-500">
              VM {status.pinnedSha256.slice(0, 10)}… · .so{" "}
              {SOLSHIELD_POLICY_SBPF_SHA256.slice(0, 10)}… ·{" "}
              {status.executionOrigin ?? "linux-x86_64"}
            </span>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
        <button
          type="button"
          onClick={() => {
            setInputMode("policy");
            if (!activePresetId.startsWith("policy-")) {
              setActivePresetId("policy-allow-2sol");
            }
          }}
          className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
            inputMode === "policy"
              ? "bg-[#2934FF]/25 border-[#2934FF]/60 text-[#BFD0FF]"
              : "bg-[#080A0F] border-white/10 text-slate-400 hover:text-white"
          }`}
        ><WalletLabel value={"5,000 B Policy Guard (.so) Playground (4)"} /></button>
        <button
          type="button"
          onClick={() => {
            setInputMode("wallet");
            if (activePresetId.startsWith("policy-")) {
              setActivePresetId("clean-transfer");
            }
          }}
          className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
            inputMode === "wallet"
              ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
              : "bg-[#080A0F] border-white/10 text-slate-400 hover:text-white"
          }`}
        ><WalletLabel value={"Wallet Attack Presets (3)"} /></button>
        <button
          type="button"
          onClick={() => setInputMode("custom")}
          className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
            inputMode === "custom"
              ? "bg-sky-500/15 border-sky-500/45 text-sky-200"
              : "bg-[#080A0F] border-white/10 text-slate-400 hover:text-white"
          }`}
        ><WalletLabel value={"Custom Tx Signature / Base64"} /></button>
      </div>

      {/* Preset Cards */}
      {inputMode !== "custom" ? (
        <div className="space-y-3">
          <div
            className={`grid grid-cols-1 gap-3 ${
              inputMode === "policy" ? "md:grid-cols-2" : "md:grid-cols-3"
            }`}
          >
            {visiblePresets.map((preset) => {
              const isSelected = activePresetId === preset.id;
              const badgeCls =
                preset.badge === "SAFE"
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                  : preset.badge === "ENFORCED"
                    ? "bg-[#2934FF]/20 border-[#2934FF]/50 text-[#BFD0FF]"
                    : preset.badge === "WARNING"
                      ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                      : "bg-rose-500/15 border-rose-500/40 text-rose-300";

              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading}
                  onClick={() => handlePresetClick(preset)}
                  className={`text-left rounded-xl border p-4 space-y-2 transition-all cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? "border-emerald-400/50 bg-[#0D131D] shadow-lg shadow-emerald-500/5"
                      : "border-white/[0.08] bg-[#080A0F] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeCls}`}
                    >
                      <WalletLabel value={preset.badge} />
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                      <Play className="w-3 h-3" /><WalletLabel value={"Execute Live"} /></span>
                  </div>
                  <div className="text-sm font-semibold text-white">
                    <WalletLabel value={preset.label} />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    <WalletLabel value={preset.description} />
                  </p>
                  {preset.expectedTheorem && (
                    <div className="pt-0.5 text-[10px] font-mono text-[#93C5FD] truncate"><WalletLabel value={"theorem:"} />{" "}{preset.expectedTheorem}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#06070A] px-3.5 py-2.5 text-[11px] font-mono text-slate-400">
            <span className="truncate">
              {activePreset.usePolicyGuardProgram
                ? <WalletLabel value={`Mounting SHA-256 verified solshield_policy.so (5,000 B) · ${activePreset.txBase64.length} B Base64 tx`} />
                : <WalletLabel value={`Selected preset wire tx (${activePreset.txBase64.length} B Base64 · ${activePreset.sandboxAccounts.length} sandbox accounts)`} />}
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePresetClick(activePreset)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span><WalletLabel value={"Executing in leansol…"} /></span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span><WalletLabel value={"Run Selected Preset"} /></span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        /* Custom Tx Form */
        <form onSubmit={handleCustomSubmit} className="space-y-3">
          <textarea
            rows={3}
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder={walletLabel("Paste a Solana Base58 transaction signature (e.g. 5xK9...) OR raw Base64 wire transaction...")}
            className="w-full rounded-xl border border-white/15 bg-[#06070A] px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/60"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <div className="inline-flex rounded-lg border border-white/10 bg-[#06070A] p-0.5">
                {(["mainnet-beta", "devnet"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCluster(c)}
                    className={`px-2.5 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                      cluster === c
                        ? "bg-[#2934FF] text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareWithRpc}
                  onChange={(e) => setCompareWithRpc(e.target.checked)}
                  className="rounded border-white/20 bg-[#06070A] accent-emerald-400"
                />
                <span><WalletLabel value={"Cross-check vs RPC simulateTransaction"} /></span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-xs font-mono font-semibold text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span><WalletLabel value={"Simulating in leansol…"} /></span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span><WalletLabel value={"Simulate in leansol VM"} /></span>
                </>
              )}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span><WalletLabel value={"All 7 presets are 100% free · Custom Mainnet/Devnet replay quota:"} />{" "}
              <strong className="text-slate-200">
                {status?.tierInfo?.customReplayLimitPer15m ?? 5}/15m
              </strong>{" "}
              ({status?.tierInfo?.id ?? "FREE"})
            </span>
            <Link
              href="/shield"
              className="text-emerald-300 hover:underline"
            ><WalletLabel value={"Unlock up to 100/15m via $SHIELD →"} /></Link>
          </div>
        </form>
      )}

      {/* Error Box */}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-mono text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span><WalletLabel value={error} /></span>
          </div>
          {tierLimitReached && (
            <Link
              href="/shield"
              className="px-2.5 py-1 rounded-md bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 font-semibold hover:bg-emerald-500/30 transition-colors shrink-0"
            ><WalletLabel value={"Verify $SHIELD Tier →"} /></Link>
          )}
        </div>
      )}

      {/* Live Execution Receipt */}
      {report && (
        <div className="rounded-xl border border-white/[0.1] bg-[#06070A] p-4 sm:p-5 space-y-4">
          {!report.available || !report.execution ? (
            <div className="text-xs font-mono text-amber-300 space-y-1">
              <div className="font-semibold"><WalletLabel value={"leansol VM binary unavailable in this runtime"} /></div>
              <p className="text-slate-400"><WalletLabel value={report.reason} source /></p>
            </div>
          ) : (
            <>
              {/* Verdict Header + Export/Share Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {badge && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-mono font-semibold ${badge.cls}`}
                  >
                    {badge.tone === "ok" || badge.tone === "policy" ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : badge.tone === "crit" ? (
                      <ShieldAlert className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span><WalletLabel value={badge.label} /></span>
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="text-slate-400 hidden sm:inline">
                    {report.executionOrigin ?? "linux-x86_64"} ·{" "}
                    {report.latencyMs} ms
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadSimReceiptPng(report, lastScenarioLabel)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span><WalletLabel value={"PNG Receipt"} /></span>
                  </button>
                  <a
                    href={buildXShareUrl(report, lastScenarioLabel)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2934FF]/45 bg-[#2934FF]/15 hover:bg-[#2934FF]/25 text-[#BFD0FF] transition-colors"
                  >
                    <Share2 className="w-3 h-3" />
                    <span><WalletLabel value={"Share on X"} /></span>
                  </a>
                </div>
              </div>

              {/* 4 Telemetry Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase"><WalletLabel value={"VM Result"} /></div>
                  <div
                    className={`text-sm font-bold mt-0.5 truncate ${
                      report.execution.ok
                        ? "text-emerald-300"
                        : report.policyGuard
                          ? "text-[#93C5FD]"
                          : "text-rose-300"
                    }`}
                    title={report.execution.result}
                  >
                    <WalletLabel value={report.execution.result} />
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase"><WalletLabel value={"Compute Units"} /></div>
                  <div className="text-sm font-bold text-[#93C5FD] mt-0.5 tabular-nums">
                    {report.execution.computeUnits !== null
                      ? `${report.execution.computeUnits.toLocaleString(locale)} CUs`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase"><WalletLabel value={"Tx Fee"} /></div>
                  <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                    {report.execution.feeLamports !== null
                      ? `${report.execution.feeLamports.toLocaleString(locale)} L`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase"><WalletLabel value={"Accounts Loaded"} /></div>
                  <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                    {report.accountsLoaded}
                  </div>
                </div>
              </div>

              {/* Policy Guard Formal Theorem Banner */}
              {report.policyGuard && (
                <div className="rounded-lg border border-[#2934FF]/40 bg-[#2934FF]/10 px-3.5 py-2.5 text-xs font-mono flex flex-wrap items-center justify-between gap-2 text-[#BFD0FF]">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-[#93C5FD]" />
                    <span className="break-all">
                      <strong>solshield_policy.so</strong> (5,000 B ·{" "}
                      <WalletLabel value={report.policyGuard.outcome} />)
                      {report.policyGuard.provedTheorem && (
                        <>
                          {" "}<WalletLabel value={"↔ Lean 4 theorem"} />{" "}
                          <code className="text-white">
                            {report.policyGuard.provedTheorem}
                          </code>
                        </>
                      )}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    SHA-256 {report.policyGuard.binarySha256.slice(0, 12)}…
                  </span>
                </div>
              )}

              {/* Security / Discrepancy Alerts */}
              {report.parity && report.parity.warnings.length > 0 && (
                <div className="space-y-2">
                  {report.parity.warnings.map((w, idx) => {
                    const isPolicy = w.startsWith("POLICY GUARD ENFORCED:");
                    const isCrit =
                      w.startsWith("CRITICAL:") ||
                      w.startsWith("RPC_SPOOF_OR_DIVERGENCE:");
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border px-3.5 py-2.5 text-xs font-mono flex items-start gap-2 ${
                          isPolicy
                            ? "border-[#2934FF]/45 bg-[#2934FF]/12 text-[#BFD0FF]"
                            : isCrit
                              ? "border-rose-500/45 bg-rose-500/12 text-rose-200"
                              : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                        }`}
                      >
                        {isPolicy ? (
                          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#93C5FD]" />
                        ) : isCrit ? (
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                        )}
                        <span className="break-all">{w}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Account State Diffs Table */}
              {report.execution.accountDiffs.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#080A0F]">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-white/[0.08] text-slate-400 uppercase">
                      <tr>
                        <th className="px-3 py-2"><WalletLabel value={"Account"} /></th>
                        <th className="px-3 py-2 text-right"><WalletLabel value={"Before"} /></th>
                        <th className="px-3 py-2 text-right"><WalletLabel value={"After"} /></th>
                        <th className="px-3 py-2 text-right"><WalletLabel value={"Delta"} /></th>
                        <th className="px-3 py-2"><WalletLabel value={"State / Owner Mutation"} /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-slate-200">
                      {report.execution.accountDiffs.map((diff) => (
                        <tr key={diff.address}>
                          <td
                            className="px-3 py-2 text-slate-300"
                            title={diff.address}
                          >
                            {shortAddr(diff.address)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-400">
                            {formatSol(diff.beforeLamports, locale)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-white">
                            {formatSol(diff.afterLamports, locale)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right tabular-nums font-semibold ${
                              diff.deltaLamports < 0
                                ? "text-rose-300"
                                : diff.deltaLamports > 0
                                  ? "text-emerald-300"
                                  : "text-slate-400"
                            }`}
                          >
                            {diff.deltaLamports > 0 ? "+" : ""}
                            {formatSol(diff.deltaLamports, locale)}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                  diff.changeKind === "closed"
                                    ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                                    : diff.changeKind === "created"
                                      ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
                                      : "bg-white/[0.05] border-white/10 text-slate-300"
                                }`}
                              >
                                <WalletLabel value={diff.changeKind} />
                              </span>
                              {diff.dataHex && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] border bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                  title={diff.dataHex}
                                ><WalletLabel value={"data ("} />{diff.dataHex.length / 2}B)
                                </span>
                              )}
                              {diff.newOwner && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] border bg-rose-500/20 border-rose-500/50 text-rose-200 font-semibold"
                                  title={diff.newOwner}
                                ><WalletLabel value={"OWNER →"} />{" "}{shortAddr(diff.newOwner)}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Raw leansol tx Stdout */}
              {report.rawOutputPreview && (
                <details className="rounded-lg border border-white/[0.08] bg-[#080A0F] overflow-hidden">
                  <summary className="px-3.5 py-2 cursor-pointer text-[11px] font-mono text-slate-300 hover:text-white flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-emerald-300" />
                    <span><WalletLabel value={"Inspect raw leansol tx stdout trace"} /></span>
                  </summary>
                  <pre lang="en" className="p-3.5 border-t border-white/[0.06] bg-[#050608] text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
                    {report.rawOutputPreview}
                  </pre>
                </details>
              )}

              {/* Clean Parity Footnote */}
              {report.parity && report.parity.warnings.length === 0 && (
                <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-300/90">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span><WalletLabel value={"Zero unauthorized owner reassignments, zero unexpected account closures, and deterministic Lean 4 VM execution confirmed."} /></span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
