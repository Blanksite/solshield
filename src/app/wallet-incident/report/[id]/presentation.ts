import type { SharedIncidentReport } from "../../../../lib/incident-share-store";
import { incidentAmount, type IncidentReport, type IncidentTransfer } from "../../../../lib/wallet-incident";

export function shortRef(ref: string) {
  return ref.length > 18 ? ref.slice(0, 8) + "…" + ref.slice(-6) : ref;
}

export function receiptLink(report: IncidentReport) {
  return report.explorerBase + "/tx/" + encodeURIComponent(report.signature);
}

export function bscTraceLink(report: IncidentReport) {
  return report.network === "bsc" ? "https://bsctrace.com/tx/" + encodeURIComponent(report.signature) : null;
}

export function receiptTime(seconds: number | null) {
  return seconds === null ? "Block time unavailable" : formatUtc(new Date(seconds * 1000));
}

export function formatUtc(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZone: "UTC",
  }).format(date) + " UTC";
}

export function reportSummary(report: SharedIncidentReport) {
  const networks = [...new Set(report.receipts.map(r => r.networkLabel))];
  const count = report.receipts.length;
  const valuation = report.valuation;
  return { networks, receiptCount: count + (count === 1 ? " receipt" : " receipts"),
    description: valuation
      ? "An estimated $" + valuation.estimatedUsd + " in " + valuation.transferCount + " direct token transfers on " +
        networks.join(" and ") + " went to " + valuation.recipient + "."
      : count + (count === 1 ? " transaction receipt on " : " transaction receipts on ") +
      networks.join(", ") + ". Follow the transfers and open their on-chain evidence." };
}

export function previewReceipt(report: SharedIncidentReport) {
  const selected = report.featuredReceipt;
  return report.receipts.find(r => r.network === selected?.network && r.signature === selected.signature) ??
    report.receipts.find(r => r.status === "success" && r.transfers.length > 0) ?? report.receipts[0];
}

export function previewAmount(transfer: IncidentTransfer, nativeSymbol: string) {
  const label = incidentAmount(transfer, nativeSymbol);
  // A shortened number can look like a smaller transfer. Keep this an exact
  // amount or point readers to the receipt when a raw integer is too long.
  if (label.length > 36) return transfer.tokenId !== undefined ? "NFT transfer · ID in receipt" : "Transfer amount in receipt";
  return label.replace(/^\d+(?=\.|\s|$)/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
}

export function reportOrigin(host: string | null) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_PUBLIC_URL;
  if (configured && URL.canParse(configured)) {
    const url = new URL(configured);
    if (!url.username && !url.password && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) {
      return url.origin;
    }
  }
  if (process.env.NODE_ENV === "development" && host && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) {
    return "http://" + host;
  }
  return "https://sol-shield.xyz";
}
