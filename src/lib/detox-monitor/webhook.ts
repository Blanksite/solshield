import { createHash, timingSafeEqual } from "node:crypto";
import type { DetoxDatabase } from "./db";

// A Helius delivery is only a wake-up hint. The change worker still reads the
// approvals itself before it tells anyone anything.
const MIN_GAP_MS = 60_000;
const MAX_ADDRESSES = 100;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function authorizedWebhook(header: string | null, secret: string | undefined) {
  if (!secret || !header) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(header), hash(secret));
}

export function webhookAddresses(payload: unknown): string[] {
  const found = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && SOL_ADDRESS.test(value)) found.add(value);
  };
  for (const tx of Array.isArray(payload) ? payload : []) {
    if (!tx || typeof tx !== "object") continue;
    const { feePayer, accountData } = tx as { feePayer?: unknown; accountData?: unknown };
    add(feePayer);
    for (const item of Array.isArray(accountData) ? accountData : []) add((item as { account?: unknown } | null)?.account);
  }
  return [...found].slice(0, MAX_ADDRESSES);
}

/** Bring forward the next check of opted-in wallets. Never turns alerts on. */
export async function wakeWallets(db: DetoxDatabase, addresses: string[], now: number) {
  if (!addresses.length) return 0;
  const marks = addresses.map(() => "?").join(",");
  return db.run(`UPDATE detox_changes SET next_check=? WHERE next_check>? AND (checked IS NULL OR checked<=?)
    AND wallet_id IN (SELECT id FROM detox_wallets WHERE network='solana' AND address IN (${marks}))`,
    now, now, now - MIN_GAP_MS, ...addresses);
}

/** Point the Helius webhook at every Solana wallet with change alerts on. */
export async function syncWebhookAddresses(db: DetoxDatabase, env = process.env, request: typeof fetch = fetch) {
  const { HELIUS_API_KEY: key, HELIUS_WEBHOOK_ID: id, HELIUS_WEBHOOK_SECRET: secret, SOLSHIELD_DETOX_PUBLIC_ORIGIN: origin } = env;
  if (!key || !id || !secret || !origin) return false;
  const rows = await db.all(`SELECT DISTINCT w.address FROM detox_wallets w JOIN detox_changes c ON c.wallet_id=w.id
    WHERE w.network='solana' AND c.next_check IS NOT NULL`);
  if (!rows.length) return false;
  const response = await request(`https://api-mainnet.helius-rpc.com/v0/webhooks/${encodeURIComponent(id)}?api-key=${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      webhookURL: new URL("/api/webhooks/helius", origin).href,
      webhookType: "enhanced",
      transactionTypes: ["ANY"],
      accountAddresses: rows.map(row => String(row.address)),
      authHeader: secret,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Helius webhook sync failed with status " + response.status);
  return true;
}
