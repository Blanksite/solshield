import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import bs58 from "bs58";
import { expect, it, vi } from "vitest";
import { GET as cron } from "../src/app/api/cron/wallet-detox/route";
import * as auth from "../src/lib/detox-monitor/auth";
import * as permissions from "../src/lib/detox-monitor/permissions";
import * as storage from "../src/lib/detox-monitor/store";
import * as eligibility from "../src/lib/detox-monitor/eligibility";
import * as worker from "../src/lib/detox-monitor/worker";
import { digestMail } from "../src/lib/detox-monitor/mail";
import { claimManual, loadChanges, saveScan, toggleChangeAlerts } from "../src/lib/detox-monitor/change-store";

const url = process.env.DETOX_TEST_POSTGRES_URL;

it.runIf(Boolean(url))("runs authenticated 30-day reviews once across independent Postgres stores", async () => {
  const schema = "wallet_detox_test_" + randomBytes(8).toString("hex");
  const webStore = new storage.DetoxStore(url!, schema);
  const scheduledStore = new storage.DetoxStore(url!, schema);
  try {
    await Promise.all([webStore.ready, scheduledStore.ready]);
    const origin = "https://sol-shield.xyz";
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const owner = bs58.encode(publicKey.export({ type: "spki", format: "der" }).subarray(-32));
    const { nonce, message } = await auth.issueHolderChallenge(webStore.db, owner, origin);
    const signature = bs58.encode(sign(null, Buffer.from(message), privateKey));
    const challenge = { holder: owner, origin, nonce, signature };
    const signIns = await Promise.allSettled([webStore, scheduledStore].map(store =>
      auth.openHolderSession(store.db, challenge)));
    const [session] = signIns.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    expect(signIns.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await auth.readHolderSession(scheduledStore.db, session)).toBe(owner);

    const active = { key: "active", label: "Active permission" };
    const revoked = { key: "revoked", label: "Revoked permission" };
    const created = Date.now() - storage.REVIEW_AFTER_MS - 86_400_000;
    for (const [address, permission] of [["test-wallet-one", active], ["test-wallet-two", revoked]] as const) {
      await webStore.addWallet(owner, { network: "solana", address, label: address }, [permission], created);
    }
    const { token } = (await webStore.requestEmail(owner, "holder@example.test"))!;
    expect(await scheduledStore.verifyEmail(token)).toBe(true);
    expect(await webStore.verifyEmail(token)).toBe(false);

    const now = Date.now();
    const watched = await webStore.addWallet(owner, { network: "base", address: "test-wallet-three", label: "" },
      [{ ...active, amount: "50", unlimited: false }], now);
    await toggleChangeAlerts(webStore.db, owner, watched.id, true, 20, now);
    const job = await claimManual(scheduledStore.db, owner, watched.id, 20, now + 1);
    await saveScan(scheduledStore.db, job, [{ ...active, amount: "9999", unlimited: true }], 20, now + 2, false);
    const result = await loadChanges(webStore.db, owner, new Set([watched.id]), 20, now + 3);
    expect(result.get(watched.id)).toMatchObject({ alerts: true, history: [{ changes: [{ kind: "unlimited" }] }] });
    await toggleChangeAlerts(webStore.db, owner, watched.id, false, 20, now + 4);
    expect(await webStore.removeWallet(owner, watched.id)).toBe(true);

    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_MODE", "resend");
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("SOLSHIELD_DETOX_MAIL_FROM", "reminders@example.test");
    vi.spyOn(storage, "detoxStore").mockResolvedValueOnce(webStore).mockResolvedValue(scheduledStore);
    vi.spyOn(permissions, "recheckPermissions").mockImplementation(async wallet => wallet.address.endsWith("one") ? [active] : []);
    vi.spyOn(eligibility, "monitorWalletLimit").mockResolvedValue(20);
    const send = vi.spyOn(worker, "sendDigest").mockResolvedValue();
    const request = (secret?: string) => new Request(origin + "/api/cron/wallet-detox", {
      headers: secret ? { authorization: "Bearer " + secret } : {},
    });
    expect((await cron(request())).status).toBe(401);
    const responses = await Promise.all([cron(request("test-cron-secret")), cron(request("test-cron-secret"))]);
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(digestMail(send.mock.calls[0][0]).text).toContain("1 permission still active");
    const dashboard = await webStore.dashboard(owner);
    expect(dashboard.wallets.map(wallet => wallet.activeCount).sort()).toEqual([0, 1]);
    expect(dashboard.email).toBeNull();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    // Only this uniquely named, test-owned schema contains the disposable fixtures.
    try { await webStore.db.run(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { await Promise.all([webStore.db.close(), scheduledStore.db.close()]); }
  }
}, 60_000);
