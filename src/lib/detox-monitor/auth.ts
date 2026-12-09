import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import type { DetoxDatabase, DetoxQuery } from "./db";
import bs58 from "bs58";
import { validateSolanaMintAddress } from "../token-config";

export const SESSION_COOKIE = "solshield_detox_session";
export const SESSION_SECONDS = 12 * 60 * 60;
const challengeMs = 5 * 60_000;
const sessionHash = (value: string) => createHash("sha256").update(value).digest("hex");

export class DetoxAuthError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export async function issueHolderChallenge(db: DetoxDatabase, holder: string, origin: string, now = Date.now()) {
  if (!holder || validateSolanaMintAddress(holder) !== holder) throw new DetoxAuthError(400, "Invalid Solana wallet.");
  let url: URL;
  try { url = new URL(origin); } catch { throw new DetoxAuthError(400, "Invalid sign-in origin."); }
  if (url.origin !== origin || !(url.protocol === "https:" || (url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new DetoxAuthError(400, "Invalid sign-in origin.");
  const nonce = randomBytes(24).toString("hex");
  const expires = now + challengeMs;
  const message = [
    `${url.host} wants you to sign in with your Solana account:`, holder, "",
    "Sign in to your SolShield Wallet Detox dashboard. This message authorizes sign-in only.",
    "", `URI: ${origin}/wallet-detox`, "Version: 1", "Chain ID: mainnet",
    `Nonce: ${nonce}`, `Issued At: ${new Date(now).toISOString()}`, `Expiration Time: ${new Date(expires).toISOString()}`,
  ].join("\n");
  await db.transaction(async tx => {
    await tx.run("DELETE FROM detox_login_challenge WHERE expires<=?", now);
    await tx.run("DELETE FROM detox_login_session WHERE expires<=?", now);
    await tx.run("INSERT INTO detox_login_challenge VALUES(?,?,?,?,?)", nonce, holder, origin, message, expires);
  });
  return { nonce, message };
}

export async function openHolderSession(db: DetoxQuery, input: {holder: string; origin: string; nonce: string; signature: string}, now = Date.now()) {
  const invalid = () => new DetoxAuthError(401, "Invalid or expired wallet sign-in.");
  if (!/^[a-f0-9]{48}$/.test(input.nonce) || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(input.signature)) throw invalid();
  const row = await db.get("SELECT message FROM detox_login_challenge WHERE nonce=? AND holder=? AND origin=? AND expires>?",
    input.nonce, input.holder, input.origin, now);
  if (typeof row?.message !== "string") throw invalid();
  const bytes = bs58.decode(input.signature);
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), bs58.decode(input.holder)]),
    format: "der", type: "spki" });
  if (bytes.length !== 64 || !verify(null, Buffer.from(row.message), key, bytes)) throw invalid();
  // Consume once before issuing a session, including concurrent submissions.
  if (!await db.run("DELETE FROM detox_login_challenge WHERE nonce=?", input.nonce)) throw invalid();
  const token = randomBytes(32).toString("hex");
  await db.run("INSERT INTO detox_login_session VALUES(?,?,?)", sessionHash(token), input.holder, now + SESSION_SECONDS * 1000);
  return token;
}

export async function readHolderSession(db: DetoxQuery, token: string | null | undefined, now = Date.now()): Promise<string | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await db.get("SELECT holder FROM detox_login_session WHERE hashed=? AND expires>?", sessionHash(token), now);
  return typeof row?.holder === "string" ? row.holder : null;
}

export async function endHolderSession(db: DetoxQuery, token: string | null | undefined) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  await db.run("DELETE FROM detox_login_session WHERE hashed=?", sessionHash(token));
}
