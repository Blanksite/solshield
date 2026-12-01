import { bridgeJson, readBridgeReceipt, zeroAddress, type BridgeReceipt, type BridgeReceiptReader } from "./incident-bridge-evidence";
import { cctpMintOrigin, hasCctpBurn, matchCctp } from "./incident-cctp-trace";
import { matchNearIntents } from "./incident-near-trace";
import { hasRelayDeposit, matchRelayBridge } from "./incident-relay-trace";
import { traceNetworks, type TraceAnchor, type TraceNetwork, type TracePath, type TraceStep } from "./incident-trace-types";
import type { IncidentTransfer } from "./wallet-incident";

export type TraceCandidate = { hash: string; time: number; method?: string; sentTokens?: string[] };
export type TraceHistory = (network: TraceNetwork, wallet: string, until: number) => Promise<TraceCandidate[]>;

export function createBridgeTrace(history: TraceHistory, read: BridgeReceiptReader = readBridgeReceipt, json = bridgeJson) {
  const receipts = new Map<string, Promise<BridgeReceipt | null>>();
  function cached(network: TraceNetwork, hash: string) {
    const key = network + "/" + hash;
    const recorded = receipts.get(key);
    if (recorded) return recorded;
    const reading = read(network, hash);
    receipts.set(key, reading);
    return reading;
  }

  async function resolveSource(anchor: TraceAnchor, wallet: string, mintOrigin: ReturnType<typeof cctpMintOrigin>, time: number) {
    const networks = mintOrigin ? [mintOrigin.network] : traceNetworks.filter(network => network !== anchor.network);
    const queries = await Promise.allSettled(networks.map(async network => {
      const rows = await history(network, wallet, time);
      const window = mintOrigin ? 24 * 3600 : 30 * 60;
      const priority = (item: TraceCandidate) => Number(mintOrigin
        ? /burn/i.test(item.method ?? "")
        : (item.sentTokens?.length ?? 0) > 0 || /settle|deposit/i.test(item.method ?? ""));
      const candidates = [...new Map(rows.filter(row => row.time <= time && row.time >= time - window)
        .map(row => [row.hash, row])).values()];
      const ordered = candidates.sort((a, b) => priority(b) - priority(a) || b.time - a.time);
      return Promise.allSettled(ordered.slice(0, 4).map(row => cached(network, row.hash)));
    }));
    return queries.flatMap(query => query.status === "fulfilled"
      ? query.value.flatMap(entry => entry.status === "fulfilled" && entry.value ? [entry.value] : []) : []);
  }

  async function backward(anchor: TraceAnchor, time: number): Promise<TracePath[]> {
    const receipt = await cached(anchor.network, anchor.hash);
    const movement = receipt?.transfers.find(row => row.instruction === anchor.instruction);
    if (!receipt || !movement) return [];
    const knownDestination = { receipt, movement };
    const mintOrigin = cctpMintOrigin(receipt, movement);
    if (!mintOrigin && movement.from === zeroAddress) return [];
    const wallet = mintOrigin?.wallet ?? movement.to;
    const origins = await resolveSource(anchor, wallet, mintOrigin, time);
    const found = await Promise.allSettled(origins.map(source => mintOrigin
      ? matchCctp(source, undefined, cached, json, knownDestination)
      : matchNearIntents(source, wallet, undefined, cached, json, knownDestination)));
    return found.flatMap(result => result.status === "fulfilled" ? result.value : []);
  }

  async function forward(anchor: TraceAnchor): Promise<TracePath[]> {
    const receipt = await cached(anchor.network, anchor.hash);
    const movement = receipt?.transfers.find(row => row.instruction === anchor.instruction);
    if (!receipt || !movement) return [];
    if (hasCctpBurn(receipt)) {
      const routes = await matchCctp(receipt, movement, cached, json).catch(() => []);
      if (routes.length || movement.to === zeroAddress) return routes;
    }
    if (hasRelayDeposit(receipt)) {
      const relayRoutes = await matchRelayBridge(receipt).catch(() => []);
      if (relayRoutes.length) return relayRoutes;
    }
    if (movement.from === zeroAddress || movement.to === zeroAddress) return [];
    return matchNearIntents(receipt, movement.from, movement, cached, json);
  }

  return { forward, backward };
}

export function traceWithBridge(path: TracePath, startingStep: TraceStep, inferredOrigin: boolean): TracePath {
  if (!inferredOrigin) return path;
  return {
    title: path.title + " · Earlier transfer attribution unconfirmed",
    attributionUnconfirmed: true,
    steps: [startingStep, ...path.steps],
  };
}
