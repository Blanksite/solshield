"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  LoaderCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { UniversalTxAutopsyReport } from "@/lib/tx-autopsy";
import type { Eip7702MultiChainReport } from "@/lib/eip7702-inspector";

function downloadTextFile(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Eip7702RelayAutopsyPanel({
  initialTx = "",
  initialNetwork = "",
}: {
  initialTx?: string;
  initialNetwork?: string;
}) {
  const [mode, setMode] = useState<"tx" | "eip7702">("tx");
  const [input, setInput] = useState(initialTx);
  const [network, setNetwork] = useState(initialNetwork);
  const [requestId, setRequestId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autopsy, setAutopsy] = useState<UniversalTxAutopsyReport | null>(null);
  const [eip7702Report, setEip7702Report] = useState<Eip7702MultiChainReport | null>(
    null
  );

  async function runQuery(rawInput: string, rawNetwork: string, rawRequestId: string, activeMode: "tx" | "eip7702") {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setError(
        activeMode === "tx"
          ? "Paste an EVM tx hash (0x...), Solana signature, or TRON 64-hex tx ID."
          : "Paste an EVM wallet address (0x...) to inspect EIP-7702 delegations."
      );
      return;
    }
    setLoading(true);
    setError(null);
    setAutopsy(null);
    setEip7702Report(null);

    try {
      if (activeMode === "eip7702") {
        const res = await fetch("/api/eip7702", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setEip7702Report(data as Eip7702MultiChainReport);
      } else {
        const res = await fetch("/api/tx-autopsy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tx: trimmed,
            chain: rawNetwork || undefined,
            requestId: rawRequestId.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setAutopsy(data as UniversalTxAutopsyReport);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lookup failed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialTx.trim()) {
      void runQuery(initialTx, initialNetwork, "", "tx");
    }
  }, [initialTx, initialNetwork]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void runQuery(input, network, requestId, mode);
  }

  return (
    <section
      style={{
        marginTop: 24,
        marginBottom: 24,
        border: "1px solid rgba(16, 185, 129, 0.25)",
        borderRadius: 16,
        padding: 20,
        background: "rgba(10, 14, 20, 0.72)",
      }}
      data-eip7702-panel="true"
      aria-label="EIP-7702 & Relay Cross-Chain Autopsy"
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div>
          <span
            data-eip-eyebrow="true"
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#34d399",
            }}
          >
            NEW · EVM EIP-7702 + Relay + Solana + TRON Forensic Engine
          </span>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: "4px 0 0" }}>
            Instant Drain Autopsy &amp; 10-Chain EIP-7702 Inspector
          </h2>
          <p style={{ fontSize: 13, opacity: 0.8, margin: "4px 0 0" }}>
            Distinguishes old ERC-20/TRC-20 approvals from EIP-7702 root-key executions &amp; TRON AccountPermissionUpdate multisig hijacks, traces Relay cross-chain bridges, checks live destination balances, and exports a CEX compliance dossier.
          </p>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            data-eip-tab={mode === "tx" ? "active" : "true"}
            onClick={() => {
              setMode("tx");
              setError(null);
            }}
            style={{
              padding: "7px 12px",
              borderRadius: 9,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              border:
                mode === "tx"
                  ? "1px solid #34d399"
                  : "1px solid rgba(255,255,255,0.14)",
              background:
                mode === "tx" ? "rgba(16, 185, 129, 0.16)" : "transparent",
              color: "inherit",
            }}
          >
            Tx Autopsy + Relay Trace
          </button>
          <button
            type="button"
            data-eip-tab={mode === "eip7702" ? "active" : "true"}
            onClick={() => {
              setMode("eip7702");
              setError(null);
            }}
            style={{
              padding: "7px 12px",
              borderRadius: 9,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              border:
                mode === "eip7702"
                  ? "1px solid #34d399"
                  : "1px solid rgba(255,255,255,0.14)",
              background:
                mode === "eip7702" ? "rgba(16, 185, 129, 0.16)" : "transparent",
              color: "inherit",
            }}
          >
            10-Chain EIP-7702 Check
          </button>
        </div>
      </div>

      <form
        onSubmit={onSubmit}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === "tx"
              ? "Paste EVM tx hash (0x...), Solana sig, or TRON 64-hex tx ID..."
              : "Paste EVM wallet address (0x...)..."
          }
          style={{
            flex: "1 1 320px",
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.16)",
            background: "rgba(0,0,0,0.35)",
            color: "inherit",
            fontSize: 13,
            fontFamily: "monospace",
          }}
        />
        {mode === "tx" && (
          <>
            <select
              value={network}
              onChange={(e) => setNetwork(e.target.value)}
              aria-label="Network hint"
              style={{
                padding: "10px 10px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.16)",
                background: "rgba(0,0,0,0.45)",
                color: "inherit",
                fontSize: 13,
              }}
            >
              <option value="">Auto-detect chain</option>
              <option value="bsc">BNB Chain</option>
              <option value="ethereum">Ethereum</option>
              <option value="base">Base</option>
              <option value="arbitrum">Arbitrum</option>
              <option value="robinhood">Robinhood L2</option>
              <option value="optimism">Optimism</option>
              <option value="polygon">Polygon</option>
              <option value="solana">Solana</option>
              <option value="tron">TRON Mainnet</option>
            </select>
            <input
              type="text"
              value={requestId}
              onChange={(e) => setRequestId(e.target.value)}
              placeholder="Optional Relay requestId (0x...)"
              style={{
                flex: "0 1 220px",
                padding: "10px 12px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.12)",
                background: "rgba(0,0,0,0.35)",
                color: "inherit",
                fontSize: 12,
                fontFamily: "monospace",
              }}
            />
          </>
        )}
        <button
          type="submit"
          disabled={loading}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "10px 16px",
            borderRadius: 10,
            border: "none",
            background: "#10b981",
            color: "#05100c",
            fontWeight: 700,
            fontSize: 13,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (
            <Search size={15} />
          )}
          {loading ? "Inspecting..." : mode === "tx" ? "Run Autopsy" : "Scan 10 Chains"}
        </button>
      </form>

      {error && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            background: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "#fca5a5",
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {autopsy && (
        <div
          data-eip-card="true"
          style={{
            marginTop: 14,
            borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.12)",
            padding: 16,
            background: "rgba(0,0,0,0.3)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              marginBottom: 12,
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {autopsy.rootCause.includes("UNKNOWN_DELEGATE") ||
                autopsy.rootCause === "TRON_MULTISIG_PERMISSION_HIJACK" ? (
                  <ShieldAlert size={18} color="#f87171" />
                ) : (
                  <AlertTriangle size={18} color="#fbbf24" />
                )}
                <strong style={{ fontSize: 15 }}>
                  {autopsy.rootCauseHeadline}
                </strong>
              </div>
              <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>
                {autopsy.networkLabel} · Block/Slot{" "}
                {autopsy.blockOrSlot?.toLocaleString() ?? "?"} · Old dApp Approval?{" "}
                <strong>{autopsy.isOldApproval ? "YES" : "NO"}</strong>
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `solshield-dossier-${autopsy.txHash.slice(0, 12)}.md`,
                    autopsy.forensicDossierMarkdown,
                    "text/markdown;charset=utf-8"
                  )
                }
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 11px",
                  borderRadius: 8,
                  border: "1px solid rgba(16,185,129,0.45)",
                  background: "rgba(16,185,129,0.12)",
                  color: "#6ee7b7",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Download size={14} /> Export Forensic Dossier (.md)
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `solshield-autopsy-${autopsy.txHash.slice(0, 12)}.json`,
                    JSON.stringify(autopsy, null, 2),
                    "application/json"
                  )
                }
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 11px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "transparent",
                  color: "inherit",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                <Download size={14} /> JSON
              </button>
              <a
                href={autopsy.explorerTxUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "7px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.14)",
                  fontSize: 12,
                  color: "inherit",
                  textDecoration: "none",
                }}
              >
                Explorer <ArrowUpRight size={13} />
              </a>
            </div>
          </div>

          <p style={{ fontSize: 13, lineHeight: 1.55, margin: "0 0 12px" }}>
            {autopsy.rootCauseExplanation}
          </p>

          {autopsy.relayTrace?.detected && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "rgba(59,130,246,0.10)",
                border: "1px solid rgba(59,130,246,0.32)",
                marginBottom: 12,
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                Relay Protocol Cross-Chain Bridge Detected
              </div>
              <div>{autopsy.relayTrace.summary}</div>
              <div style={{ marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                <a
                  href={autopsy.relayTrace.relayExplorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "#93c5fd", textDecoration: "underline" }}
                >
                  Open Relay Explorer Proof ↗
                </a>
                {autopsy.relayTrace.destinationLive?.explorerRecipientUrl && (
                  <a
                    href={autopsy.relayTrace.destinationLive.explorerRecipientUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#93c5fd", textDecoration: "underline" }}
                  >
                    Inspect Destination Recipient ↗
                  </a>
                )}
              </div>
            </div>
          )}

          {autopsy.eip7702WalletScan &&
            autopsy.eip7702WalletScan.delegatedCount > 0 && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "rgba(245,158,11,0.10)",
                  border: "1px solid rgba(245,158,11,0.3)",
                  marginBottom: 12,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  Active EIP-7702 Delegations on Affected Wallet (
                  {autopsy.eip7702WalletScan.delegatedCount} chain
                  {autopsy.eip7702WalletScan.delegatedCount > 1 ? "s" : ""})
                </div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {autopsy.eip7702WalletScan.statuses
                    .filter((st) => st.parsed.isDelegated)
                    .map((st) => (
                      <li key={st.chainKey}>
                        <strong>{st.chainName}</strong> (nonce {st.nonce ?? "?"}) →{" "}
                        <code>{st.parsed.delegateAddress}</code> (
                        {st.parsed.knownDelegate?.name ?? "UNVERIFIED CONTRACT"})
                      </li>
                    ))}
                </ul>
              </div>
            )}

          {autopsy.tronPermissionAudit?.checked && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: autopsy.tronPermissionAudit.isHijacked
                  ? "rgba(239,68,68,0.12)"
                  : "rgba(16,185,129,0.10)",
                border: autopsy.tronPermissionAudit.isHijacked
                  ? "1px solid rgba(239,68,68,0.45)"
                  : "1px solid rgba(16,185,129,0.32)",
                marginBottom: 12,
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {autopsy.tronPermissionAudit.isHijacked
                  ? "🚨 TRON Multisig / Account Permission Takeover Detected"
                  : "✅ TRON Account Owner Permission Intact"}
              </div>
              <div>{autopsy.tronPermissionAudit.summary}</div>
              {autopsy.tronPermissionAudit.foreignSigners.length > 0 && (
                <div style={{ marginTop: 6, fontFamily: "monospace", fontSize: 11 }}>
                  Foreign signer(s):{" "}
                  {autopsy.tronPermissionAudit.foreignSigners.join(", ")}
                </div>
              )}
            </div>
          )}

          {autopsy.keyTransfers.length > 0 && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.10)",
                marginBottom: 12,
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 6 }}>
                Observed Transfers ({autopsy.keyTransfers.length})
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                {autopsy.keyTransfers.slice(0, 8).map((t, idx) => (
                  <li key={`${t.from}-${t.to}-${idx}`} style={{ fontFamily: "monospace", fontSize: 11 }}>
                    <strong>{t.amount}</strong> ({t.asset}): {t.from} → {t.to} [{t.authorityType}]
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ fontSize: 12 }}>
            <strong>Recommended Emergency Actions:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.55 }}>
              {autopsy.emergencyActions.map((act) => (
                <li key={act}>{act}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {eip7702Report && (
        <div
          data-eip-card="true"
          style={{
            marginTop: 14,
            borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.12)",
            padding: 16,
            background: "rgba(0,0,0,0.3)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            {eip7702Report.unknownDelegateCount > 0 ? (
              <ShieldAlert size={18} color="#f87171" />
            ) : eip7702Report.delegatedCount > 0 ? (
              <AlertTriangle size={18} color="#fbbf24" />
            ) : (
              <ShieldCheck size={18} color="#34d399" />
            )}
            <strong>
              {eip7702Report.delegatedCount === 0
                ? "Clean EOA across all reachable chains — 0 active EIP-7702 delegations"
                : `${eip7702Report.delegatedCount} active EIP-7702 delegation(s) detected (${eip7702Report.unknownDelegateCount} unverified)`}
            </strong>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
              gap: 8,
              marginBottom: 12,
            }}
          >
            {eip7702Report.statuses.map((st) => (
              <div
                key={st.chainKey}
                style={{
                  padding: 10,
                  borderRadius: 9,
                  border: st.parsed.isDelegated
                    ? st.parsed.knownDelegate
                      ? "1px solid rgba(245,158,11,0.45)"
                      : "1px solid rgba(239,68,68,0.6)"
                    : "1px solid rgba(255,255,255,0.10)",
                  background: "rgba(255,255,255,0.03)",
                  fontSize: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontWeight: 700,
                  }}
                >
                  <span>{st.chainName}</span>
                  <span style={{ opacity: 0.7 }}>
                    {st.reachable ? `nonce ${st.nonce ?? 0}` : "RPC timeout"}
                  </span>
                </div>
                <div style={{ marginTop: 4, opacity: 0.85 }}>
                  {st.parsed.isDelegated ? (
                    <>
                      <span
                        style={{
                          color: st.parsed.knownDelegate ? "#fbbf24" : "#f87171",
                          fontWeight: 600,
                        }}
                      >
                        {st.parsed.knownDelegate?.name ?? "UNVERIFIED 7702"}
                      </span>
                      <div style={{ fontFamily: "monospace", fontSize: 11, marginTop: 2 }}>
                        {st.parsed.delegateAddress?.slice(0, 12)}...
                        {st.parsed.delegateAddress?.slice(-6)}
                      </div>
                    </>
                  ) : (
                    <span style={{ color: "#6ee7b7", display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <CheckCircle2 size={12} /> Standard EOA
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 12 }}>
            <strong>Undelegate / Safety Guidance:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.55 }}>
              {eip7702Report.revokeGuidance.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
