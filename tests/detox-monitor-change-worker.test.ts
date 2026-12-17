import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimManual, loadChanges, saveScan, toggleChangeAlerts,
} from "../src/lib/detox-monitor/change-store";
import { runChangeCheck } from "../src/lib/detox-monitor/change-worker";
import type { MonitorPermission } from "../src/lib/detox-monitor/changes";
import type { MonitorMail } from "../src/lib/detox-monitor/mail";
import { DEFAULT_REMINDER, REMINDER_DAY_MS as DAY } from "../src/lib/detox-monitor/preferences";
import { DetoxStore, RETRY_MS } from "../src/lib/detox-monitor/store";

const owner = "test-dashboard", email = "detox@example.test";
const target = { network: "base", address: "0x1234aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabc123", label: "Private name" };
const permission = { key: "erc20:token:spender", label: "USDC · spender", amount: "5000000", decimals: 6, unlimited: false };
const unlimited = { ...permission, amount: (2n ** 256n - 1n).toString(), unlimited: true };
const start = Date.UTC(2026, 11, 17), HOUR = DAY / 24;
let store: DetoxStore;
let now: number;
const scan = vi.fn<() => Promise<MonitorPermission[]>>();
const send = vi.fn<(mail: MonitorMail) => Promise<void>>();
const io = { now: () => now, scan, send, limit: vi.fn(async (_owner: string) => 2) };
const run = () => runChangeCheck(store, io);

async function watch(limit = 2, scope: "all" | "unlimited" = "all") {
  io.limit.mockResolvedValue(limit);
  const wallet = await store.addWallet(owner, target, scope === "all" ? [permission] : [], now, { ...DEFAULT_REMINDER, scope });
  const request = await store.requestEmail(owner, email, now);
  expect(await store.verifyEmail(request!.token, now)).toBe(true);
  await toggleChangeAlerts(store.db, owner, wallet.id, true, limit, now);
  return wallet;
}

async function state(id: string, limit = 2) {
  return (await loadChanges(store.db, owner, new Set([id]), limit, now)).get(id)!;
}

beforeEach(async () => {
  store = new DetoxStore(":memory:");
  await store.ready;
  now = start;
  scan.mockReset().mockResolvedValue([unlimited]);
  send.mockReset().mockResolvedValue(undefined);
  io.limit.mockReset().mockResolvedValue(2);
  vi.stubEnv("SOLSHIELD_DETOX_PUBLIC_ORIGIN", "http://localhost:3568");
  vi.stubEnv("VERCEL", undefined);
  vi.stubGlobal("fetch", () => { throw new Error("Unexpected network call"); });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await store.db.close();
});

