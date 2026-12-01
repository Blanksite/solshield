/**
 * Universal Cross-Chain Transaction Autopsy Engine
 *
 * Powers `/api/tx-autopsy`, `/wallet-incident`, X Bot (`@usesolshield trace <tx>`),
 * Telegram Bot (`/trace <tx>`), and `@solshield/mcp` (`solshield_trace_tx`).
 *
 * Auto-detects EVM 66-char tx hashes (probing BSC, Ethereum, Base, Arbitrum,
 * Optimism, Polygon, Robinhood Chain L2 in parallel if chain is omitted) OR
 * Solana 64-byte Base58 signatures, then classifies root cause:
 *   - EIP-7702 Root Key Execution (NOT an old dApp approval!)
 *   - EIP-7702 Session Key / Unknown Delegate
 *   - Old ERC-20 `transferFrom` Approval Drain
 *   - SPL Token Delegate Drain
 *   - Direct Owner Transfer / Contract Interaction
 * plus cross-chain Relay Protocol trace + multi-chain EIP-7702 twin-delegation check
 * + exportable CEX Compliance / Forensic Evidence Dossier.
 */

import {
  inspectEip7702AcrossChains,
  parseEip7702Transaction,
  type Eip7702MultiChainReport,
  type ParsedEip7702Transaction,
} from "./eip7702-inspector";
import {
  analyzeEvmIncident,
  isEvmTxHash,
  receiptRpc,
  type EvmIncidentReceipt,
  type EvmIncidentTransaction,
} from "./evm-incident";
import {
  EVM_CHAINS,
  findEvmChainKey,
  type EvmChainConfig,
  type EvmChainKey,
} from "./evm-security";
import {
  traceRelayCrossChainDeposit,
  type RawEvmReceiptLog,
  type RelayCrossChainTrace,
} from "./incident-relay-trace";
import {
  analyzeIncident,
  loadIncidentTransaction,
  validBase58,
} from "./solana-incident";
import {
  analyzeTronTransaction,
  fetchTronAccountPermissions,
  fetchTronTxBundle,
  isTronTxHash,
  TRONSCAN_BASE,
  type TronPermissionAudit,
} from "./tron-incident";
import { incidentAmount, type IncidentReport } from "./wallet-incident";

export type AutopsyRootCause =
  | "EIP7702_ROOT_KEY_AUTO_SWEEP_OR_COMPROMISE"
  | "EIP7702_UNKNOWN_DELEGATE_DRAIN"
  | "EIP7702_SESSION_KEY_EXECUTION"
  | "OLD_APPROVAL_TRANSFER_FROM"
  | "SPL_DELEGATE_TRANSFER"
  | "TRON_MULTISIG_PERMISSION_HIJACK"
  | "TRON_TRC20_APPROVAL_DRAIN"
  | "DIRECT_OWNER_TRANSFER"
  | "CONTRACT_INTERACTION"
  | "FAILED_OR_PENDING";

export interface UniversalTxAutopsyReport {
  txHash: string;
  chainFamily: "evm" | "solana" | "tron";
  network: string;
  networkLabel: string;
  explorerTxUrl: string;
  status: IncidentReport["status"];
  blockOrSlot: number | null;
  timestampIso: string | null;
  rootCause: AutopsyRootCause;
  rootCauseHeadline: string;
  rootCauseExplanation: string;
  isOldApproval: boolean;
  affectedWallet: string | null;
  relayerOrSender: string | null;
  eip7702Tx: ParsedEip7702Transaction | null;
  eip7702WalletScan: Eip7702MultiChainReport | null;
  tronPermissionAudit?: TronPermissionAudit | null;
  relayTrace: RelayCrossChainTrace | null;
  incident: IncidentReport;
  keyTransfers: Array<{
    asset: string;
    amount: string;
    from: string;
    to: string;
    authorityType: string;
  }>;
  emergencyActions: string[];
  forensicDossierMarkdown: string;
  latencyMs: number;
}

export interface UniversalTxAutopsyOptions {
  chain?: string | null;
  wallet?: string | null;
  requestIdHint?: string | null;
  scanWalletEip7702?: boolean;
  fetchImpl?: typeof fetch;
}

const PROBE_ORDER: EvmChainKey[] = [
  "bsc",
  "ethereum",
  "base",
  "arbitrum",
  "robinhood",
  "optimism",
  "polygon",
];

