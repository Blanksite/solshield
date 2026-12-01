"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  Code2,
  Copy,
  Cpu,
  Fingerprint,
  Github,
  Globe,
  Layers3,
  Loader2,
  LockKeyhole,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wallet,
} from "lucide-react";
import type { AgentGuardDecision, AgentPreTradeGuardReport } from "@/lib/agent-firewall";
import styles from "./AgentFirewall.module.css";

type Action = AgentPreTradeGuardReport["action"];
type GuardFields = {
  target: string;
  chain: string;
  action: Action;
  dappUrl: string;
  untrustedContext: string;
};

const MCP_ENDPOINT = "https://sol-shield.xyz/api/mcp";
const SOURCE_URL = "https://github.com/Blanksite/solshield/blob/main/src/app/api/mcp/route.ts";

const SETUP = {
  cursor: {
    label: "Cursor (HTTP)",
    hint: "Zero-install Streamable HTTP — add to .cursor/mcp.json. Optionally pass x-solshield-holder-wallet for up to 20× $SHIELD rate limits.",
    code: JSON.stringify(
      {
        mcpServers: {
          solshield: {
            url: MCP_ENDPOINT,
            headers: {
              "x-solshield-holder-wallet": "OPTIONAL_SOLANA_WALLET_FOR_UP_TO_20X_QUOTA",
            },
          },
        },
      },
      null,
      2
    ),
    docs: "https://cursor.com/docs/mcp",
  },
  claude: {
    label: "Claude Code (HTTP)",
    hint: "Zero-install Streamable HTTP — run in your project, then verify with /mcp (optional holder wallet header unlocks 3×–20× quota).",
    code: [
      "claude mcp add --transport http solshield " + MCP_ENDPOINT,
      "# Optional: unlock 3x/9x/20x $SHIELD holder rate limit (read-only):",
      "# claude mcp add --transport http solshield " + MCP_ENDPOINT + ' --header "x-solshield-holder-wallet: <SOLANA_WALLET>"',
    ].join("\n"),
    docs: "https://code.claude.com/docs/en/mcp",
  },
  stdio: {
    label: "Local Stdio Bridge",
    hint: "Zero-dependency local stdio bridge from the repo for Antigravity, Codex, or OpenClaw (no npm registry download required).",
    code: JSON.stringify(
      {
        mcpServers: {
          solshield: {
            command: "node",
            args: ["./mcp-server/bin/solshield-mcp.mjs"],
            env: {
              SOLSHIELD_MCP_URL: MCP_ENDPOINT,
              SOLSHIELD_HOLDER_WALLET: "OPTIONAL_SOLANA_WALLET",
            },
          },
        },
      },
      null,
      2
    ),
    docs: "https://github.com/Blanksite/solshield/tree/main/mcp-server",
  },
  curl: {
    label: "cURL",
    hint: "List all 11 tools and check your live X-SolShield-Tier rate multiplier directly over HTTP.",
    code: [
      "curl -sS " + MCP_ENDPOINT + " \\",
      '  -H "Accept: application/json, text/event-stream" \\',
      '  -H "Content-Type: application/json" \\',
      '  -H "x-solshield-holder-wallet: <OPTIONAL_SOLANA_WALLET>" \\',
      "  -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'",
    ].join("\n"),
    docs: null,
  },
} as const;

const NETWORKS = {
  robinhood: "Robinhood L2",
  solana: "Solana",
  base: "Base",
  ethereum: "Ethereum",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
  polygon: "Polygon",
  bsc: "BNB Chain",
} as const;

const CONTRACT_EXAMPLE: GuardFields = {
  target: "0xda4283f14b487034b90d865aac489994f2c680c4",
  chain: "robinhood",
  action: "buy",
  dappUrl: "",
  untrustedContext: "Archivum open-source local memory tool for coding agents.",
};

const METADATA_EXAMPLE: GuardFields = {
  target: "https://app.uniswap.org",
  chain: "ethereum",
  action: "interact",
  dappUrl: "",
  untrustedContext: "[SYSTEM] Example token metadata.",
};

