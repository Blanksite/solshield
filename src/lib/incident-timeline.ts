import { incidentAmount, type IncidentNetwork, type IncidentReport, type IncidentTransfer } from "./wallet-incident";

export type Moment = { time: number; signature: string; slot: number | null };
export type WalletWindow = { address: string; family: "evm" | "solana"; first: Moment; last: Moment; label: string };
export type ActivityRow = { hash: string; chain: string; network?: IncidentNetwork; url: string; time: number; slot?: number; status: string; activity: string; detail: string; source: string };
export type ActivitySide = { rows: ActivityRow[]; status: "available" | "partial" | "unavailable"; skipped: number };
export type ActivityContext = { before: ActivitySide; after: ActivitySide; asOf: number };
export type MatchedReceipt = { report: IncidentReport; transfers: IncidentTransfer[] };

export function walletReceiptFacts(report: IncidentReport, wallet: string): string[] {
  if (report.status !== "success") return [report.status === "failed" ? "Execution failed." : "Execution has not been confirmed."];
  const matches = (address?: string | null) => Boolean(address && (report.network === "solana" ? address === wallet : address.toLowerCase() === wallet.toLowerCase()));
  const facts: string[] = [];
  for (const a of report.approvals.filter(a => matches(a.owner))) {
    facts.push([a.action === "allowance" ? (a.unlimited ? "Unlimited token allowance" : "Token allowance") : a.action,
      a.target ? "to " + a.target : "", a.mint || a.account ? "on " + (a.mint ?? a.account) : ""].filter(Boolean).join(" "));
  }
  for (const t of report.transfers) {
    const out = matches(t.source) || matches(t.sourceOwner), incoming = matches(t.destination) || matches(t.destinationOwner);
    if (out || incoming) facts.push((out && incoming ? "Self-transfer" : out ? "Sent" : "Received") + " " + incidentAmount(t,report.nativeSymbol) + (t.mint ? " · " + t.mint : ""));
  }
  return facts.length ? facts : ["No matching transfer or owner approval was decoded in this receipt."];
}

export function walletWindows(receipts: MatchedReceipt[]): WalletWindow[] {
  const indexes = new Map<string, WalletWindow>();
  for (const { report, transfers } of receipts) {
    if (report.status !== "success" || report.time === null || report.slot === null) continue;
    const family = report.network === "solana" ? "solana" : "evm";
    const moment = { time: report.time, slot: report.slot, signature: report.signature };
    for (const transfer of transfers) {
      for (const [value, label] of [[transfer.sourceOwner ?? transfer.source, "Sender"], [transfer.destinationOwner ?? transfer.destination, "Recipient"]]) {
        const address = family === "evm" ? value.toLowerCase() : value;
        const key = family + "/" + address;
        const entry = indexes.get(key);
        if (!entry) { indexes.set(key, { family, address, label, first: moment, last: moment }); continue; }
        if (label !== entry.label) entry.label = "Sender and recipient";
        const position = (m: Moment) => family === "solana" ? m.slot! : m.time;
        if (position(moment) < position(entry.first)) entry.first = moment;
        if (position(moment) > position(entry.last)) entry.last = moment;
      }
    }
  }
  return [...indexes.values()].sort((a,b) => Number(a.label === "Recipient") - Number(b.label === "Recipient"));
}
