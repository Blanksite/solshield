import type { AirdropResult } from "./airdrop-check";
import type { IncidentReport } from "./wallet-incident";
import type { Brief, Finding } from "./report-agent";

const claimCoverage = {
  "link-only": "Only the domain was checked. An unsigned transaction is needed to inspect what the claim asks your wallet to do.",
  unverified: "Execution was unverified. A requested action can be decoded even when its effect cannot be confirmed.",
  partial: "The preview is incomplete. Some balance or permission changes may be missing.",
  simulated: "The simulation describes one transaction at the inspected state. A later wallet prompt can contain different instructions.",
};
const receiptCoverage = {
  success: "The network recorded successful execution. The review covers the supported instructions or events in this transaction.",
  failed: "Execution failed. The transaction may still have incurred a network fee.",
  pending: "The transaction is pending. The final receipt is needed to establish its effects.",
  "metadata-unavailable": "Execution metadata is unavailable. The receipt cannot establish what changed.",
};

export function reviewClaim(report: AirdropResult): Brief {
  const { status, domain, effects } = report;
  const findings: Finding[] = [{ check: "coverage", title: "Preview coverage", details: [claimCoverage[status]] }];
  const signals: Brief["signals"] = [status];
  const limited = status === "link-only" || status === "unverified";
  const changes = limited ? [] : effects?.effects ?? [];
  const events = limited ? [] : report.evm?.events ?? [];
  const danger = domain?.status === "TYPOSQUAT_CRITICAL" || domain?.status === "SUSPICIOUS";
  if (domain) {
    findings.push({ check: "site", title: "Claim domain", details: [domain.hostname + (danger ? " was flagged by the domain check." : " was inspected. Domain recognition alone cannot establish what a claim will request.")] });
    if (danger) signals.push("domain-warning");
  }
  if (report.warnings.length) {
    signals.push("request-warning");
    findings.push({ check: "request", title: "Request warnings", details: report.warnings });
  }
  if (report.wallet) {
    if (report.perspective === "example") signals.push("example-wallet");
    const perspective = report.perspective === "example" ? "Example address. Recheck with your own public address to see its specific effects."
      : report.perspective === "fee-payer" ? "Fee payer used for this preview." : "Address used for this preview.";
    findings.push({ check: "perspective", title: "Wallet perspective", details: [perspective + " " + report.wallet] });
  }
  const moves = changes.flatMap(effect => {
    if (effect.kind === "account-funding") return ["New account funding: " + effect.amount + " SOL · " + effect.account];
    if (effect.kind !== "balance") return [];
    return ["Balance change: " + (effect.amount ?? "unknown amount") + " " + (effect.asset ?? "unknown asset") + " · " + effect.account];
  }).concat(events.filter(e => /^(Outgoing|Incoming|Self-transfer)/.test(e)));
  if (changes.some(e => e.kind === "balance" && e.amount?.startsWith("-")) || events.some(e => e.startsWith("Outgoing"))) signals.push("outgoing");
  const permissions = changes.flatMap(effect => {
    if (effect.kind === "owner") return ["Account ownership change · " + effect.account + " → " + (effect.target ?? "unresolved")];
    if (effect.kind === "delegate") return ["Delegate limit: " + (effect.amount ?? "unresolved") + " tokens · " + (effect.target ?? "unresolved delegate")];
    return [];
  }).concat(events.filter(e => /^(Approval|Collection approval)/.test(e)));
  if (permissions.length) signals.push("permission-change");
  const available = !limited && !!(effects || report.evm);
  findings.push({ check: "movement", title: "Asset movement", details: moves.length ? moves : [available ? "No supported movements appeared in the inspected effects. Native value and other requested actions may also appear under request warnings." : "No asset movement can be confirmed from this preview."] });
  findings.push({ check: "permission", title: "Token permissions", details: permissions.length ? permissions : [available ? "No supported permission change appeared in the inspected effects." : "Token permission changes could not be verified."] });
  if (!limited && effects && effects.feeLamports !== null) findings.push({ check: "fee", title: "Estimated network fee", details: [effects.feeLamports + " lamports · " + (effects.feePaidByWallet ? "paid by the inspected address." : "paid by another address.")] });
  const next = danger ? "Stop here and confirm the claim domain through the project's official channel."
    : status === "link-only" ? "Open Transaction data and paste the unsigned request to check transfers and permissions."
    : permissions.length ? "Compare the proposed authority and allowance with the access you intended to grant."
    : status !== "simulated" ? "Get a complete preview of the unsigned request before deciding whether to sign."
    : "Compare these effects with the final wallet prompt, including the asset, amount and destination.";
  return { findings, signals, next };
}

