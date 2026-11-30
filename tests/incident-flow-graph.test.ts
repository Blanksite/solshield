import { describe, expect, it } from "vitest";
import { assetKey, flowGraph, flowTimeline, type FlowEvent } from "../src/lib/incident-flow-graph";

function move(source: string, destination: string, amount: string | null, slot=10, time: number | null=1_700_000_000): FlowEvent {
  return { signature: source + destination + slot, slot, time, transfer: {
    source, destination, amount, instruction: "1", asset: "sol", mint: null, authorityType: "unknown",
  } };
}

describe("incident flow chart", () => {
  it("merges recipients and draws branching onward payments with amounts relative to the selected asset", () => {
    const g = flowGraph([move("A","C","100"), move("B","C","2"), move("C","D","5",11), move("C","E","6",12)]);
    expect(g.columns.map(c => c.length)).toEqual([2,1,2]);
    expect(g.nodes.find(n => n.address === "C")?.events).toHaveLength(4);
    expect(g.links[0].width).toBeGreaterThan(g.links[1].width);
    expect(g.links[0].to).toBe(g.links[1].to);
  });
  it("retains self-transfers and return payments with one node per address", () => {
    const g = flowGraph([move("A","B","2"), move("B","A","1"), move("A","A",null)]);
    expect(g.nodes).toHaveLength(2);
    expect(g.links).toHaveLength(3);
    expect(g.links[1].to.stage).toBeLessThan(g.links[1].from.stage);
    expect(g.links[2].known).toBe(false);
    expect(Number.isFinite(flowGraph([move("A","A","1")]).nodes[0].x)).toBe(true);
  });
  it("counts dated transfers and keeps contracts, NFT identities and base units separate", () => {
    const t = { ...move("A","B","1").transfer, mint:"x", asset:"token" as const };
    expect(new Set([assetKey(t),assetKey({...t,mint:"y"}),assetKey({...t,tokenId:"1"}),assetKey({...t,unit:"base units"})]).size).toBe(4);
    const bins = flowTimeline([move("A","B","1",1,0),move("A","X","1",2,86400*45),move("K","B",null,3,null)]);
    expect(bins.length).toBeLessThanOrEqual(20);
    expect(bins.reduce((total,b) => total + b.count,0)).toBe(2);
  });
});
