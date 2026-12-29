import type { IncidentReport } from "./wallet-incident";

export const traceNetworks = ["base", "bsc", "ethereum"] as const;
export const traceUsdc = {
  ethereum: { contract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
  base: { contract: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", decimals: 6 },
  bsc: { contract: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", decimals: 18 },
} as const;
export type TraceNetwork = (typeof traceNetworks)[number];
export type TraceDirection = "forward" | "backward";
export type TraceReceipt = { network: TraceNetwork; hash: string };
export type TraceStep = {
  label: string;
  detail: string;
  receipts: TraceReceipt[];
};
export type TracePath = {
  title: string;
  steps: TraceStep[];
  attributionUnconfirmed?: boolean;
  payout?: { amount: string; asset: string };
  /** The matched transfer on the other network. */
  arrival?: { chainId: number; hash: string; recipient: string };
};
export type TraceResult = {
  summary: string;
  paths: TracePath[];
  outcome?: { amount: string; asset: string; network: TraceNetwork; recipient: string };
  context?: TraceStep[];
  limitations: string[];
};
export type TraceAnchor = TraceReceipt & { direction: TraceDirection; instruction: string };

export function isTraceNetwork(value: unknown): value is TraceNetwork {
  return value === "base" || value === "bsc" || value === "ethereum";
}

export function traceableMovements(report: IncidentReport) {
  const cctpToken = report.network === "base" || report.network === "ethereum" ? traceUsdc[report.network].contract : null;
  return report.transfers.filter(transfer =>
    transfer.tokenId === undefined && transfer.amount !== null && Number(transfer.amount) > 0 &&
    ((cctpToken && cctpToken === transfer.mint) ||
      (!/^0x0{40}$/i.test(transfer.source) && !/^0x0{40}$/i.test(transfer.destination))) &&
    (!report.wallet || report.wallet === transfer.source || report.wallet === transfer.destination),
  );
}