function extractRawLogs(receipt: EvmIncidentReceipt | null): RawEvmReceiptLog[] {
  if (!receipt || !Array.isArray(receipt.logs)) return [];
  return receipt.logs.slice(0, 256).map((entry, idx) => {
    const rec =
      entry && typeof entry === "object"
        ? (entry as Record<string, unknown>)
        : {};
    return {
      address: typeof rec.address === "string" ? rec.address : undefined,
      topics: Array.isArray(rec.topics)
        ? rec.topics.filter((t): t is string => typeof t === "string")
        : undefined,
      data: typeof rec.data === "string" ? rec.data : undefined,
      instruction: `log ${idx + 1}`,
    };
  });
}

async function fetchEvmTxBundle(
  hash: string,
  chain: EvmChainConfig,
  timeoutMs: number
): Promise<{
  chain: EvmChainConfig;
  tx: EvmIncidentTransaction;
  receipt: EvmIncidentReceipt | null;
  time: number | null;
  decimals: Map<string, number>;
} | null> {
  for (const endpoint of chain.rpcUrls) {
    const urls = [endpoint];
    const opts = { timeoutMs };
    const [tx, receipt] = await Promise.all([
      receiptRpc<EvmIncidentTransaction>(urls, "eth_getTransactionByHash", [hash], opts),
      receiptRpc<EvmIncidentReceipt>(urls, "eth_getTransactionReceipt", [hash], opts),
    ]);
    if (!tx || tx.hash?.toLowerCase() !== hash || !tx.from) continue;

    let time: number | null = null;
    if (receipt?.blockHash) {
      const blk = await receiptRpc<{ timestamp?: string }>(
        urls,
        "eth_getBlockByHash",
        [receipt.blockHash, false],
        { timeoutMs: 3000 }
      );
      if (blk?.timestamp && /^0x[0-9a-f]+$/i.test(blk.timestamp)) {
        time = Number(BigInt(blk.timestamp));
      }
    }

    const decimals = new Map<string, number>();
    for (const tok of chain.canonicalTokens) {
      // Standardize canonical decimals for stablecoins if RPC skipped
      const sym = tok.symbol.toUpperCase();
      if (chain.key === "bsc" && (sym === "USDT" || sym === "USDC")) {
        decimals.set(tok.address.toLowerCase(), 18);
      } else if (sym === "USDC" || sym === "USDT" || sym === "USDG") {
        decimals.set(tok.address.toLowerCase(), 6);
      } else {
        decimals.set(tok.address.toLowerCase(), 18);
      }
    }

    return { chain, tx, receipt, time, decimals };
  }
  return null;
}

