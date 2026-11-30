import { finalizedMainnetRpc } from "./rings-receipt";
import { analyzeIncident, loadIncidentTransaction, validBase58 } from "./solana-incident";
import type { IncidentFlowBranch, IncidentReport, IncidentTransfer } from "./wallet-incident";

const historyLimit = 5;
type HistoryRow = { signature: string; slot: number; err: unknown };

function isHistoryRow(value: unknown): value is HistoryRow {
  if (!value || typeof value !== "object" || !("err" in value) || !("signature" in value) || !("slot" in value)) return false;
  return typeof value.signature === "string" && validBase58(value.signature, 64)
    && typeof value.slot === "number" && Number.isSafeInteger(value.slot) && value.slot >= 0;
}

async function recentHistory(address: string, until: string): Promise<HistoryRow[]> {
  const response = await finalizedMainnetRpc("getSignaturesForAddress", [address, {
    commitment: "finalized", until, limit: historyLimit + 1,
  }]);
  const rows: unknown = response.result;
  if (response.error || !Array.isArray(rows) || rows.length > historyLimit + 1 || !rows.every(isHistoryRow)) {
    throw new Error("Address history unavailable.");
  }
  return rows;
}

async function readReport(signature: string) {
  const transaction = await loadIncidentTransaction(signature);
  return transaction && analyzeIncident(signature, transaction, null);
}

export async function followIncidentTransfer(
  report: IncidentReport, instruction: string, list = recentHistory, read = readReport,
): Promise<IncidentFlowBranch | null> {
  const incoming = report.transfers.find(t => t.instruction === instruction);
  if (report.network !== "solana" || report.status !== "success" || report.slot === null ||
      !incoming || (incoming.asset === "token" && !incoming.mint)) return null;
  const anchorSlot = report.slot;
  const history = await list(incoming.destination, report.signature);
  // The slot alone cannot establish execution order within the anchor's block.
  const later = [...new Map(history.filter(row => row.slot > anchorSlot && row.signature !== report.signature)
    .map(row => [row.signature, row])).values()];
  const selected = later.slice(0, historyLimit).filter(row => row.err === null).sort((a, b) => a.slot - b.slot);
  const receipts = await Promise.allSettled(selected.map(row => read(row.signature)));
  const result: IncidentFlowBranch = { reviewed: 0, incomplete: 0, olderActivity: later.length > historyLimit, transfers: [] };
  for (const [index, outcome] of receipts.entries()) {
    const row = selected[index];
    const receipt = outcome.status === "fulfilled" ? outcome.value : null;
    if (!receipt || receipt.signature !== row.signature || receipt.slot !== row.slot || receipt.status !== "success") {
      result.incomplete++;
      continue;
    }
    result.reviewed++;
    if (receipt.notes.length) result.incomplete++;
    for (const transfer of receipt.transfers) {
      if (sameAssetLeaving(incoming, transfer)) {
        result.transfers.push({ signature: row.signature, slot: row.slot, time: receipt.time, transfer });
      }
    }
  }
  return result;
}

function sameAssetLeaving(incoming: IncidentTransfer, transfer: IncidentTransfer) {
  return transfer.source === incoming.destination && transfer.asset === incoming.asset && transfer.mint === incoming.mint;
}
