import type { IncidentTransfer } from "./wallet-incident";

export type FlowEvent = { signature: string; slot: number | null; time: number | null; transfer: IncidentTransfer };
export type FlowNode = { key: string; address: string; stage: number; events: FlowEvent[]; x: number; y: number };
export type FlowLine = { key: string; from: FlowNode; to: FlowNode; events: FlowEvent[]; width: number; known: boolean };

export function shortAddress(address: string) {
  return address.length > 15 ? address.slice(0, 6) + "…" + address.slice(-5) : address;
}

export function eventKey(e: FlowEvent) { return e.signature + "/" + e.transfer.instruction; }

export function assetKey(t: IncidentTransfer) {
  if (t.asset !== "token") return "native";
  return (t.mint ?? "unknown") + "/" + (t.tokenId ?? "") + "/" + (t.unit === "base units" ? "raw" : "display");
}

export function assetName(t: IncidentTransfer, native: string) {
  if (t.asset !== "token") return native;
  const mint = t.mint ? shortAddress(t.mint) : "Unknown mint";
  return (t.tokenId !== undefined ? "NFT #" + t.tokenId : t.unit ?? "Token") + " · " + mint;
}

function magnitude(e: FlowEvent) {
  if (e.transfer.tokenId !== undefined) return 1;
  return e.transfer.amount === null ? null : Number(e.transfer.amount);
}

// A shared address gets one node even across multiple receipts. A DFS finish
// order gives cyclic return transfers a backwards curve instead of duplicating
// the account at every hop. Columns describe connectivity, not execution time.
export function flowGraph(events: FlowEvent[]) {
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLine>();
  const outgoing = new Map<string, FlowLine[]>();
  const destinations = new Set<string>();
  function node(address: string) {
    let item = nodes.get(address);
    if (!item) {
      item = { key: address, address, stage: 0, x: 0, y: 0, events: [] };
      nodes.set(address, item);
      outgoing.set(address, []);
    }
    return item;
  }
  for (const e of events) {
    const from = node(e.transfer.source), to = node(e.transfer.destination);
    const key = from.key + ">" + to.key;
    let link = links.get(key);
    if (!link) {
      link = { key, from, to, events: [], width: 0, known: true };
      links.set(key, link);
      outgoing.get(from.key)!.push(link);
    }
    link.events.push(e);
    const value = magnitude(e);
    if (value === null || !Number.isFinite(value)) link.known = false;
    else link.width += value;
    from.events.push(e);
    if (from !== to) to.events.push(e);
    destinations.add(to.key);
  }
  const seen = new Set<string>();
  const order: FlowNode[] = [];
  const all = Array.from(nodes.values());
  for (const root of [...all.filter(n => !destinations.has(n.key)), ...all]) {
    if (seen.has(root.key)) continue;
    seen.add(root.key);
    const stack = [{ node: root, index: 0 }];
    while (stack.length) {
      const head = stack[stack.length - 1];
      const next = outgoing.get(head.node.key)![head.index++];
      if (!next) {
        order.push(head.node);
        stack.pop();
      } else if (!seen.has(next.to.key)) {
        seen.add(next.to.key);
        stack.push({ node: next.to, index: 0 });
      }
    }
  }
  const ranked = new Set<string>();
  let maxStage = 0;
  for (const n of order.reverse()) {
    ranked.add(n.key);
    for (const l of outgoing.get(n.key)!) {
      if (ranked.has(l.to.key)) continue;
      l.to.stage = Math.max(l.to.stage, n.stage + 1);
      maxStage = Math.max(maxStage, l.to.stage);
    }
  }
  const columns = Array.from({ length: maxStage + 1 }, () => [] as FlowNode[]);
  for (const n of nodes.values()) columns[n.stage].push(n);
  const height = Math.max(242, Math.max(...columns.map(col => col.length)) * 49 + 76);
  const width = Math.max(680, maxStage * 215 + 136);
  columns.forEach((col, stage) => col.forEach((n, i) => {
    n.x = maxStage ? 68 + (width - 136) * stage / maxStage : width / 2;
    n.y = 48 + (height - 65) * (i + 0.5) / col.length;
  }));
  const maxValue = Math.max(0, ...Array.from(links.values(), l => l.width));
  for (const l of links.values()) l.width = l.known && maxValue > 0 ? 1.5 + 14 * Math.sqrt(l.width / maxValue) : 1.5;
  return { nodes: Array.from(nodes.values()), links: Array.from(links.values()), columns, width, height };
}

// Timeline uses counts so that unknown amounts, NFTs and decimal precision do
// not silently distort the displayed activity.
export function flowTimeline(events: FlowEvent[]) {
  const times = events.flatMap(e => e.time === null ? [] : [Math.floor(e.time / 86400)]);
  if (!times.length) return [];
  const first = Math.min(...times);
  const last = Math.max(...times);
  const daysPerBin = Math.max(1, Math.ceil((last - first + 1) / 20));
  const bins = Array.from({ length: Math.floor((last - first) / daysPerBin) + 1 }, (_, i) => ({
    start: (first + i * daysPerBin) * 86400, end: Math.min(last, first + (i + 1) * daysPerBin - 1) * 86400, count: 0,
  }));
  for (const day of times) bins[Math.floor((day - first) / daysPerBin)].count++;
  return bins;
}