function classifyEvmAutopsy(params: {
  incident: IncidentReport;
  tx: EvmIncidentTransaction;
  eip7702Tx: ParsedEip7702Transaction;
  eip7702WalletScan: Eip7702MultiChainReport | null;
  relayTrace: RelayCrossChainTrace | null;
}): {
  rootCause: AutopsyRootCause;
  headline: string;
  explanation: string;
  isOldApproval: boolean;
  emergencyActions: string[];
} {
  const { incident, eip7702Tx, eip7702WalletScan, relayTrace } = params;
  if (incident.status !== "success") {
    return {
      rootCause: "FAILED_OR_PENDING",
      headline: `Transaction ${incident.status.toUpperCase()}`,
      explanation: `Transaction did not complete successfully on ${incident.networkLabel}.`,
      isOldApproval: false,
      emergencyActions: ["Verify the transaction hash and selected network."],
    };
  }

  if (eip7702Tx.rootCauseCode === "EIP7702_UNKNOWN_DELEGATE") {
    return {
      rootCause: "EIP7702_UNKNOWN_DELEGATE_DRAIN",
      headline: "EIP-7702 Malicious / Unknown Delegate Execution (NOT Old Approval)",
      explanation: `${eip7702Tx.summary} ${eip7702Tx.notOldApprovalProof ?? ""}`.trim(),
      isOldApproval: false,
      emergencyActions: [
        "DO NOT send any more gas or tokens to this address — a malicious EIP-7702 sweeper may drain future deposits automatically.",
        "Assume the wallet private key/seed is compromised; migrate remaining assets on other chains to a brand-new seed immediately.",
        "If you intentionally still need the address cleared, sign an EIP-7702 Type-4 undelegation pointing to 0x0000000000000000000000000000000000000000.",
      ],
    };
  }

  if (
    eip7702Tx.rootCauseCode === "EIP7702_ROOT_KEY_EXECUTION" ||
    eip7702Tx.rootCauseCode === "EIP7702_SET_CODE_ONLY"
  ) {
    const delegatedOtherChains = (eip7702WalletScan?.statuses ?? [])
      .filter((s) => s.parsed.isDelegated && s.chainKey !== incident.network)
      .map((s) => `${s.chainName} (${s.parsed.knownDelegate?.name ?? s.parsed.delegateAddress?.slice(0, 10)})`);

    const twinNote =
      delegatedOtherChains.length > 0
        ? ` The same wallet ALSO carries an active EIP-7702 delegation on: ${delegatedOtherChains.join(", ")}.`
        : "";

    const relayNote = relayTrace?.detected ? ` ${relayTrace.summary}` : "";

    return {
      rootCause: "EIP7702_ROOT_KEY_AUTO_SWEEP_OR_COMPROMISE",
      headline: relayTrace?.detected
        ? "EIP-7702 Root-Key Execution + Relay Cross-Chain Bridge (NOT Old Approval)"
        : "EIP-7702 Root-Key Execution (NOT Old dApp Approval)",
      explanation: `${eip7702Tx.summary}${twinNote}${relayNote}`.trim(),
      isOldApproval: false,
      emergencyActions: [
        relayTrace?.destinationLive?.recipient && relayTrace.destinationLive.fundsStillUntouched
          ? `FIRST CHECK: Verify if destination wallet ${relayTrace.destinationLive.recipient} (${relayTrace.destinationLive.chainName}, live balance ${relayTrace.destinationLive.liveRecipientBalanceUi} ${relayTrace.destinationLive.tokenSymbol ?? ""}) is YOUR OWN unified-balance wallet inside a multi-chain trading app/bot — if so, funds were auto-bridged, not stolen!`
          : relayTrace?.detected
            ? `Inspect the Relay cross-chain destination fill (${relayTrace.relayExplorerUrl}) to check whether the destination wallet belongs to an app you linked or an attacker.`
            : "Confirm whether you authorized this EIP-7702 smart-account batch inside a trading app or wallet.",
        "Revoking old ERC-20 approvals will NOT stop this: EIP-7702 + root-key execution requires a fresh signature from the raw private key.",
        "If you do NOT recognize the destination wallet or linked app, assume the private key is compromised — stop using this address completely and rotate to a fresh seed.",
      ],
    };
  }

  if (eip7702Tx.rootCauseCode === "EIP7702_SESSION_KEY_EXECUTION") {
    return {
      rootCause: "EIP7702_SESSION_KEY_EXECUTION",
      headline: "EIP-7702 Delegated Session/Passkey Execution",
      explanation: `${eip7702Tx.summary}${relayTrace?.detected ? ` ${relayTrace.summary}` : ""}`,
      isOldApproval: false,
      emergencyActions: [
        "Revoke the authorized Calibur secondary/session key inside your smart-account settings or undelegate EIP-7702 to 0x0000...0000.",
      ],
    };
  }

  const hasTransferFrom = incident.transfers.some(
    (t) => t.authorityType === "transfer-from"
  );
  if (hasTransferFrom) {
    return {
      rootCause: "OLD_APPROVAL_TRANSFER_FROM",
      headline: "ERC-20 Allowance / transferFrom Spend",
      explanation:
        "Tokens were pulled via ERC-20 transferFrom() using a prior or Permit2 spending allowance granted to a third-party spender.",
      isOldApproval: true,
      emergencyActions: [
        "Immediately revoke the active ERC-20 / Permit2 allowance using SolShield Wallet Detox (/wallet-detox).",
        "Because transferFrom only exploits a token approval (not the raw private key), revoking the malicious spender stops further pulls on that token.",
      ],
    };
  }

  const relayNote = relayTrace?.detected ? ` ${relayTrace.summary}` : "";
  const isSimpleOwner =
    incident.transfers.length > 0 &&
    incident.transfers.every((t) => t.authorityType === "owner");

  return {
    rootCause: isSimpleOwner ? "DIRECT_OWNER_TRANSFER" : "CONTRACT_INTERACTION",
    headline: relayTrace?.detected
      ? "Cross-Chain Relay Deposit"
      : isSimpleOwner
        ? "Direct EOA-Signed Transfer"
        : "Smart Contract Execution",
    explanation: `${
      isSimpleOwner
        ? "Funds moved via a direct transaction signed by the sender EOA."
        : `Contract execution on ${incident.networkLabel} with ${incident.transfers.length} observed transfer(s).`
    }${relayNote}`.trim(),
    isOldApproval: false,
    emergencyActions: [
      isSimpleOwner
        ? "If you did not send this transaction yourself, your private key or seed phrase is compromised — migrate all remaining assets to a brand-new wallet."
        : "Audit active ERC-20 approvals and EIP-7702 delegations in SolShield Wallet Detox (/wallet-detox).",
    ],
  };
}

