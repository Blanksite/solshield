import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/watchdog/route";
import * as watchdog from "../src/lib/project-watchdog";

vi.mock("../src/lib/upstash-rest", async importOriginal => ({
  ...await importOriginal<typeof import("../src/lib/upstash-rest")>(),
  getUpstashConfig: () => null,
  runUpstashCommand: vi.fn(async () => null),
  runUpstashPipeline: vi.fn(async () => null),
}));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const syncKey = (i: number) => i.toString(16).padStart(24, "a");
const create = (i: number, repo: string, ip?: string) => POST(new NextRequest("https://sol-shield.xyz/api/watchdog", {
  method: "POST",
  headers: { origin: "https://sol-shield.xyz", "content-type": "application/json",
    ...(ip ? { "x-vercel-forwarded-for": ip } : {}) },
  body: JSON.stringify({ action: "add", syncKey: syncKey(i), githubRepo: repo }),
}));

it("admits new lists separately, keeps the existing list usable and fails closed when ingress identity is unavailable", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SOLSHIELD_REQUIRE_API_KEY", "false");
  const snapshot = await watchdog.probeProjectWatchdogSnapshot({});
  const probe = vi.spyOn(watchdog, "probeProjectWatchdogSnapshot").mockResolvedValue(snapshot);
  expect((await create(1, "org/alpha")).status).toBe(503);
  expect(probe).not.toHaveBeenCalled();
  for (let i = 1; i <= 4; i++) expect((await create(i, "org/alpha", "2001:db8:1234::" + i)).status).toBe(200);
  expect((await create(5, "org/alpha", "2001:db8:1234::5")).status).toBe(429);
  expect((await create(1, "org/beta", "2001:db8:1234::1")).status).toBe(200);
  expect(probe).toHaveBeenCalledTimes(5);
});