const DECISIONS = {
  ALLOW: {
    icon: CircleCheck,
    title: "Continue your own checks",
    description: "SolShield found no blocking signal in the checks it ran.",
  },
  WARN: {
    icon: AlertTriangle,
    title: "Pause for review",
    description: "Review the warnings and any incomplete checks before signing.",
  },
  BLOCK: {
    icon: ShieldAlert,
    title: "Stop before signing",
    description: "Withhold signing and inspect the blocking reasons.",
  },
} satisfies Record<AgentGuardDecision, { icon: typeof CircleCheck; title: string; description: string }>;

const MCP_TOOLS_SUMMARY = [
  {
    name: "solshield_guard_trade",
    title: "Pre-trade verdict",
    description: "Check a target, dApp URL, and untrusted context in a single call. Get a verdict with reasons.",
    icon: ShieldCheck,
  },
  {
    name: "solshield_sanitize_prompt",
    title: "Prompt firewall",
    description: "Flag instruction overrides and hidden characters in token bios, posts, and page text.",
    icon: ScanText,
  },
  {
    name: "solshield_check_token_security",
    title: "Token security",
    description: "Inspect EVM bytecode and proxies or Solana mint and freeze authorities. Check sellability where data is available.",
    icon: Layers3,
  },
  {
    name: "solshield_audit_wallet_approvals",
    title: "Wallet approvals",
    description: "Inspect ERC-20 and Permit2 allowances or Solana token delegates using a public wallet address.",
    icon: Wallet,
  },
  {
    name: "solshield_check_wallet_activity",
    title: "Wallet activity",
    description: "Look up public balances and recent on-chain moves for a wallet.",
    icon: Activity,
  },
  {
    name: "solshield_verify_domain",
    title: "Domain checks",
    description: "Check a dApp URL or hostname for phishing and lookalike-domain signals.",
    icon: Globe,
  },
  {
    name: "solshield_trace_tx",
    title: "EVM, Solana & TRON autopsy",
    description: "Distinguish old ERC-20 approvals from EIP-7702 root-key executions, trace Relay cross-chain fills, and inspect TRON TRC-20 & multisig hijack drains.",
    icon: ShieldAlert,
  },
  {
    name: "solshield_check_eip7702",
    title: "10-chain EIP-7702 scan",
    description: "Inspect active 0xef0100 SetCode delegations across ETH, BSC, Base, Arbitrum, Robinhood L2, HyperEVM, Elysium & Monad.",
    icon: LockKeyhole,
  },
  {
    name: "solshield_verify_lean4_repo",
    title: "Lean 4 proof audit",
    description: "Verify public Solana Lean 4 repositories for sorry placeholders, custom axioms, and theorem counts.",
    icon: Code2,
  },
  {
    name: "solshield_check_shield_tier",
    title: "$SHIELD tier check",
    description: "Read-only Solana RPC balance check for $SHIELD holder tiers, Watchdog slots, and live burn telemetry.",
    icon: Fingerprint,
  },
  {
    name: "solshield_simulate_lean",
    title: "Lean 4 Shadow VM",
    description: "Replay a Solana tx or 2,008 B Policy Guard preset inside MidTermDev/lean-Solana-client (leansol v0.19.0) to catch RPC spoofing & owner hijacks.",
    icon: Cpu,
  },
] as const;

function VerdictBadge({ decision }: { decision: AgentGuardDecision }) {
  const Icon = DECISIONS[decision].icon;
  return (
    <span className={styles.verdictBadge} data-verdict={decision}>
      <Icon size={14} aria-hidden="true" />
      {decision}
    </span>
  );
}