export function formatForensicDossierMarkdown(
  report: Omit<UniversalTxAutopsyReport, "forensicDossierMarkdown">
): string {
  const lines: string[] = [
    `# SolShield Forensic Incident Dossier`,
    ``,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Network:** ${report.networkLabel} (${report.chainFamily.toUpperCase()})`,
    `- **Transaction Hash:** \`${report.txHash}\``,
    `- **Explorer:** ${report.explorerTxUrl}`,
    `- **Status:** ${report.status.toUpperCase()}`,
    report.blockOrSlot !== null
      ? `- **Block / Slot:** \`${report.blockOrSlot}\``
      : "",
    report.timestampIso ? `- **Timestamp (UTC):** ${report.timestampIso}` : "",
    report.affectedWallet
      ? `- **Affected Wallet:** \`${report.affectedWallet}\``
      : "",
    report.relayerOrSender
      ? `- **Outer Sender / Relayer:** \`${report.relayerOrSender}\``
      : "",
    ``,
    `## 1. Root Cause Verdict`,
    `- **Classification:** \`${report.rootCause}\``,
    `- **Headline:** ${report.rootCauseHeadline}`,
    `- **Old dApp Approval?:** ${report.isOldApproval ? "YES — ERC-20/SPL allowance abuse" : "NO — Not an old token approval"}`,
    `- **Analysis:** ${report.rootCauseExplanation}`,
  ].filter(Boolean);

  if (report.eip7702Tx && report.eip7702Tx.rootCauseCode !== "NOT_EIP7702") {
    lines.push(
      ``,
      `## 2. EIP-7702 Smart-Account Forensics`,
      `- **Type-4 SetCode Tx:** ${report.eip7702Tx.isType4 ? "Yes" : "No"}`,
      `- **Summary:** ${report.eip7702Tx.summary}`
    );
    if (report.eip7702Tx.calibur) {
      lines.push(
        `- **Calibur keyHash:** \`${report.eip7702Tx.calibur.keyHash}\` (${report.eip7702Tx.calibur.isRootKey ? "ROOT EOA PRIVATE KEY" : "Secondary/Session Key"})`,
        `- **Batched Calls:** ${report.eip7702Tx.calibur.callCount ?? "Unknown"}`
      );
    }
    for (const auth of report.eip7702Tx.authorizations) {
      lines.push(
        `- **Authorization:** chainId=${auth.chainId ?? "?"}, nonce=${auth.nonce ?? "?"}, delegate=\`${auth.address}\` (${auth.knownDelegate?.name ?? "UNVERIFIED CONTRACT"})`
      );
    }
  }

  if (report.eip7702WalletScan && report.eip7702WalletScan.delegatedCount > 0) {
    lines.push(``, `## 3. Multi-Chain EIP-7702 Wallet Status`);
    for (const st of report.eip7702WalletScan.statuses.filter(
      (s) => s.parsed.isDelegated
    )) {
      lines.push(
        `- **${st.chainName} (ID ${st.chainId}):** Delegated to \`${st.parsed.delegateAddress}\` (${st.parsed.knownDelegate?.name ?? "UNKNOWN"}) · nonce=${st.nonce ?? "?"}`
      );
    }
  }

  if (report.tronPermissionAudit?.checked) {
    lines.push(
      ``,
      `## 3. TRON Account Permission & Multisig Audit`,
      `- **Wallet:** \`${report.tronPermissionAudit.walletAddress}\``,
      `- **Multisig Hijacked?:** ${report.tronPermissionAudit.isHijacked ? "YES — CRITICAL TAKEOVER" : "NO — Solo owner intact"}`,
      `- **Owner Threshold:** ${report.tronPermissionAudit.ownerThreshold}`,
      report.tronPermissionAudit.foreignSigners.length > 0
        ? `- **Foreign Signers:** ${report.tronPermissionAudit.foreignSigners.map((a) => `\`${a}\``).join(", ")}`
        : "",
      `- **Summary:** ${report.tronPermissionAudit.summary}`
    );
  }

  if (report.relayTrace?.detected) {
    lines.push(
      ``,
      `## 4. Relay Protocol Cross-Chain Trace`,
      `- **Relay Explorer:** ${report.relayTrace.relayExplorerUrl}`,
      `- **Status:** ${report.relayTrace.status.toUpperCase()}`,
      report.relayTrace.destinationChainName
        ? `- **Destination Chain:** ${report.relayTrace.destinationChainName}`
        : "",
      report.relayTrace.destinationTxHashes[0]
        ? `- **Destination Fill Tx:** \`${report.relayTrace.destinationTxHashes[0]}\``
        : "",
      report.relayTrace.destinationLive?.recipient
        ? `- **Destination Recipient:** \`${report.relayTrace.destinationLive.recipient}\``
        : "",
      report.relayTrace.destinationLive?.liveRecipientBalanceUi !== null &&
      report.relayTrace.destinationLive?.liveRecipientBalanceUi !== undefined
        ? `- **Live Recipient Balance:** ${report.relayTrace.destinationLive.liveRecipientBalanceUi} ${report.relayTrace.destinationLive.tokenSymbol ?? ""} (${report.relayTrace.destinationLive.fundsStillUntouched ? "FUNDS STILL UNTOUCHED" : "MOVED / PARTIAL"})`
        : "",
      `- **Summary:** ${report.relayTrace.summary}`
    );
  }

  if (report.keyTransfers.length > 0) {
    lines.push(``, `## 5. Observed On-Chain Transfers`);
    for (const t of report.keyTransfers.slice(0, 12)) {
      lines.push(
        `- \`${t.amount}\` (${t.asset}): \`${t.from}\` → \`${t.to}\` [${t.authorityType}]`
      );
    }
  }

  lines.push(``, `## 6. Recommended Emergency Actions`);
  for (const act of report.emergencyActions) {
    lines.push(`- ${act}`);
  }
  lines.push(
    ``,
    `---`,
    `_Generated by SolShield Protocol (https://sol-shield.xyz) — zero-retention public RPC evidence._`
  );

  return lines.filter((l) => l !== undefined).join("\n");
}

