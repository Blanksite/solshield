import { EVM_CHAINS } from "./evm-security";
import { isEvmTxHash, loadEvmIncident } from "./evm-incident";
import { incidentPublicFetch } from "./incident-public-http";
import { historyChainIds } from "./incident-investigation";
import { incidentAmount, type IncidentReport } from "./wallet-incident";
import { isTraceNetwork, traceableMovements, type TraceAnchor, type TraceNetwork, type TraceResult } from "./incident-trace-types";
import { asRecord, evmAddress, zeroAddress } from "./incident-bridge-evidence";
import { createBridgeTrace, traceWithBridge, type TraceCandidate, type TraceHistory } from "./incident-bridge-trace";

const searchWindow = 30 * 60;
const maximumCandidates = 6;
const maximumPaths = 12;
type TraceSources = {
  read: (network: TraceNetwork, hash: string, wallet: string | null) => Promise<IncidentReport | null>;
  history: TraceHistory;
  bridge?: (history: TraceHistory) => ReturnType<typeof createBridgeTrace>;
};

export function parseTraceAnchor(body: Record<string, unknown>): TraceAnchor | null {
  const { network, hash, direction, instruction } = body;
  if (!isTraceNetwork(network) || !isEvmTxHash(hash) || (direction !== "forward" && direction !== "backward") ||
    typeof instruction !== "string" || !/^(transaction value|log [1-9]\d{0,2})$/.test(instruction)) return null;
  return { network, hash: hash.toLowerCase(), direction, instruction };
}

async function indexHistory(network: TraceNetwork, wallet: string, until: number): Promise<TraceCandidate[]> {
  const url = new URL("https://api.rabby.io/v1/user/history_list");
  url.search = new URLSearchParams({ id: wallet, chain_id: historyChainIds[network], page_count: "25", start_time: String(until + 1) }).toString();
  const response = await incidentPublicFetch(url, { cache: "no-store", signal: AbortSignal.timeout(7_000) });
  if (!response.ok) throw new Error("History index unavailable");
  const data = await response.json();
  if (!Array.isArray(data?.history_list)) throw new Error("Invalid history index response");
  return data.history_list.slice(0, 25).flatMap((entry: unknown) => {
    const row = asRecord(entry);
    if (row.chain !== historyChainIds[network] || row.is_scam || !isEvmTxHash(row.id) ||
      typeof row.time_at !== "number" || !Number.isSafeInteger(row.time_at)) return [];
    const method = asRecord(row.tx).name;
    const sends = Array.isArray(row.sends) ? row.sends.slice(0, 20) : [];
    const sentTokens = sends.map(item => evmAddress(asRecord(item).token_id)).filter((token): token is string => !!token);
    return [{ hash: row.id.toLowerCase(), time: row.time_at, method: typeof method === "string" ? method.slice(0, 50) : undefined, sentTokens }];
  });
}

const sources: TraceSources = {
  read: (network: TraceNetwork, hash: string, wallet: string | null) => loadEvmIncident(hash, EVM_CHAINS[network], wallet),
  history: indexHistory,
  bridge: createBridgeTrace,
};