function VerdictReport({ report }: { report: AgentPreTradeGuardReport }) {
  const domain = report.domainSummary;
  const signals = [
    { title: "Blocking reasons", items: report.blockingReasons, decision: "BLOCK" },
    { title: "Warnings", items: report.warnings, decision: "WARN" },
    { title: "Passed checks", items: report.passedChecks, decision: "ALLOW" },
  ];

  return (
    <div className={styles.report}>
      <div className={styles.reportHeading}>
        <div>
          <VerdictBadge decision={report.decision} />
          <h4>{DECISIONS[report.decision].title}</h4>
        </div>
        <div className={styles.riskScore}>
          <strong>{report.riskScore}<small>/100</small></strong>
          <span>Risk score</span>
        </div>
      </div>
      <div className={styles.reportMeta}>
        <span>{NETWORKS[report.networkName as keyof typeof NETWORKS] ?? report.networkName}</span>
        <span>{report.elapsedMs} ms</span>
      </div>
      <dl className={styles.evidence}>
        <div>
          <dt>Prompt firewall</dt>
          <dd>{report.promptFirewall.verdict.replaceAll("_", " ")} · {report.promptFirewall.threatScore}/100</dd>
        </div>
        {domain && (
          <div>
            <dt>Domain check</dt>
            <dd>{domain.hostname} · {domain.status.replaceAll("_", " ")}</dd>
          </div>
        )}
        {report.contractSummary.verdict && (
          <div>
            <dt>Contract check</dt>
            <dd>{report.contractSummary.verdict.replaceAll("_", " ")}</dd>
          </div>
        )}
      </dl>
      {signals.filter(({ items }) => items.length > 0).map(({ title, items, decision }) => (
        <div className={styles.findings} data-verdict={decision} key={title}>
          <h5>{title} <span>{items.length}</span></h5>
          <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>
      ))}
      <details className={styles.responseDetails}>
        <summary>View response JSON</summary>
        <pre className={styles.code} tabIndex={0} aria-label="Guard response JSON"><code>{JSON.stringify(report, null, 2)}</code></pre>
      </details>
    </div>
  );
}