/**
 * Formats a concise, high-signal X reply for `@usesolshield` / `@SolShieldScan` tx autopsy mentions.
 */
export function formatTxAutopsyXReply(
  report: UniversalTxAutopsyReport,
  appPublicUrl = "https://sol-shield.xyz"
): { longText: string; shortText: string } {
  const shortHash = `${report.txHash.slice(0, 8)}...${report.txHash.slice(-6)}`;
  const appBase = appPublicUrl.replace(/\/+$/, "");
  const link = `${appBase}/wallet-incident?tx=${encodeURIComponent(report.txHash)}&network=${encodeURIComponent(report.network)}`;

  const relayLine = report.relayTrace?.destinationLive?.recipient
    ? `Bridge: Relay -> ${report.relayTrace.destinationLive.chainName} (${report.relayTrace.destinationLive.recipient.slice(0, 8)}...${report.relayTrace.destinationLive.recipient.slice(-4)}${report.relayTrace.destinationLive.fundsStillUntouched ? `, STILL UNTOUCHED: ${report.relayTrace.destinationLive.liveRecipientBalanceUi} ${report.relayTrace.destinationLive.tokenSymbol ?? ""}` : ""})`
    : report.relayTrace?.detected
      ? `Bridge: Relay Depository detected -> ${report.relayTrace.relayExplorerUrl}`
      : null;

  const firstTransfer = report.keyTransfers[0]
    ? `Flow: ${report.keyTransfers[0].amount} (${report.keyTransfers[0].from.slice(0, 8)}... -> ${report.keyTransfers[0].to.slice(0, 8)}...)`
    : null;

  const longLines = [
    `SolShield On-Chain Autopsy · ${report.networkLabel} (${shortHash})`,
    ``,
    `Verdict: ${report.rootCauseHeadline}`,
    `Old Approval? ${report.isOldApproval ? "YES (revoke allowance immediately)" : "NO"}`,
    firstTransfer,
    relayLine,
    ``,
    `Next step: ${report.emergencyActions[0] ?? "Inspect receipt details below."}`,
    ``,
    `Full receipt & EIP-7702 check: ${link}`,
  ].filter(Boolean);

  const shortBase = `SolShield Autopsy (${report.networkLabel} ${shortHash}): ${report.rootCauseHeadline}. Old approval? ${report.isOldApproval ? "YES" : "NO"}.${
    report.relayTrace?.destinationLive?.recipient
      ? ` Relay -> ${report.relayTrace.destinationLive.chainName} ${report.relayTrace.destinationLive.recipient.slice(0, 6)}...${report.relayTrace.destinationLive.recipient.slice(-4)} (${report.relayTrace.destinationLive.fundsStillUntouched ? "UNTOUCHED" : "MOVED"}).`
      : report.relayTrace?.detected
        ? " Relay bridge detected."
        : ""
  } Full trace: ${link}`;

  return {
    longText: longLines.join("\n"),
    shortText: shortBase.length <= 280 ? shortBase : `${shortBase.slice(0, 276)}...`,
  };
}