describe("opt-in Wallet Changes checks", () => {
  it("uses the next daily UTC run on Vercel even if the previous job started late", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SOLSHIELD_DETOX_CONTINUOUS_WORKER", undefined);
    now += 12 * HOUR;
    const { id } = await watch(20);
    expect(await state(id, 20)).toMatchObject({ historyDays: 90, intervalHours: 24, nextCheckAt: start + DAY });
    now = start + DAY + 45 * 60_000;
    expect(await run()).toBe(true);
    expect(await run()).toBe(false);
    expect((await state(id, 20)).nextCheckAt).toBe(start + 2 * DAY);
    now = start + 2 * DAY + 60_000;
    expect(await run()).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([[2, 24, 7], [20, 6, 90]])("honors the schedule and history for %i slots", async (limit, hours, days) => {
    const wallet = await watch(limit);
    now += hours * HOUR - 1;
    expect(await run()).toBe(false);
    now++;
    expect((await Promise.all([run(), run()])).sort()).toEqual([false, true]);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail).toMatchObject({ to: email, key: expect.stringMatching(/^detox-change\//) });
    expect(mail.html).toContain("Review Wallet Changes");
    for (const privateField of [target.address, target.label, permission.label]) {
      expect(mail.text + mail.html).not.toContain(privateField);
    }
    expect(await state(wallet.id, limit)).toMatchObject({
      historyDays: days, alerts: true, intervalHours: hours, nextCheckAt: now + hours * HOUR,
      history: [{ changes: [{ kind: "unlimited" }] }],
    });
    const [original] = await store.terminalWallets(owner);
    expect(original.dueAt).toBe(wallet.dueAt);
    expect(original.baselinePermissions).toEqual([permission]);
    now += hours * HOUR;
    expect(await run()).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await state(wallet.id, limit)).history.map(h => h.changes.length)).toEqual([0, 1]);
    expect(await store.unsubscribe(new URL(mail.text.split("Stop all reminders: ")[1]).searchParams.get("unsubscribe")!)).toBe(true);
    expect((await state(wallet.id, limit)).alerts).toBe(false);
    now += DAY;
    expect(await run()).toBe(false);
  });

  it("queues a manual finding once without moving either schedule", async () => {
    const wallet = await watch();
    now += HOUR;
    const job = await claimManual(store.db, owner, wallet.id, 2, now);
    await saveScan(store.db, job, [unlimited], 2, now, false);
    expect((await state(wallet.id)).nextCheckAt).toBe(start + DAY);
    expect(await run()).toBe(false);
    now = start + DAY;
    await run();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toContain("2026-12-17 01:00 UTC");
    now += DAY;
    await run();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("seeds filtered or legacy watches without claiming every existing grant is new", async () => {
    const { id } = await watch(2, "unlimited");
    expect((await state(id)).lastCheckedAt).toBeNull();
    scan.mockResolvedValue([permission]);
    expect(await run()).toBe(true);
    expect((await state(id)).history).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    now += DAY;
    scan.mockResolvedValue([]);
    await run();
    expect((await state(id)).history[0].changes[0].kind).toBe("removed");
    expect(send).not.toHaveBeenCalled();
    now += DAY;
    scan.mockResolvedValue([permission]);
    await run();
    expect((await state(id)).history[0].changes[0].kind).toBe("added");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the last successful snapshot on RPC failure and retries the same email without scanning twice", async () => {
    const { id } = await watch();
    now += DAY;
    scan.mockRejectedValueOnce(new Error("offline"));
    await run();
    expect(await state(id)).toMatchObject({ history: [], lastCheckedAt: start, nextCheckAt: now + RETRY_MS });
    now += RETRY_MS;
    send.mockRejectedValueOnce(new Error("unknown"));
    await run();
    now += RETRY_MS;
    await run();
    expect(scan).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
    expect((await state(id)).history).toHaveLength(1);
  });

  it("cancels in-flight work when consent is withdrawn and deletes history with the wallet", async () => {
    const { id } = await watch();
    now += DAY;
    scan.mockImplementationOnce(async () => {
      await toggleChangeAlerts(store.db, owner, id, false, 2, now);
      return [unlimited];
    });
    await run();
    expect(send).not.toHaveBeenCalled();
    expect(await state(id)).toMatchObject({ history: [], alerts: false });
    await store.removeWallet(owner, id);
    expect(await store.db.get("SELECT 1 FROM detox_changes WHERE wallet_id=?", id)).toBeUndefined();
  });

  it("does not replay pending messages to a replacement email", async () => {
    const { id } = await watch();
    now += DAY;
    send.mockRejectedValueOnce(new Error("unknown"));
    await run();
    const replacement = await store.requestEmail(owner, "new@example.test", now);
    await store.verifyEmail(replacement!.token, now);
    now += DAY;
    expect(await run()).toBe(false);
    expect((await state(id)).alerts).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("stops scheduling changes at the due date and only exposes recent reports", async () => {
    const { id, dueAt } = await watch(20);
    now += DAY;
    await run();
    now += 8 * DAY;
    expect((await state(id)).history).toEqual([]);
    expect((await state(id, 20)).history).toHaveLength(1);
    now = dueAt;
    expect(await run()).toBe(false);
    await expect(toggleChangeAlerts(store.db, owner, id, true, 20, now)).rejects.toMatchObject({ code: "changes_conflict" });
    now += 91 * DAY;
    expect((await state(id, 20)).history).toEqual([]);
  });
});
