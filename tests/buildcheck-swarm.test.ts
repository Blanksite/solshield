import { afterEach, describe, expect, it, vi } from "vitest";
import * as browserAgent from "../src/lib/buildcheck/browser-agent";
import { runBuildCheckInvestigation } from "../src/lib/buildcheck/orchestrator";
import * as swarm from "../src/lib/buildcheck/swarm";
import { buildTechnicalText } from "../src/lib/buildcheck/technical-copy";
import type { BuildCheckStreamEvent } from "../src/lib/buildcheck/types";

const MINT = "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC";

describe("the picture of a running check", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [MINT, "address"], ["0xda4283f14b487034b90d865aac489994f2c680c4", "address"],
    ["https://arc.fun", "website"], ["sol-shield.xyz/buildcheck", "website"],
    ["https://github.com/Blanksite/solshield", "github"], ["https://x.com/usesolshield/status/1", "x"], ["@usesolshield", "x"],
    ["", null], ["   ", null],
  ])("lights up the right input for %s", (value, kind) => {
    expect(swarm.inputKind(value)).toBe(kind);
  });

  it("only shows a checker at work while it really is, and ends every one of them", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    const observe = vi.spyOn(browserAgent, "runLiveBrowserObservation");
    const events: BuildCheckStreamEvent[] = [];
    await runBuildCheckInvestigation(MINT, { enableBrowser: false, forceRefresh: true, onEvent: event => events.push(event) });
    const states = new Map<string, string[]>();
    for (const event of events) if (event.type === "checker") states.set(event.checker, [...states.get(event.checker) ?? [], event.state]);
    expect(states.get("coin")).toEqual(["working", "done"]);
    expect(states.get("wallets")).toEqual(["working", "done"]);
    // No website turned up, so the browser had nothing to open and may not claim it did.
    expect(observe).not.toHaveBeenCalled();
    expect(states.get("browser")).toEqual(["skipped"]);
    for (const [, seen] of states) expect(["done", "skipped"]).toContain(seen.at(-1));
    expect(events.findLastIndex(event => event.type === "checker")).toBeLessThan(events.findIndex(event => event.type === "verdict"));
  });

  it("speaks every site language", () => {
    const words = [
      swarm.SWARM_IDLE, swarm.SWARM_READY, swarm.SWARM_WORKING, ...swarm.SWARM_POKES, ...Object.values(swarm.SWARM_DONE), ...swarm.SWARM_STEPS.map(([, line]) => line),
      ...swarm.SWARM_CHECKERS.flatMap(row => [row.name, row.job, row.more]), ...swarm.SWARM_ANSWERS.map(row => row.more),
      "Coin address", "X post", "with Venice AI", "Not needed here", "SolShield guard. Press to say hello.", "How SolShield checks a project",
    ];
    for (const lang of ["id", "nl", "fr"] as const) {
      expect(words.filter(text => buildTechnicalText(lang, text) === text && !["Browser", "Website"].includes(text))).toEqual([]);
    }
  });
});