/**
 * Formats an HTML forensic summary for Telegram (`@UseSolShieldBot` `/trace <tx>`).
 */
export function formatTxAutopsyTelegramHtml(
  report: UniversalTxAutopsyReport,
  appPublicUrl = "https://sol-shield.xyz"
): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const appBase = appPublicUrl.replace(/\/+$/, "");
  const link = `${appBase}/wallet-incident?tx=${encodeURIComponent(report.txHash)}&network=${encodeURIComponent(report.network)}`;

  const parts = [
    `🔬 <b>SolShield Tx Autopsy</b> · ${esc(report.networkLabel)}`,
    `<b>Tx:</b> <code>${esc(report.txHash)}</code>`,
    `<b>Root Cause:</b> ${esc(report.rootCauseHeadline)}`,
    `<b>Old dApp Approval?</b> ${report.isOldApproval ? "⚠️ YES" : "✅ NO"}`,
    ``,
    esc(report.rootCauseExplanation),
  ];

  if (report.eip7702WalletScan && report.eip7702WalletScan.delegatedCount > 0) {
    const chains = report.eip7702WalletScan.statuses
      .filter((s) => s.parsed.isDelegated)
      .map(
        (s) =>
          `${s.chainName}: ${s.parsed.knownDelegate?.name ?? s.parsed.delegateAddress}`
      )
      .join(" | ");
    parts.push(``, `<b>EIP-7702 Active Delegations:</b> ${esc(chains)}`);
  }

  if (report.tronPermissionAudit?.checked) {
    parts.push(
      ``,
      `<b>TRON Permission Audit:</b> ${report.tronPermissionAudit.isHijacked ? "🚨 MULTISIG HIJACKED" : "✅ Owner Intact"} — ${esc(report.tronPermissionAudit.summary)}`
    );
  }

  if (report.relayTrace?.detected) {
    parts.push(
      ``,
      `<b>Relay Cross-Chain:</b> ${esc(report.relayTrace.summary)}`,
      `🔗 <a href="${esc(report.relayTrace.relayExplorerUrl)}">Relay Explorer Proof</a>`
    );
  }

  parts.push(
    ``,
    `<b>Action Plan:</b>`,
    ...report.emergencyActions.slice(0, 3).map((a) => `• ${esc(a)}`),
    ``,
    `🔎 <a href="${esc(link)}">Open Full Autopsy &amp; Export Dossier</a>`
  );

  return parts.join("\n");
}

/**
 * Runs a complete universal transaction autopsy on either an EVM tx hash or Solana signature.
 */
