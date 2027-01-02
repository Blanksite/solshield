import { describe, expect, it, vi } from "vitest";
import { sqliteDatabase } from "../src/lib/detox-monitor/db";
import { authorizedWebhook, syncWebhookAddresses, wakeWallets, webhookAddresses } from "../src/lib/detox-monitor/webhook";

const A = "So11111111111111111111111111111111111111112";
const B = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

async function setup() {
  const db = sqliteDatabase(":memory:");
  await db.run("CREATE TABLE detox_wallets (id TEXT PRIMARY KEY, network TEXT, address TEXT)");
  await db.run("CREATE TABLE detox_changes (wallet_id TEXT PRIMARY KEY, checked BIGINT, next_check BIGINT)");
  await db.run("INSERT INTO detox_wallets VALUES ('on','solana',?), ('off','solana',?)", A, B);
  await db.run("INSERT INTO detox_changes VALUES ('on',0,999999999), ('off',0,NULL)");
  return db;
}

describe("Helius webhook", () => {
  it("accepts only the shared secret", () => {
    expect(authorizedWebhook("s3cret", "s3cret")).toBe(true);
    expect(authorizedWebhook("nope", "s3cret")).toBe(false);
    expect(authorizedWebhook("", undefined)).toBe(false);
  });
  it("reads addresses from an enhanced delivery", () => {
    expect(webhookAddresses([{ feePayer: A, accountData: [{ account: B }, { account: "bad" }, null] }])).toEqual([A, B]);
    expect(webhookAddresses({})).toEqual([]);
  });
  it("wakes only wallets with alerts on, and not twice within a minute", async () => {
    const db = await setup();
    expect(await wakeWallets(db, [A, B], 100_000)).toBe(1);
    expect(await wakeWallets(db, [A], 100_000)).toBe(0);
    await db.run("UPDATE detox_changes SET checked=100000, next_check=999999999 WHERE wallet_id='on'");
    expect(await wakeWallets(db, [A], 130_000)).toBe(0);
    await db.close();
  });
  it("syncs only opted-in addresses", async () => {
    const db = await setup();
    const request = vi.fn(async () => new Response("{}"));
    const env = { HELIUS_API_KEY: "k", HELIUS_WEBHOOK_ID: "id", HELIUS_WEBHOOK_SECRET: "s", SOLSHIELD_DETOX_PUBLIC_ORIGIN: "https://sol-shield.xyz" };
    expect(await syncWebhookAddresses(db, env as unknown as NodeJS.ProcessEnv, request as unknown as typeof fetch)).toBe(true);
    const body = JSON.parse(String((request.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.accountAddresses).toEqual([A]);
    await db.close();
  });
});
