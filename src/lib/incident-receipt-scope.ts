import type { Lead } from "./incident-investigation";
import type { IncidentReport } from "./wallet-incident";

export function receiptTransfers(report: IncidentReport, lead: Lead, addresses: string[]) {
  if (report.signature !== lead.signature || report.network !== lead.network || report.status !== "success") return [];
  if (lead.origin === "provided") return report.transfers;
  const related = new Set(addresses.filter(a => report.network === "solana" ? !a.startsWith("0x") : a.startsWith("0x")));
  return report.transfers.filter(t => {
    const match = (address: string | undefined) => Boolean(address && related.has(report.network === "solana" ? address : address.toLowerCase()));
    const from = match(t.source) || match(t.sourceOwner);
    const to = match(t.destination) || match(t.destinationOwner);
    return related.size > 1 ? from && to : from || to;
  });
}