export async function runUniversalTxAutopsy(
  rawHash: string,
  options: UniversalTxAutopsyOptions = {}
): Promise<UniversalTxAutopsyReport | null> {
  const startedAt = Date.now();
  const hash = rawHash.trim();
  const fetchImpl = options.fetchImpl ?? fetch;

  // 1. EVM Transaction Hash (0x + 64 hex)
  if (isEvmTxHash(hash)) {
    const normalizedHash = hash.toLowerCase();
    const explicitChain = options.chain ? findEvmChainKey(options.chain) : undefined;
    const chainsToTry: EvmChainKey[] = explicitChain
      ? [explicitChain]
      : PROBE_ORDER;

    let bundle: Awaited<ReturnType<typeof fetchEvmTxBundle>> = null;
    if (chainsToTry.length === 1) {
      bundle = await fetchEvmTxBundle(
        normalizedHash,
        EVM_CHAINS[chainsToTry[0]],
        5500
      );
    } else {
      const settled = await Promise.all(
        chainsToTry.map((key) =>
          fetchEvmTxBundle(normalizedHash, EVM_CHAINS[key], 4200).catch(
            () => null
          )
        )
      );
      bundle = settled.find((b) => b !== null) ?? null;
    }

    if (!bundle) return null;

    const { chain, tx, receipt, time, decimals } = bundle;
    const walletHint = options.wallet?.trim().toLowerCase() || null;
    const incident = analyzeEvmIncident(
      normalizedHash,
      chain,
      { transaction: tx, receipt, time, decimals },
      walletHint
    );

    const eip7702Tx = parseEip7702Transaction(tx);
    const rawLogs = extractRawLogs(receipt);
    const affectedWallet =
      walletHint ??
      (eip7702Tx.isType4 || eip7702Tx.calibur
        ? tx.to?.toLowerCase() ?? null
        : incident.transfers[0]?.source ?? tx.from.toLowerCase());

    const [relayTrace, eip7702WalletScan] = await Promise.all([
      traceRelayCrossChainDeposit({
        originTxHash: normalizedHash,
        logs: rawLogs,
        requestIdHint: options.requestIdHint,
        fetchImpl,
      }),
      options.scanWalletEip7702 !== false && affectedWallet
        ? inspectEip7702AcrossChains(affectedWallet, {
            timeoutMs: 3500,
            fetchImpl,
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const verdict = classifyEvmAutopsy({
      incident,
      tx,
      eip7702Tx,
      eip7702WalletScan,
      relayTrace,
    });

    const keyTransfers = incident.transfers.map((t) => ({
      asset: t.unit ?? (t.asset === "native" ? chain.nativeSymbol : "ERC20"),
      amount: incidentAmount(t, chain.nativeSymbol),
      from: t.source,
      to: t.destination,
      authorityType: t.authorityType,
    }));

    const base: Omit<UniversalTxAutopsyReport, "forensicDossierMarkdown"> = {
      txHash: normalizedHash,
      chainFamily: "evm",
      network: chain.key,
      networkLabel: chain.shortName,
      explorerTxUrl: `${chain.explorerUrl}/tx/${normalizedHash}`,
      status: incident.status,
      blockOrSlot: incident.slot,
      timestampIso: time ? new Date(time * 1000).toISOString() : null,
      rootCause: verdict.rootCause,
      rootCauseHeadline: verdict.headline,
      rootCauseExplanation: verdict.explanation,
      isOldApproval: verdict.isOldApproval,
      affectedWallet,
      relayerOrSender: tx.from.toLowerCase(),
      eip7702Tx,
      eip7702WalletScan,
      relayTrace,
      incident,
      keyTransfers,
      emergencyActions: verdict.emergencyActions,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };

    return {
      ...base,
      forensicDossierMarkdown: formatForensicDossierMarkdown(base),
    };
  }

  // 2. Solana Base58 Transaction Signature (64 bytes)
  if (validBase58(hash, 64)) {
    const rawTx = await loadIncidentTransaction(hash);
    if (!rawTx) return null;
    const incident = analyzeIncident(hash, rawTx, options.wallet?.trim() || null);
    const hasDelegate = incident.transfers.some(
      (t) => t.authorityType === "delegate"
    );
    const hasOwnerChange = incident.approvals.some(
      (a) => a.action === "change-owner"
    );

    const rootCause: AutopsyRootCause =
      incident.status !== "success"
        ? "FAILED_OR_PENDING"
        : hasDelegate
          ? "SPL_DELEGATE_TRANSFER"
          : "DIRECT_OWNER_TRANSFER";

    const headline =
      incident.status !== "success"
        ? `Solana Transaction ${incident.status.toUpperCase()}`
        : hasOwnerChange
          ? "CRITICAL: Solana Token Account Authority Reassignment"
          : hasDelegate
            ? "SPL Token Delegate Spend (Prior Delegate Approval)"
            : "Owner-Signed Solana Transaction";

    const explanation =
      hasOwnerChange
        ? "This transaction reassigned token account ownership (SetAuthority), permanently handing control of the token account to another address."
        : hasDelegate
          ? "Tokens were moved using an SPL token delegate authority rather than the main wallet owner signature."
          : `Finalized Solana transaction with ${incident.transfers.length} transfer(s) and ${incident.signers.length} signer(s).`;

    const emergencyActions = hasDelegate
      ? [
          "Revoke all active SPL / Token-2022 delegates immediately via SolShield Wallet Detox (/wallet-detox).",
        ]
      : [
          "If you did not sign this transaction, assume your Solana private key / seed phrase is compromised and move remaining assets to a brand-new wallet.",
          "Inspect any connected dApps and active SPL delegates in SolShield Wallet Detox (/wallet-detox).",
        ];

    const keyTransfers = incident.transfers.map((t) => ({
      asset: t.unit ?? (t.asset === "sol" ? "SOL" : "SPL"),
      amount: incidentAmount(t, "SOL"),
      from: t.sourceOwner ?? t.source,
      to: t.destinationOwner ?? t.destination,
      authorityType: t.authorityType,
    }));

    const base: Omit<UniversalTxAutopsyReport, "forensicDossierMarkdown"> = {
      txHash: hash,
      chainFamily: "solana",
      network: "solana",
      networkLabel: "Solana",
      explorerTxUrl: `https://solscan.io/tx/${hash}`,
      status: incident.status,
      blockOrSlot: incident.slot,
      timestampIso: incident.time
        ? new Date(incident.time * 1000).toISOString()
        : null,
      rootCause,
      rootCauseHeadline: headline,
      rootCauseExplanation: explanation,
      isOldApproval: hasDelegate,
      affectedWallet:
        options.wallet?.trim() ||
        incident.transfers[0]?.sourceOwner ||
        incident.signers[0] ||
        null,
      relayerOrSender: incident.feePayer,
      eip7702Tx: null,
      eip7702WalletScan: null,
      relayTrace: null,
      incident,
      keyTransfers,
      emergencyActions,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };

    return {
      ...base,
      forensicDossierMarkdown: formatForensicDossierMarkdown(base),
    };
  }

  // 3. TRON Mainnet 64-char hex Transaction ID (or 0x-prefixed when chain="tron")
  const tronCandidate = rawHash.trim();
  const explicitTron = options.chain?.trim().toLowerCase() === "tron";
  const normalizedTronHash = explicitTron
    ? tronCandidate.replace(/^0x/i, "").toLowerCase()
    : tronCandidate.toLowerCase();
  if (isTronTxHash(normalizedTronHash) && (explicitTron || !tronCandidate.startsWith("0x"))) {
    const bundle = await fetchTronTxBundle(normalizedTronHash, { fetchImpl });
    if (!bundle) return null;

    const prelim = analyzeTronTransaction({
      txHash: normalizedTronHash,
      tx: bundle.tx,
      info: bundle.info,
      walletHint: options.wallet,
    });

    const permissionAudit = prelim.affectedWallet
      ? await fetchTronAccountPermissions(prelim.affectedWallet, {
          fetchImpl,
          timeoutMs: 4000,
        }).catch(() => null)
      : null;

    const tronAutopsy = analyzeTronTransaction({
      txHash: normalizedTronHash,
      tx: bundle.tx,
      info: bundle.info,
      permissionAudit,
      walletHint: options.wallet,
    });

    const keyTransfers = tronAutopsy.incident.transfers.map((t) => ({
      asset: t.unit ?? (t.asset === "native" ? "TRX" : "TRC-20"),
      amount: incidentAmount(t, "TRX"),
      from: t.source,
      to: t.destination,
      authorityType: t.authorityType,
    }));

    const base: Omit<UniversalTxAutopsyReport, "forensicDossierMarkdown"> = {
      txHash: normalizedTronHash,
      chainFamily: "tron",
      network: "tron",
      networkLabel: "TRON Mainnet",
      explorerTxUrl: `${TRONSCAN_BASE}/#/transaction/${normalizedTronHash}`,
      status: tronAutopsy.incident.status,
      blockOrSlot: tronAutopsy.incident.slot,
      timestampIso: tronAutopsy.incident.time
        ? new Date(tronAutopsy.incident.time * 1000).toISOString()
        : null,
      rootCause: tronAutopsy.rootCause,
      rootCauseHeadline: tronAutopsy.headline,
      rootCauseExplanation: tronAutopsy.explanation,
      isOldApproval: tronAutopsy.isOldApproval,
      affectedWallet: tronAutopsy.affectedWallet,
      relayerOrSender: tronAutopsy.outerSender,
      eip7702Tx: null,
      eip7702WalletScan: null,
      tronPermissionAudit: tronAutopsy.permissionAudit,
      relayTrace: null,
      incident: tronAutopsy.incident,
      keyTransfers,
      emergencyActions: tronAutopsy.emergencyActions,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };

    return {
      ...base,
      forensicDossierMarkdown: formatForensicDossierMarkdown(base),
    };
  }

  return null;
}