export async function runIncidentTrace(anchor: TraceAnchor, evidence: TraceSources = sources): Promise<TraceResult | null> {
  const { network, hash, instruction, direction } = anchor;
  const report = await evidence.read(network, hash, null);
  if (report?.status !== "success" || report.signature !== hash || report.network !== network ||
    report.time === null || report.slot === null) return null;
  const movement = traceableMovements(report).find(transfer => transfer.instruction === instruction);
  if (!movement) return null;
  const forward = direction === "forward";
  const wallet = forward ? movement.destination : movement.source;
  const time = report.time;
  const block = report.slot;
  const start = forward ? time : time - searchWindow;
  const end = forward ? time + searchWindow : time;
  const original = {
    label: "Starting transfer", detail: incidentAmount(movement, report.nativeSymbol) + " · " + movement.source + " → " + movement.destination,
    receipts: [{ network, hash }],
  };
  const result: TraceResult = {
    summary: "Follow the selected asset " + (forward ? "after it arrived." : "back from the sender."),
    paths: [{ title: "Selected transfer", steps: [original] }],
    limitations: [
      "The wallet search checks up to six nearby receipts within 30 minutes. Bridge discovery also uses protocol records and indexed source activity.",
      "A matching wallet and token show related activity. Exact attribution needs additional evidence when funds are pooled or cross chains.",
    ],
  };
  const bridge = evidence.bridge?.(evidence.history);
  const direct = bridge && movement.asset === "token"
    ? await (forward ? bridge.forward(anchor) : bridge.backward(anchor, time)).catch(() => []) : [];
  if (direct.length) {
    return {
      summary: "The selected transfer matches a verified bridge route. Open each step to check the source and destination transactions.",
      paths: direct,
      limitations: ["Bridge payments show the on-chain recipients. Wallet ownership and activity before the deposit require separate evidence."],
    };
  }
  let history: TraceCandidate[] = [];
  if (wallet !== zeroAddress) {
    try { history = await evidence.history(network, wallet, end); }
    catch {
      result.limitations.unshift("Wallet history was unavailable. The starting receipt is still shown.");
      return result;
    }
  }
  const priority = (candidate: TraceCandidate) =>
    Number(forward && !!movement.mint && candidate.sentTokens?.includes(movement.mint));
  const candidates = [...new Map(history.filter(row => row.hash !== hash && row.time >= start && row.time <= end)
    .sort((a, b) => priority(b) - priority(a) || (forward ? a.time - b.time : b.time - a.time))
    .map(row => [row.hash, row])).values()];
  const checked = candidates.slice(0, maximumCandidates);
  const receipts = await Promise.allSettled(checked.map(row => evidence.read(network, row.hash, wallet)));
  const bridgeAnchors: TraceAnchor[] = [];
  let truncated = false;
  for (const [i, outcome] of receipts.entries()) {
    const receipt: IncidentReport | null = outcome.status === "fulfilled" ? outcome.value : null;
    if (receipt?.status !== "success" || receipt.signature !== checked[i].hash || receipt.network !== network ||
      receipt.time === null || receipt.slot === null || receipt.time < start || receipt.time > end ||
      (forward ? receipt.slot <= block : receipt.slot >= block)) continue;
    for (const transfer of traceableMovements(receipt)) {
      if (transfer.asset !== movement.asset || transfer.mint !== movement.mint ||
        (forward ? transfer.source !== wallet : transfer.destination !== wallet)) continue;
      if (result.paths.length > maximumPaths) {
        truncated = true;
        break;
      }
      const related = {
        label: forward ? "Observed later transfer" : "Observed earlier deposit",
        detail: incidentAmount(transfer, receipt.nativeSymbol) + " · " + transfer.source + " → " + transfer.destination,
        receipts: [{ network, hash: receipt.signature }],
      };
      if (bridge && forward && transfer.asset === "token" && bridgeAnchors.length < 4) {
        bridgeAnchors.push({ network, hash: receipt.signature, instruction: transfer.instruction, direction });
      }
      result.paths.push({
        title: "Related activity · attribution unconfirmed",
        attributionUnconfirmed: true,
        steps: forward ? [original, related] : [related, original],
      });
    }
  }
  const nearbyBridges = await Promise.allSettled(bridgeAnchors.map(item => bridge!.forward(item)));
  const proven = nearbyBridges.flatMap(outcome => outcome.status === "fulfilled"
    ? outcome.value.map(path => traceWithBridge(path, original, true)) : []);
  if (proven.length) {
    const unique = new Map(proven.map(path => [JSON.stringify(path.steps.slice(-2).map(step => step.receipts)), path]));
    result.paths.splice(1, 0, ...unique.values());
    result.summary = "Matching bridge receipts were found. Open each step to check the source and destination transactions.";
  } else if (bridge && movement.asset === "token") {
    result.limitations.push("No CCTP V2 or NEAR Intents route could be confirmed from the records searched.");
    if (!forward) result.limitations.push("NEAR Intents reverse lookup checks the recipient’s indexed activity on supported source chains.");
  }
  if (result.paths.length === 1) result.limitations.unshift("No matching movement was verified in the sampled receipts.");
  if (candidates.length > checked.length || receipts.some(outcome => outcome.status === "rejected")) {
    result.limitations.unshift("Some candidate receipts were outside the sample or unavailable.");
  }
  if (truncated) result.limitations.unshift("Showing the first twelve related movements.");
  return result;
}
