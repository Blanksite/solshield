import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import bs58 from "bs58";
import { issueHolderChallenge, openHolderSession, readHolderSession, endHolderSession, SESSION_SECONDS } from "../src/lib/detox-monitor/auth";
import { DetoxStore } from "../src/lib/detox-monitor/store";
import type { DetoxDatabase } from "../src/lib/detox-monitor/db";

const keys = generateKeyPairSync("ed25519");
const holder = bs58.encode(keys.publicKey.export({type:"spki", format:"der"}).subarray(-32));
const other = bs58.encode(generateKeyPairSync("ed25519").publicKey.export({type:"spki", format:"der"}).subarray(-32));
const origin = "http://localhost:3000";
const now = 1_800_000_000_000;
let db: DetoxDatabase;
async function proof() {
  const { nonce, message } = await issueHolderChallenge(db, holder, origin, now);
  return { holder, origin, nonce, signature: bs58.encode(sign(null, Buffer.from(message), keys.privateKey)) };
}
beforeEach(async () => {
  const store = new DetoxStore(":memory:");
  db = store.db;
  await store.ready;
});
afterEach(() => db.close());

describe("Wallet Detox wallet sign-in", () => {
  it("issues opaque revocable sessions to a signed wallet and expires after 12h", async () => {
    const token = await openHolderSession(db, await proof(), now);
    expect(await readHolderSession(db, token, now + 100)).toBe(holder);
    expect((await db.get("SELECT hashed FROM detox_login_session"))?.hashed).not.toBe(token);
    expect(await readHolderSession(db, holder, now)).toBeNull();
    expect(await readHolderSession(db, token, now + SESSION_SECONDS * 1000)).toBeNull();
    await endHolderSession(db, token);
    expect(await readHolderSession(db, token, now)).toBeNull();
  });
  it("rejects signatures bound to different origins or accounts, malformed signatures and expired challenges", async () => {
    const signed = await proof();
    for (const input of [{...signed, origin:"http://localhost:4000"}, {...signed, holder:other}, {...signed, signature:"1".repeat(64)}]) {
      await expect(openHolderSession(db,input,now)).rejects.toMatchObject({status:401});
    }
    await expect(openHolderSession(db,signed,now + 5*60_000)).rejects.toMatchObject({status:401});
    await expect(issueHolderChallenge(db,holder,"http://remote.example",now)).rejects.toThrow();
  });
  it("consumes a challenge exactly once across concurrent sign-ins", async () => {
    const input = await proof();
    const result = await Promise.allSettled([openHolderSession(db,input,now),openHolderSession(db,input,now)]);
    expect(result.map(r => r.status).sort()).toEqual(["fulfilled","rejected"]);
    expect((await db.all("SELECT hashed FROM detox_login_session"))).toHaveLength(1);
    await expect(openHolderSession(db,input,now)).rejects.toMatchObject({status:401});
  });
});
