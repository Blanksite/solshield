import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "../src/app/api/privacy-check/watch/route";
import * as storage from "../src/lib/privacy-watch-store";

vi.mock("../src/lib/upstash-rest", async original => ({
  ...await original<typeof import("../src/lib/upstash-rest")>(),
  getUpstashConfig: () => null,
}));

const origin = "https://sol-shield.xyz";
const url = origin + "/api/privacy-check/watch";
const get = () => GET(new NextRequest(url, { headers: { referer: origin + "/privacy-check/watch" } }));

beforeEach(() => {
  vi.stubEnv("PRIVACY_WATCH_DB", "");
  vi.stubEnv("SOLSHIELD_REQUIRE_API_KEY", "false");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("advertises foreground mode without opening a database or starting a server session", async () => {
  const store = vi.spyOn(storage, "watchStore");
  const status = await get();
  expect(status.status).toBe(200);
  expect(status.headers.get("set-cookie")).toBeNull();
  expect(status.headers.get("cache-control")).toContain("no-store");
  expect(await status.json()).toEqual({ mode: "browser", workerOnline: false, watch: null });
  const command = await POST(new NextRequest(url, {method: "POST", headers: {origin}, body: "{}"}));
  expect(command.status).toBe(409);
  expect((await command.json()).mode).toBe("browser");
  expect(store).not.toHaveBeenCalled();
});

it("keeps a configured hosted worker independent from foreground mode", async () => {
  vi.stubEnv("PRIVACY_WATCH_DB", "configured");
  const db = new storage.WatchStore(":memory:");
  try {
    vi.spyOn(storage, "watchStore").mockReturnValue(db);
    db.heartbeat();
    const status = await get();
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ watch: null, workerOnline: true });
  } finally { db.db.close(); }
});

it("reports an outage when a configured hosted store cannot open", async () => {
  vi.stubEnv("PRIVACY_WATCH_DB", "configured");
  vi.spyOn(storage, "watchStore").mockImplementation(() => { throw new Error("Unavailable storage"); });
  expect((await get()).status).toBe(503);
});
