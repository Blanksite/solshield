import { afterEach, describe, expect, it, vi } from "vitest";
import type { WatchedProjectRecord } from "../src/lib/project-watchdog";
import { getUpstashConfig, runUpstashCommand } from "../src/lib/upstash-rest";
import { readMonitoredProjects, saveMonitoredProjects, WatchdogStorageUnavailable } from "../src/lib/watchdog-storage";

vi.mock("../src/lib/upstash-rest", () => ({ getUpstashConfig: vi.fn(), runUpstashCommand: vi.fn() }));
const key = (i: number) => i.toString(16).padStart(24, "0");
const projects = [{ id: "demo" }] as WatchedProjectRecord[];
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

describe("Watchdog list storage", () => {
  it("retains recently used fallback lists, expires them and drops empty lists", async () => {
    vi.useFakeTimers();
    for (let i = 1; i <= 128; i++) await saveMonitoredProjects(key(i), projects);
    expect(await readMonitoredProjects(key(1))).toEqual(projects);
    await saveMonitoredProjects(key(129), projects);
    expect(await readMonitoredProjects(key(2))).toEqual([]);
    expect(await readMonitoredProjects(key(1))).toEqual(projects);
    await saveMonitoredProjects(key(1), []);
    expect(await readMonitoredProjects(key(1))).toEqual([]);
    vi.advanceTimersByTime(30 * 86400_000);
    expect(await readMonitoredProjects(key(129))).toEqual([]);
  });

  it("uses Redis as the authority, preserves existing list records and deletes the last project", async () => {
    vi.mocked(getUpstashConfig).mockReturnValue({ url: "https://example.invalid", token: "test" });
    const command = vi.mocked(runUpstashCommand);
    command.mockResolvedValueOnce([JSON.stringify(projects)]).mockResolvedValueOnce(1).mockResolvedValueOnce([null]);
    expect(await readMonitoredProjects(key(3))).toEqual(projects);
    await saveMonitoredProjects(key(3), []);
    expect(command).toHaveBeenCalledWith(["DEL", "solshield:watchdog:" + key(3)]);
    expect(await readMonitoredProjects(key(3))).toEqual([]);
    command.mockResolvedValue(null);
    await expect(readMonitoredProjects(key(3))).rejects.toBeInstanceOf(WatchdogStorageUnavailable);
    await expect(saveMonitoredProjects(key(3), projects)).rejects.toBeInstanceOf(WatchdogStorageUnavailable);
  });
});