export function incidentScope(report: IncidentReport) {
  const wallet = report.wallet;
  return {
    transfers: report.transfers.filter(t => !wallet || [t.source, t.destination, t.sourceOwner, t.destinationOwner, t.authority, t.mint].includes(wallet)),
    approvals: report.approvals.filter(a => !wallet || [a.account, a.owner, a.target].includes(wallet)),
    balances: report.balances.filter(b => !wallet || [b.account, b.owner].includes(wallet)),
  };
}
const approvalNames = {
  approve: "Delegate approved", revoke: "Delegate revoked", "change-owner": "Account owner changed",
  allowance: "Allowance recorded", "nft-approval": "NFT approval recorded", "operator-approved": "Collection operator approved", "operator-revoked": "Collection operator revoked",
};
export function reviewIncident(report: IncidentReport): Brief {
  const { wallet, status } = report;
  const findings: Finding[] = [{ check: "coverage", title: "Receipt evidence", details: [receiptCoverage[status], ...report.notes] }];
  const signals: Brief["signals"] = [status];
  const absent = !!wallet && !report.walletObserved;
  if (wallet) {
    if (absent) signals.push("wallet-absent");
    findings.push({ check: "perspective", title: "Selected address", details: [wallet + (absent ? " does not appear in the returned evidence." : " appears in the returned evidence.")] });
  }
  if (report.fee !== null) findings.push({ check: "fee", title: "Transaction fee", details: [report.fee + " " + report.nativeSymbol + (report.feePayer ? " · fee payer " + report.feePayer : "")] });
  if (status !== "success" || absent) return { findings, signals, next: absent ? "Check that the address, transaction and network match your wallet history." : status === "pending" ? "Check again after the transaction settles." : "Inspect the execution status in the explorer before attributing any asset movement." };
  const { transfers, approvals, balances } = incidentScope(report);
  if (transfers.length) signals.push("transfers");
  if (approvals.length) signals.push("permission-change");
  const delegated = transfers.filter(t => t.authorityType === "delegate" || t.authorityType === "transfer-from");
  if (delegated.some(t => t.authorityType === "delegate")) signals.push("delegate-used");
  const movements = transfers.map(t => {
    const amount = t.tokenId !== undefined ? "NFT #" + t.tokenId : (t.amount ?? "Unknown amount") + " " + (t.unit ?? (t.asset === "token" ? "tokens" : report.nativeSymbol));
    return t.instruction + " · " + amount + " · " + t.source + " → " + t.destination;
  });
  const deltas = balances.map(b => "Net change: " + b.delta + " " + (b.mint ?? report.nativeSymbol) + " · " + b.account);
  findings.push({ check: "movement", title: "Transfers and net changes", details: movements.length || deltas.length ? [...movements, ...deltas] : ["No supported transfer or balance change appeared for this scope."] });
  findings.push({ check: "permission", title: "Permission changes", details: approvals.length ? approvals.map(a =>
    a.instruction + " · " + approvalNames[a.action] + (a.target ? " · " + a.target : "") + (a.unlimited ? " · unlimited" : a.amount !== undefined ? " · " + a.amount + " " + (a.unit ?? "tokens") : "")) : ["No supported permission change appeared in this receipt. Earlier approvals may still exist."] });
  findings.push({ check: "authority", title: "Who authorized the action?", details: [
    ...delegated.map(t => t.instruction + " · " + (t.authorityType === "delegate" ? "SPL delegate" : "Direct transferFrom caller") + (t.authority ? " · " + t.authority : "")),
    ...report.signers.map(s => (report.network === "solana" ? "Signer · " : "Transaction sender · ") + s),
    "A signature identifies a signing address. It cannot establish which site someone opened or who controlled the key.",
  ] });
  const next = approvals.length || delegated.length ? "Check current permissions for the affected owner. A historical approval may have changed since this transaction."
    : "Compare the recorded destination and amount with your wallet history and keep the receipt for reference.";
  return { findings, signals, next };
}
