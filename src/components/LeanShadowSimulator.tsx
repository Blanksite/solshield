"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  getLeansolDemoPresets,
  type LeansolDemoPreset,
  type LeansolSandboxAccount,
} from "@/lib/leansol-presets";
import type { LeansolShadowSimReport } from "@/lib/leansol-simulator";

interface EngineStatus {
  available: boolean;
  executionOrigin?: string;
  pinnedVersion: string;
  pinnedSha256: string;
}

function formatSol(lamports: number): string {
  const sol = lamports / 1_000_000_000;
  return `${sol.toLocaleString("en-US", {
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
  if (status === "RPC_DISCREPANCY_WARNING") {
    return {
      label: "CRITICAL · OWNER / RPC DISCREPANCY",
      cls: "bg-rose-500/15 border-rose-500/45 text-rose-300",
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
      tone: hasCritical ? ("crit" as const) : ("warn" as const),
    };
  }
  if (status === "VERIFIED_PARITY") {
    return {
      label: "VERIFIED PARITY · RPC MATCHES LEANSOL VM",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
      tone: "ok" as const,
    };
  }
  if (status === "SANDBOX_VERIFIED") {
    return {
      label: "CLEAN EXECUTION · LEANSOL VM VERIFIED",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
      tone: "ok" as const,
    };
  }
  return {
    label: "LEANSOL EXECUTED (RPC COMPARISON UNAVAILABLE)",
    cls: "bg-sky-500/15 border-sky-500/40 text-sky-300",
    tone: "info" as const,
  };
}

export function LeanShadowSimulator() {
  const presets = useMemo(() => getLeansolDemoPresets(), []);
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [inputMode, setInputMode] = useState<"preset" | "custom">("preset");
  const [activePresetId, setActivePresetId] =
    useState<LeansolDemoPreset["id"]>("clean-transfer");
  const [customInput, setCustomInput] = useState("");
  const [cluster, setCluster] = useState<"mainnet-beta" | "devnet">(
    "mainnet-beta"
  );
  const [compareWithRpc, setCompareWithRpc] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      sandboxAccounts?: LeansolSandboxAccount[];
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
      try {
        const res = await fetch("/api/simulate-lean", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            txBase64: cleaned,
            cluster: opts.targetCluster ?? cluster,
            compareWithRpc: opts.crossCheckRpc ?? compareWithRpc,
            ...(opts.sandboxAccounts && opts.sandboxAccounts.length > 0
              ? { sandboxAccounts: opts.sandboxAccounts }
              : {}),
          }),
        });
        const data = (await res.json()) as LeansolShadowSimReport & {
          error?: string;
        };
        if (!res.ok) {
          setReport(null);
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
    setInputMode("preset");
    setActivePresetId(preset.id);
    setCustomInput(preset.txBase64);
    void runSimulation({
      txBase64: preset.txBase64,
      sandboxAccounts: preset.sandboxAccounts,
      crossCheckRpc: false,
    });
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSimulation({
      txBase64: customInput,
      targetCluster: cluster,
      crossCheckRpc: compareWithRpc,
    });
  };

  const activePreset = presets.find((p) => p.id === activePresetId) ?? presets[0];
  const badge = report ? parityBadge(report) : null;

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
            <span>Interactive Anti-RPC-Spoofing Shadow VM Tester</span>
          </div>
          <h2 className="text-xl font-semibold text-white">
            Replay Any Solana Transaction in{" "}
            <code className="text-emerald-300 text-lg">leansol tx v0.19.0</code>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
            Execute raw Base64 wire transactions or Mainnet/Devnet tx signatures directly inside{" "}
            <code className="text-slate-200">MidTermDev/lean-Solana-client</code> (SHA-256 pinned
            Linux x86-64 binary) to verify lamport diffs, detect account closures or{" "}
            <code className="text-rose-300">SystemProgram::Assign</code> owner hijacks, and
            cross-check untrusted RPC <code className="text-slate-200">simulateTransaction</code>{" "}
            responses.
          </p>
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
              ? "Probing leansol VM..."
              : status.available
                ? `LIVE · leansol ${status.pinnedVersion}`
                : "leansol worker offline"}
          </span>
          {status?.pinnedSha256 && (
            <span className="text-[10px] text-slate-500">
              SHA-256 {status.pinnedSha256.slice(0, 12)}… ·{" "}
              {status.executionOrigin ?? "linux-x86_64"}
            </span>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
        <button
          type="button"
          onClick={() => setInputMode("preset")}
          className={`px-3 py-1.5 rounded-lg border transition-colors ${
            inputMode === "preset"
              ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
              : "bg-[#080A0F] border-white/10 text-slate-400 hover:text-white"
          }`}
        >
          1-Click Live VM Presets (3)
        </button>
        <button
          type="button"
          onClick={() => setInputMode("custom")}
          className={`px-3 py-1.5 rounded-lg border transition-colors ${
            inputMode === "custom"
              ? "bg-[#2934FF]/20 border-[#2934FF]/50 text-[#BFD0FF]"
              : "bg-[#080A0F] border-white/10 text-slate-400 hover:text-white"
          }`}
        >
          Custom Tx Signature / Base64
        </button>
      </div>

      {/* Preset Cards */}
      {inputMode === "preset" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {presets.map((preset) => {
              const isSelected = activePresetId === preset.id;
              const badgeCls =
                preset.badge === "SAFE"
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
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
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeCls}`}>
                      {preset.badge}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                      <Play className="w-3 h-3" />
                      Run Live
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-white">
                    {preset.label}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#06070A] px-3.5 py-2.5 text-[11px] font-mono text-slate-400">
            <span className="truncate">
              Selected preset wire tx ({activePreset.txBase64.length} B Base64 ·{" "}
              {activePreset.sandboxAccounts.length} sandbox pre-state account
              {activePreset.sandboxAccounts.length === 1 ? "" : "s"})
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
                  <span>Executing in leansol…</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Selected Preset</span>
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
            placeholder="Paste a Solana Base58 transaction signature (e.g. 5xK9...) OR raw Base64 wire transaction..."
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
                    className={`px-2.5 py-1 rounded-md text-[11px] transition-colors ${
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
                <span>Cross-check vs RPC simulateTransaction</span>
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
                  <span>Simulating in leansol…</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Simulate in leansol VM</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Error Box */}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-mono text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Execution Receipt */}
      {report && (
        <div className="rounded-xl border border-white/[0.1] bg-[#06070A] p-4 sm:p-5 space-y-4">
          {!report.available || !report.execution ? (
            <div className="text-xs font-mono text-amber-300 space-y-1">
              <div className="font-semibold">
                leansol VM binary unavailable in this runtime
              </div>
              <p className="text-slate-400">{report.reason}</p>
            </div>
          ) : (
            <>
              {/* Verdict Header */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {badge && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-mono font-semibold ${badge.cls}`}
                  >
                    {badge.tone === "ok" ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : badge.tone === "crit" ? (
                      <ShieldAlert className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span>{badge.label}</span>
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                  <span>
                    mode:{" "}
                    <strong className="text-slate-200">{report.mode}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    origin:{" "}
                    <strong className="text-emerald-300">
                      {report.executionOrigin ?? "linux-x86_64"}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>{report.latencyMs} ms</span>
                </div>
              </div>

              {/* 4 Telemetry Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase">
                    VM Result
                  </div>
                  <div
                    className={`text-sm font-bold mt-0.5 truncate ${
                      report.execution.ok ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {report.execution.result}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase">
                    Compute Units
                  </div>
                  <div className="text-sm font-bold text-[#93C5FD] mt-0.5 tabular-nums">
                    {report.execution.computeUnits !== null
                      ? `${report.execution.computeUnits.toLocaleString()} CUs`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase">
                    Tx Fee
                  </div>
                  <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                    {report.execution.feeLamports !== null
                      ? `${report.execution.feeLamports.toLocaleString()} L`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0E15] p-3">
                  <div className="text-[10px] text-slate-400 uppercase">
                    Accounts Loaded
                  </div>
                  <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                    {report.accountsLoaded}
                  </div>
                </div>
              </div>

              {/* Security / Discrepancy Alerts */}
              {report.parity && report.parity.warnings.length > 0 && (
                <div className="space-y-2">
                  {report.parity.warnings.map((w, idx) => {
                    const isCrit =
                      w.startsWith("CRITICAL:") ||
                      w.startsWith("RPC_SPOOF_OR_DIVERGENCE:");
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border px-3.5 py-2.5 text-xs font-mono flex items-start gap-2 ${
                          isCrit
                            ? "border-rose-500/45 bg-rose-500/12 text-rose-200"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                        }`}
                      >
                        {isCrit ? (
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
                        <th className="px-3 py-2">Account</th>
                        <th className="px-3 py-2 text-right">Before</th>
                        <th className="px-3 py-2 text-right">After</th>
                        <th className="px-3 py-2 text-right">Delta</th>
                        <th className="px-3 py-2">State / Owner Mutation</th>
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
                            {formatSol(diff.beforeLamports)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-white">
                            {formatSol(diff.afterLamports)}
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
                            {formatSol(diff.deltaLamports)}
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
                                {diff.changeKind}
                              </span>
                              {diff.newOwner && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] border bg-rose-500/20 border-rose-500/50 text-rose-200 font-semibold"
                                  title={diff.newOwner}
                                >
                                  OWNER → {shortAddr(diff.newOwner)}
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
                    <span>Inspect raw leansol tx stdout trace</span>
                  </summary>
                  <pre className="p-3.5 border-t border-white/[0.06] bg-[#050608] text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
                    {report.rawOutputPreview}
                  </pre>
                </details>
              )}

              {/* Clean Parity Footnote */}
              {report.parity && report.parity.warnings.length === 0 && (
                <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-300/90">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Zero unauthorized owner reassignments, zero unexpected account closures, and
                    deterministic Lean 4 VM execution confirmed.
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