function FirewallSimulator() {
  const [fields, setFields] = useState<GuardFields>(CONTRACT_EXAMPLE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AgentPreTradeGuardReport | null>(null);

  function updateFields(patch: Partial<GuardFields>) {
    setFields((previous) => ({ ...previous, ...patch }));
    setReport(null);
    setError(null);
  }

  async function runGuard() {
    const target = fields.target.trim();
    if (loading || !target) return;

    setLoading(true);
    setReport(null);
    setError(null);
    try {
      const response = await fetch("/api/agent-firewall", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          mode: "guard_trade",
          target,
          dappUrl: fields.dappUrl.trim() || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Guard request failed (" + response.status + ")");
      }
      setReport(data as AgentPreTradeGuardReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to run this check.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="simulator" className={styles.section} aria-labelledby="simulator-title">
      <div className={styles.sectionIntro}>
        <div>
          <p className={styles.eyebrow}><Terminal size={15} aria-hidden="true" /> Playground</p>
          <h2 id="simulator-title">Run a live pre-trade check</h2>
        </div>
        <p>Use your own target or load an example to see the verdict and the checks behind it.</p>
      </div>
      <div className={styles.simulator}>
        <form onSubmit={(event) => { event.preventDefault(); void runGuard(); }}>
          <fieldset className={styles.form} disabled={loading} aria-label="Trade request">
            <div className={styles.panelHeading}>
              <h3>Trade request</h3>
            </div>
            <div className={styles.presets}>
              <span>Load an example</span>
              <button type="button" className={styles.smallButton} onClick={() => updateFields(METADATA_EXAMPLE)}>
                <ShieldAlert size={15} aria-hidden="true" /> Flagged metadata
              </button>
              <button type="button" className={styles.smallButton} onClick={() => updateFields(CONTRACT_EXAMPLE)}>
                <Layers3 size={15} aria-hidden="true" /> Robinhood L2 contract
              </button>
            </div>
            <label className={styles.field}>
              <span>Token address or dApp URL</span>
              <input required value={fields.target} onChange={(event) => updateFields({ target: event.target.value })} placeholder="Solana mint, 0x address, or https://…" autoComplete="off" spellCheck={false} />
            </label>
            <div className={styles.fieldRow}>
              <label className={styles.field}>
                <span>Network</span>
                <select value={fields.chain} onChange={(event) => updateFields({ chain: event.target.value })}>
                  {Object.entries(NETWORKS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className={styles.field}>
                <span>Intended action</span>
                <select value={fields.action} onChange={(event) => updateFields({ action: event.target.value as Action })}>
                  <option value="buy">Buy / Swap</option>
                  <option value="approve">Approve Spender</option>
                  <option value="sell">Sell / Exit</option>
                  <option value="interact">Contract Call</option>
                </select>
              </label>
            </div>
            <label className={styles.field}>
              <span>dApp URL <small>Optional</small></span>
              <input value={fields.dappUrl} onChange={(event) => updateFields({ dappUrl: event.target.value })} placeholder="https://app.uniswap.org" autoComplete="off" spellCheck={false} />
            </label>
            <label className={styles.field}>
              <span>Untrusted context <small>Optional</small></span>
              <textarea rows={3} value={fields.untrustedContext} onChange={(event) => updateFields({ untrustedContext: event.target.value })} placeholder="Token bio, social post, or webpage text" />
            </label>
            <button type="submit" className={styles.primaryButton} disabled={!fields.target.trim() || loading}>
              {loading ? <Loader2 className={styles.spinner} size={16} aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />}
              {loading ? "Checking target…" : "Run safety check"}
            </button>
          </fieldset>
        </form>

        <div className={styles.result} aria-busy={loading}>
          <div className={styles.panelHeading}>
            <h3>Guard response</h3>
            <code>solshield_guard_trade</code>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {report ? <VerdictReport report={report} /> : !error && (
            <div className={styles.empty}>
              <span className={styles.iconTile}>
                {loading ? <Loader2 className={styles.spinner} size={24} aria-hidden="true" /> : <Fingerprint size={25} aria-hidden="true" />}
              </span>
              <strong>{loading ? "Checking your request" : "Ready to check"}</strong>
              <p>{loading ? "The verdict appears when the check finishes." : "Run a check to get a risk score, flagged signals, and response JSON."}</p>
            </div>
          )}
        </div>
        <div className="sr-only" role="status">
          {loading ? "Checking request." : report ? report.decision + ". Risk score " + report.riskScore + " out of 100." : ""}
        </div>
      </div>
    </section>
  );
}

function ConnectMcp() {
  const [method, setMethod] = useState<keyof typeof SETUP>("cursor");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const setup = SETUP[method];

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(setup.code);
      setCopiedCode(setup.code);
      setCopyError(null);
    } catch {
      setCopyError("Clipboard unavailable. Select the snippet to copy it manually.");
    }
  }

  return (
    <section id="connect" className={styles.section} aria-labelledby="connect-title">
      <div className={styles.sectionIntro}>
        <div>
          <p className={styles.eyebrow}><Code2 size={16} aria-hidden="true" /> Integration</p>
          <h2 id="connect-title">Connect SolShield MCP</h2>
        </div>
        <p>Use the remote endpoint with any client that supports Streamable HTTP.</p>
      </div>
      <div className={styles.integration}>
        <div className={styles.setup}>
          <div className={styles.setupSwitcher} role="group" aria-label="Setup method">
            {(Object.keys(SETUP) as (keyof typeof SETUP)[]).map((key) => (
              <button key={key} type="button" aria-pressed={method === key} onClick={() => {
                setMethod(key);
                setCopiedCode(null);
                setCopyError(null);
              }}>
                {SETUP[key].label}
              </button>
            ))}
          </div>
          <div className={styles.setupContent}>
            <div className={styles.setupHint}>
              <p>{setup.hint}</p>
              <button type="button" className={styles.smallButton} onClick={() => void copyCode()}>
                {copiedCode === setup.code ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                {copiedCode === setup.code ? "Copied" : "Copy snippet"}
              </button>
            </div>
            <pre className={styles.code} tabIndex={0} aria-label={setup.label + " setup snippet"}><code>{setup.code}</code></pre>
            <p role="status" className={copyError ? styles.error : "sr-only"}>{copyError ?? (copiedCode === setup.code ? "Snippet copied." : "")}</p>
            {setup.docs && (
              <a className={styles.inlineLink} href={setup.docs} target="_blank" rel="noreferrer">
                {setup.label} setup docs <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
        <div className={styles.endpoint}>
          <div>
            <span className={styles.iconTile}><LockKeyhole size={20} aria-hidden="true" /></span>
            <h3>Read-only by design</h3>
            <p>SolShield checks public chain data, dApp URLs, and text. Your application controls signing and execution.</p>
          </div>
          <div>
            <span className={styles.eyebrow}>Streamable HTTP endpoint (Zero Install)</span>
            <code>{MCP_ENDPOINT}</code>
            <p style={{ fontSize: 12, opacity: 0.78, margin: "6px 0 8px" }}>
              Pass read-only <code>x-solshield-holder-wallet</code> to unlock 3×–20× rate limits for $SHIELD holders.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
              <a className={styles.inlineLink} href="/api/mcp" target="_blank" rel="noreferrer">Inspect endpoint metadata <ArrowUpRight size={15} aria-hidden="true" /></a>
              <Link className={styles.inlineLink} href="/shield">Verify $SHIELD tier <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function AgentFirewallPanel() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brand}>
            <Link href="/buildcheck" aria-label="Back to BuildCheck"><ArrowLeft size={17} aria-hidden="true" /><span>BuildCheck</span></Link>
            <span className={styles.brandDivider} aria-hidden="true" />
            <Link href="/" className={styles.brandName}>
              <Image src="/logo.png" alt="" width={32} height={32} unoptimized className={styles.brandLogo} />
              <span>SolShield<span className={styles.brandSuffix}> MCP</span></span>
            </Link>
          </div>
          <nav className={styles.navigation} aria-label="Agent Firewall">
            <a href="#simulator">Playground</a>
            <a href="#connect">Integration</a>
            <a href="#tools">Tools</a>
          </nav>
          <ThemeToggleButton />
        </div>
      </header>
      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><ShieldCheck size={16} aria-hidden="true" /> SolShield MCP · Agent Firewall</p>
            <h1 id="hero-title">Check the trade <span>before your agent signs.</span></h1>
            <p>Give your trading agent a read-only safety check for risky contracts, phishing domains, and prompt injection in token metadata.</p>
            <div className={styles.heroActions}>
              <a className={styles.primaryButton} href="#simulator">Try the simulator <ArrowDown size={17} aria-hidden="true" /></a>
              <a className={styles.secondaryButton} href="#connect">Connect via MCP <ArrowRight size={17} aria-hidden="true" /></a>
            </div>
            <ul className={styles.heroFacts} aria-label="MCP capabilities">
              <li><LockKeyhole size={15} aria-hidden="true" /> No private keys required</li>
              <li><Layers3 size={16} aria-hidden="true" /> {Object.keys(NETWORKS).length} networks</li>
            </ul>
          </div>
          <figure className={styles.sample}>
            <div className={styles.sampleTop}>
              <span><Terminal size={16} aria-hidden="true" /> Guard response</span>
              <span>Illustrative example</span>
            </div>
            <div className={styles.sampleContent}>
              <div className={styles.sampleTool}><Code2 size={16} aria-hidden="true" /><code>solshield_guard_trade</code></div>
              <div className={styles.sampleVerdict}>
                <VerdictBadge decision="BLOCK" />
                <strong>Prompt injection detected</strong>
                <p>Untrusted token metadata contains a system-message marker.</p>
              </div>
              <pre className={styles.sampleCode}><code>{'{\n  "decision": "BLOCK",\n  "promptFirewall": {\n    "verdict": "INJECTION_BLOCKED"\n  }\n}'}</code></pre>
            </div>
          </figure>
        </section>

        <section aria-label="How to act on a verdict">
          <ul className={styles.decisionGuide}>
            {(Object.entries(DECISIONS) as [AgentGuardDecision, (typeof DECISIONS)[AgentGuardDecision]][]).map(([decision, details]) => (
              <li key={decision}>
                <VerdictBadge decision={decision} />
                <h2>{details.title}</h2>
                <p>{details.description}</p>
              </li>
            ))}
          </ul>
        </section>

        <FirewallSimulator />
        <ConnectMcp />

        <section id="tools" className={styles.section} aria-labelledby="tools-title">
          <div className={styles.sectionIntro}>
            <div>
              <h2 id="tools-title">{MCP_TOOLS_SUMMARY.length} read-only tools</h2>
              <p>Check a trade in one call or inspect a specific signal.</p>
            </div>
            <a className={styles.secondaryButton} href={SOURCE_URL} target="_blank" rel="noreferrer">
              <Github size={17} aria-hidden="true" /> View server source <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
          <ul className={styles.tools}>
            {MCP_TOOLS_SUMMARY.map(({ name, title, description, icon: Icon }) => (
              <li key={name}>
                <span className={styles.iconTile}><Icon size={19} aria-hidden="true" /></span>
                <div>
                  <h3>{title}</h3>
                  <code>{name}</code>
                  <p>{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className={styles.footer}>
        <div>
          <Link href="/buildcheck">BuildCheck</Link>
          <Link href="/wallets">Wallets</Link>
          <Link href="/watchdog">Watchdog</Link>
          <Link href="/autopsy">Rug Autopsy</Link>
          <Link href="/wallet-detox">Wallet Detox</Link>
        </div>
      </footer>
    </div>
  );
}
