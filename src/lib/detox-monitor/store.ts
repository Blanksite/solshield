import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { postgresDatabase, sqliteDatabase, type DetoxDatabase, type DetoxQuery } from "./db";
import { initializeChanges, seedChanges, stopChangeAlerts } from "./change-store";
import { dropExploitNotice, forgetExploitAlerts, initializeExploits } from "./exploit-store";
import { normalizedPermissions, type MonitorPermission } from "./changes";
import { MAX_MONITORED_WALLETS, DEFAULT_REMINDER, REMINDER_DAY_MS, parseReminderPreferences, reminderDueAt, sameReminder, type ReminderPreferences } from "./preferences";

const DAY = REMINDER_DAY_MS;
export const REVIEW_AFTER_MS = DEFAULT_REMINDER.interval * DAY;
export { MAX_MONITORED_WALLETS } from "./preferences";
const LEASE_MS = 5 * 60_000;
const VERIFY_TTL = DAY;
export const RETRY_MS = 15 * 60_000;
// Leave a safety margin under Resend's 24-hour idempotency retention.
export const RETRY_DELIVERY_WINDOW = 23 * 60 * 60_000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export class MonitorStoreError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export type { MonitorPermission } from "./changes";
export interface WalletInput { network: string; address: string; label: string }
export interface MonitorWallet extends WalletInput {
  id: string; dueAt: number; permissionCount: number; reviewedAt: number | null;
  permissions: MonitorPermission[]; activeCount: number | null;
  reminder: ReminderPreferences;
}
interface WalletRow extends WalletInput { id: string; due: number; reviewed: number | null; baseline: string; active: string | null; reminder: string | null }
export interface Watched extends MonitorWallet { baseline: MonitorPermission[] }
export interface ReviewLine { walletId: string; label: string; address: string; network: string; activeCount: number; active: MonitorPermission[]; reminder?: ReminderPreferences }
export interface ReviewBatch { id: string; checkedAt: number; lines: ReviewLine[] }
export interface ReviewJob { owner: string; lease: string; wallets: Watched[]; batch: ReviewBatch | null }
export interface Delivery { batch: ReviewBatch; email: string; unsubscribeToken: string; priorAttempt: boolean }

function fromRow(row: WalletRow): Watched {
  const baseline: MonitorPermission[] = JSON.parse(row.baseline);
  const permissions: MonitorPermission[] = row.active ? JSON.parse(row.active) : baseline;
  const reminder = row.reminder === null ? { ...DEFAULT_REMINDER } : parseReminderPreferences(JSON.parse(row.reminder));
  if (!reminder) throw new Error("Invalid stored wallet reminder.");
  return { id: row.id, address: row.address, network: row.network, label: row.label, dueAt: Number(row.due),
    permissionCount: baseline.length, reviewedAt: row.reviewed === null ? null : Number(row.reviewed), permissions,
    activeCount:row.active ? permissions.length : null, baseline, reminder };
}

function schedule(reminder: ReminderPreferences, now: number) {
  const due = parseReminderPreferences(reminder) && reminderDueAt(reminder, now);
  if (due === null) throw new MonitorStoreError(400, "Choose a valid reminder interval.");
  return due;
}
function safeEmail(email: string) {
  const address = email.trim();
  if (address.length > 254 || !/^[^\s@<>,;:()\[\]\\"]+@[^\s@<>,;:()\[\]\\"]+\.[^\s@<>,;:()\[\]\\"]+$/.test(address) || /[\x00-\x1f\x7f]/.test(address)) {
    throw new MonitorStoreError(400, "Enter a valid email address.");
  }
  return address;
}
export class DetoxStore {
  readonly db: DetoxDatabase;
  readonly ready: Promise<void>;
  private secret!: Uint8Array;

  constructor(location: string, schema = "wallet_detox") {
    const postgres = /^postgres(?:ql)?:[/][/]/i.test(location);
    this.db = postgres ? postgresDatabase(location, schema) : sqliteDatabase(location);
    this.ready = this.initialize(postgres ? schema : null);
  }

  private async initialize(schema: string | null) {
    const binary = schema ? "BYTEA" : "BLOB";
    await this.db.transaction(async tx => {
      if (schema) await tx.run(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await tx.run(`CREATE TABLE IF NOT EXISTS detox_settings (id INTEGER PRIMARY KEY CHECK(id=1), secret ${binary} NOT NULL)`);
      await tx.run("INSERT INTO detox_settings VALUES (1,?) ON CONFLICT (id) DO NOTHING", randomBytes(32));
      await tx.run("CREATE TABLE IF NOT EXISTS detox_verify_limits (holder_key TEXT NOT NULL, recipient_key TEXT NOT NULL, at BIGINT NOT NULL)");
      await tx.run("CREATE INDEX IF NOT EXISTS detox_verify_limits_at ON detox_verify_limits(at)");
      await tx.run(`CREATE TABLE IF NOT EXISTS detox_profiles (
        owner TEXT PRIMARY KEY, email TEXT, verified BIGINT, verify_hash TEXT UNIQUE, verify_exp BIGINT,
        requested BIGINT, subscription TEXT, unsubscribe_hash TEXT UNIQUE, lease TEXT, lease_until BIGINT DEFAULT 0,
        next_try BIGINT DEFAULT 0, batch TEXT, attempted BIGINT, uncertain INTEGER DEFAULT 0)`);
      await tx.run(`CREATE TABLE IF NOT EXISTS detox_wallets (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES detox_profiles(owner), address TEXT NOT NULL,
        network TEXT NOT NULL, label TEXT NOT NULL, baseline TEXT NOT NULL, due BIGINT NOT NULL, reviewed BIGINT, active TEXT, reminder TEXT,
        UNIQUE(owner,network,address))`);
      if (schema) {
        await tx.run("ALTER TABLE detox_wallets ADD COLUMN IF NOT EXISTS reminder TEXT");
      } else if (!(await tx.all("PRAGMA table_info(detox_wallets)")).some(column => column.name === "reminder")) {
        await tx.run("ALTER TABLE detox_wallets ADD COLUMN reminder TEXT");
      }
      await tx.run("CREATE INDEX IF NOT EXISTS detox_wallets_due ON detox_wallets(owner,reviewed,due)");
      await initializeChanges(tx);
      await initializeExploits(tx);
      await tx.run("CREATE TABLE IF NOT EXISTS detox_login_challenge (nonce TEXT PRIMARY KEY, holder TEXT NOT NULL, origin TEXT NOT NULL, message TEXT NOT NULL, expires BIGINT NOT NULL)");
      await tx.run("CREATE INDEX IF NOT EXISTS detox_challenge_expiry ON detox_login_challenge(expires)");
      await tx.run("CREATE TABLE IF NOT EXISTS detox_login_session (hashed TEXT PRIMARY KEY, holder TEXT NOT NULL, expires BIGINT NOT NULL)");
      await tx.run("CREATE INDEX IF NOT EXISTS detox_session_expiry ON detox_login_session(expires)");
      const settings = await tx.get("SELECT secret FROM detox_settings WHERE id=1");
      if (!(settings?.secret instanceof Uint8Array)) throw new Error("Wallet Detox settings could not be initialized.");
      this.secret = settings.secret;
    });
  }
  private async ensure(client: DetoxQuery, owner: string) {
    await client.run("INSERT INTO detox_profiles(owner) VALUES (?) ON CONFLICT (owner) DO NOTHING", owner);
  }
  private async watchedWallets(client: DetoxQuery, owner: string) {
    const rows = await client.all("SELECT * FROM detox_wallets WHERE owner=? ORDER BY due,id", owner) as unknown as WalletRow[];
    return rows.map(fromRow);
  }
  async activeWalletIds(owner: string, limit: number) {
    // A stable order keeps the same slots active when a reminder date changes.
    const rows = await this.db.all("SELECT id FROM detox_wallets WHERE owner=? ORDER BY id LIMIT ?", owner, limit);
    return new Set(rows.map(row => String(row.id)));
  }
  async terminalWallets(owner: string) {
    return (await this.watchedWallets(this.db, owner)).map(({baseline, ...wallet}) => ({...wallet, baselinePermissions: baseline}));
  }
  async dashboard(owner: string, now = Date.now()) {
    return this.db.transaction(async tx => {
      await this.pruneExpired(tx, now);
      const profile = await tx.get("SELECT email,verified,uncertain FROM detox_profiles WHERE owner=?", owner);
      const wallets = (await this.watchedWallets(tx, owner)).map(({baseline: _, ...wallet}) => wallet);
      return { wallets, email: profile?.email as string | null ?? null, emailVerified: profile?.verified != null,
        deliveryUnconfirmed: Boolean(profile?.uncertain) };
    });
  }
  async addWallet(owner: string, input: WalletInput, permissions: readonly MonitorPermission[], now = Date.now(), reminder: ReminderPreferences = DEFAULT_REMINDER, limit = MAX_MONITORED_WALLETS) {
    if (!input.network || !input.address || input.label.length > 64 || /[\x00-\x1f\x7f]/.test(input.label)) {
      throw new MonitorStoreError(400, "Invalid wallet or label.");
    }
    const baseline = normalizedPermissions(permissions);
    const dueAt = schedule(reminder, now);
    return this.db.transaction(async tx => {
      await this.ensure(tx, owner);
      if (await tx.get("SELECT 1 FROM detox_wallets WHERE owner=? AND network=? AND address=?", owner,input.network,input.address)) {
        throw new MonitorStoreError(409, "This wallet is already monitored on this network.");
      }
      const count = await tx.get("SELECT COUNT(*) AS n FROM detox_wallets WHERE owner=?", owner);
      if (Number(count?.n) >= limit) {
        throw new MonitorStoreError(409, `You can monitor up to ${limit} wallets.`);
      }
      const id = randomUUID();
      await tx.run("INSERT INTO detox_wallets(id,owner,network,address,label,baseline,due,reminder) VALUES (?,?,?,?,?,?,?,?)",
        id,owner,input.network,input.address,input.label,JSON.stringify(baseline),dueAt,JSON.stringify(reminder));
      // An unlimited-only review doesn't represent the entire wallet.
      if (reminder.scope === "all") await seedChanges(tx, id, baseline, now);
      return { ...input, id, dueAt, reminder, reviewedAt:null, permissionCount:baseline.length,permissions:baseline,activeCount:null };
    });
  }
  async updateWalletReminder(owner: string, previous: MonitorWallet, reminder: ReminderPreferences,
    permissions: readonly MonitorPermission[] | undefined, now = Date.now()) {
    const due = schedule(reminder, now);
    return this.db.transaction(async tx => {
      const row = await tx.get("SELECT * FROM detox_wallets WHERE owner=? AND id=? AND reviewed IS NULL", owner, previous.id);
      if (!row) return false;
      const current = fromRow(row as unknown as WalletRow);
      if (current.dueAt !== previous.dueAt || !sameReminder(current.reminder, previous.reminder)) return false;
      const profile = await tx.get("SELECT batch,attempted FROM detox_profiles WHERE owner=?", owner);
      if (profile?.attempted != null && profile.batch) {
        const batch: ReviewBatch = JSON.parse(String(profile.batch));
        if (batch.lines.some(line => line.walletId === previous.id)) return false;
      } else {
        // Revoke a worker's lease so it cannot prepare a review using the old schedule.
        await tx.run("UPDATE detox_profiles SET lease=NULL,lease_until=0,batch=NULL,next_try=0 WHERE owner=?", owner);
      }
      const baseline = permissions ? JSON.stringify(normalizedPermissions(permissions)) : String(row.baseline);
      await tx.run("UPDATE detox_wallets SET due=?,reminder=?,baseline=? WHERE owner=? AND id=?",
        due,JSON.stringify(reminder),baseline,owner,previous.id);
      return true;
    });
  }
  private async markReviewed(client: DetoxQuery, owner: string, batch: ReviewBatch) {
    for (const line of batch.lines) {
      await client.run("UPDATE detox_wallets SET reviewed=?,active=? WHERE owner=? AND id=? AND reviewed IS NULL",
        batch.checkedAt, JSON.stringify(line.active), owner, line.walletId);
      await stopChangeAlerts(client, owner, line.walletId);
    }
  }
  private async invalidate(client: DetoxQuery, owner: string) {
    const row = await client.get("SELECT batch,attempted FROM detox_profiles WHERE owner=?", owner);
    // An already dispatched batch might have reached the provider even when the response was lost.
    // Never re-send those same receipts to a different mailbox or with a fresh idempotency key.
    if (row?.batch && row.attempted != null) await this.markReviewed(client, owner,JSON.parse(String(row.batch)));
    await client.run("UPDATE detox_profiles SET lease=NULL,lease_until=0,batch=NULL,attempted=NULL,uncertain=0,next_try=0 WHERE owner=?", owner);
  }
  async removeWallet(owner: string, id: string) {
    return this.db.transaction(async tx => {
      const ok = await tx.run("DELETE FROM detox_wallets WHERE owner=? AND id=?", owner, id) > 0;
      if (ok) {
        await this.invalidate(tx, owner);
        await dropExploitNotice(tx, owner);
        await this.finishEmailIfDone(tx, owner);
      }
      return ok;
    });
  }
  private async clearEmail(client: DetoxQuery, owner: string) {
    await stopChangeAlerts(client, owner);
    await forgetExploitAlerts(client, owner);
    await client.run(`UPDATE detox_profiles SET email=NULL,verified=NULL,verify_hash=NULL,verify_exp=NULL,
      requested=NULL,subscription=NULL,unsubscribe_hash=NULL,lease=NULL,lease_until=0,batch=NULL,attempted=NULL,uncertain=0,next_try=0 WHERE owner=?`, owner);
  }
  private async finishEmailIfDone(client: DetoxQuery, owner: string) {
    if (!await client.get("SELECT 1 FROM detox_wallets WHERE owner=? AND reviewed IS NULL LIMIT 1", owner)) await this.clearEmail(client, owner);
  }
  async removeEmail(owner: string) {
    await this.db.transaction(async tx => {
      await this.invalidate(tx, owner);
      await this.clearEmail(tx, owner);
    });
  }
  async requestEmail(owner: string, supplied: string, now = Date.now()) {
    const email = safeEmail(supplied);
    return this.db.transaction(async tx => {
      if (!await tx.get("SELECT 1 FROM detox_wallets WHERE owner=? AND reviewed IS NULL LIMIT 1", owner)) {
        throw new MonitorStoreError(409,"Add a wallet awaiting review before enabling email.");
      }
      const old = await tx.get("SELECT email,verified FROM detox_profiles WHERE owner=?", owner);
      if (old?.email === email && old.verified != null) return null;
      await tx.run("DELETE FROM detox_verify_limits WHERE at<=?", now-DAY);
      const throttleKey = (s: string) => createHmac("sha256",this.secret).update(s).digest("hex");
      const holderKey = throttleKey("holder:"+owner), recipientKey = throttleKey("recipient:"+email.toLowerCase());
      const limits = await tx.get(`SELECT COUNT(*) AS n,MAX(at) AS last FROM detox_verify_limits
        WHERE holder_key=? OR recipient_key=?`, holderKey, recipientKey);
      if (Number(limits?.n) >= 5 || (limits?.last != null && now - Number(limits.last) < 60_000)) {
        throw new MonitorStoreError(429,"Please wait before requesting another verification email.");
      }
      await tx.run("INSERT INTO detox_verify_limits VALUES (?,?,?)", holderKey,recipientKey,now);
      await this.invalidate(tx, owner);
      await this.clearEmail(tx, owner);
      const token = randomBytes(32).toString("base64url");
      await tx.run("UPDATE detox_profiles SET email=?,verify_hash=?,verify_exp=?,requested=? WHERE owner=?", email,digest(token),now+VERIFY_TTL,now,owner);
      return { token };
    });
  }
  async cancelEmailRequest(owner: string, token: string) {
    await this.db.run(`UPDATE detox_profiles SET requested=NULL,email=NULL,verify_hash=NULL,verify_exp=NULL
      WHERE owner=? AND verify_hash=? AND verified IS NULL`, owner,digest(token));
  }
  private async pruneExpired(client: DetoxQuery, now: number) {
    await client.run("DELETE FROM detox_verify_limits WHERE at<=?", now-DAY);
    await client.run(`UPDATE detox_profiles SET requested=NULL,email=NULL,verify_hash=NULL,verify_exp=NULL
      WHERE verified IS NULL AND verify_exp<=?`, now);
  }
  private unsubscribeFor(owner: string, subscription: string) {
    return createHmac("sha256",this.secret).update(owner+"\n"+subscription).digest("base64url");
  }
  async changeRecipient(owner: string, walletId: string, lease: string, now: number) {
    const row = await this.db.get(`SELECT p.email,p.subscription FROM detox_profiles p
      JOIN detox_wallets w ON w.owner=p.owner JOIN detox_changes c ON c.wallet_id=w.id
      WHERE p.owner=? AND w.id=? AND w.reviewed IS NULL AND w.due>? AND p.verified IS NOT NULL
      AND c.next_check IS NOT NULL AND c.lease=? AND c.lease_until>?`, owner,walletId,now,lease,now);
    if (!row?.subscription || !row.email) return null;
    return { email:String(row.email), unsubscribeToken:this.unsubscribeFor(owner,String(row.subscription)) };
  }
  async exploitRecipient(owner: string, lease: string, now: number) {
    const row = await this.db.get(`SELECT p.email,p.subscription FROM detox_profiles p
      JOIN detox_exploits e ON e.owner=p.owner
      WHERE p.owner=? AND p.verified IS NOT NULL AND e.lease=? AND e.lease_until>?`, owner,lease,now);
    if (!row?.subscription || !row.email) return null;
    return { email:String(row.email), unsubscribeToken:this.unsubscribeFor(owner,String(row.subscription)) };
  }
  async verifyEmail(token: string, now = Date.now()) {
    if (!/^[\w-]{43}$/.test(token)) return false;
    return this.db.transaction(async tx => {
      await this.pruneExpired(tx, now);
      const row = await tx.get("SELECT owner FROM detox_profiles WHERE verify_hash=? AND verify_exp>?", digest(token),now);
      if (!row) return false;
      const owner = String(row.owner), subscription = randomUUID();
      await tx.run("UPDATE detox_profiles SET verified=?,verify_hash=NULL,verify_exp=NULL,subscription=?,unsubscribe_hash=? WHERE owner=?", now,subscription,digest(this.unsubscribeFor(owner,subscription)),owner);
      return true;
    });
  }
  async unsubscribe(token: string) {
    if (!/^[\w-]{43}$/.test(token)) return false;
    return this.db.transaction(async tx => {
      const row = await tx.get("SELECT owner FROM detox_profiles WHERE unsubscribe_hash=?", digest(token));
      if (!row) return false;
      await this.invalidate(tx, String(row.owner));
      await this.clearEmail(tx, String(row.owner));
      return true;
    });
  }
  async claim(now = Date.now()): Promise<ReviewJob | null> {
    return this.db.transaction(async tx => {
      await this.pruneExpired(tx, now);
      const row = await tx.get(`SELECT owner,batch FROM detox_profiles p WHERE lease_until<=?
        AND next_try<=? AND (batch IS NOT NULL OR EXISTS (
        SELECT 1 FROM detox_wallets w WHERE w.owner=p.owner AND reviewed IS NULL
        GROUP BY (due / 86400000) HAVING MAX(due)<=?))
        ORDER BY next_try,owner LIMIT 1`, now,now,now);
      if (!row) return null;
      const owner = String(row.owner), lease = randomUUID();
      await tx.run("UPDATE detox_profiles SET lease=?,lease_until=? WHERE owner=?", lease,now+LEASE_MS,owner);
      // Wallets due on the same UTC day share one digest. Wait for the last scheduled
      // review in that group: a solitary wallet is due exactly on schedule.
      const wallets = await tx.all(`SELECT * FROM detox_wallets WHERE owner=? AND reviewed IS NULL
        AND (due / 86400000) IN (SELECT (due / 86400000) FROM detox_wallets WHERE owner=? AND reviewed IS NULL
          GROUP BY (due / 86400000) HAVING MAX(due)<=?) ORDER BY due,id`, owner,owner,now) as unknown as WalletRow[];
      return { owner, lease, wallets: wallets.map(fromRow), batch:row.batch ? JSON.parse(String(row.batch)) : null };
    });
  }
  async extend(job: ReviewJob, now: number, client: DetoxQuery = this.db) {
    return await client.run("UPDATE detox_profiles SET lease_until=? WHERE owner=? AND lease=? AND lease_until>?", now+LEASE_MS,job.owner,job.lease,now) === 1;
  }
  async defer(job: ReviewJob, now: number, delay = RETRY_MS, client: DetoxQuery = this.db) {
    // If nothing could have reached the mail provider, refresh on-chain evidence on retry.
    // An ambiguous attempt must retain the identical provider payload.
    await client.run(`UPDATE detox_profiles SET lease=NULL,lease_until=0,next_try=?,
      batch=CASE WHEN attempted IS NULL THEN NULL ELSE batch END WHERE owner=? AND lease=?`, now+delay,job.owner,job.lease);
  }
  async cancelOverQuotaBatch(job: ReviewJob, now: number) {
    await this.db.transaction(async tx => {
      if (!await this.extend(job, now, tx)) return;
      const profile = await tx.get("SELECT attempted FROM detox_profiles WHERE owner=?", job.owner);
      await this.invalidate(tx, job.owner);
      if (profile?.attempted != null) {
        await this.finishEmailIfDone(tx, job.owner);
        await tx.run("UPDATE detox_profiles SET uncertain=1 WHERE owner=?", job.owner);
      }
    });
  }
  async prepare(job: ReviewJob, batch: ReviewBatch, now: number) {
    return this.db.transaction(async tx => {
      if (!await this.extend(job, now, tx)) return false;
      const optedIn = await tx.get("SELECT 1 FROM detox_profiles WHERE owner=? AND verified IS NOT NULL", job.owner);
      if (!optedIn || batch.lines.every(line => line.activeCount === 0)) {
        await this.markReviewed(tx, job.owner,batch);
        await this.defer(job, now, 0, tx);
        await this.finishEmailIfDone(tx, job.owner);
        return false;
      }
      await tx.run("UPDATE detox_profiles SET batch=? WHERE owner=? AND lease=?", JSON.stringify(batch),job.owner,job.lease);
      return true;
    });
  }
  async startDelivery(job: ReviewJob, now: number) {
    return this.db.transaction(async tx => {
      if (!await this.extend(job, now, tx)) return null;
      const row = await tx.get("SELECT email,subscription,batch,attempted FROM detox_profiles WHERE owner=? AND verified IS NOT NULL", job.owner);
      if (!row?.batch || !row.email || !row.subscription) return null;
      if (row.attempted != null && now-Number(row.attempted) >= RETRY_DELIVERY_WINDOW) {
        await this.markReviewed(tx, job.owner,JSON.parse(String(row.batch)));
        await this.finishEmailIfDone(tx, job.owner);
        await tx.run("UPDATE detox_profiles SET uncertain=1,batch=NULL,attempted=NULL,lease=NULL,lease_until=0 WHERE owner=?", job.owner);
        return null;
      }
      await tx.run("UPDATE detox_profiles SET attempted=COALESCE(attempted,?) WHERE owner=? AND lease=?", now, job.owner, job.lease);
      return { batch:JSON.parse(String(row.batch)),email:String(row.email),
        unsubscribeToken:this.unsubscribeFor(job.owner,String(row.subscription)), priorAttempt:row.attempted != null };
    });
  }
  async deliveryError(job: ReviewJob, now: number, definitelyRejected: boolean, priorAttempt: boolean) {
    await this.db.transaction(async tx => {
      if (definitelyRejected && !priorAttempt) await tx.run("UPDATE detox_profiles SET attempted=NULL WHERE owner=? AND lease=?", job.owner,job.lease);
      await this.defer(job, now, RETRY_MS, tx);
    });
  }
  async delivered(job: ReviewJob, batch: ReviewBatch, now: number) {
    return this.db.transaction(async tx => {
      if (!await this.extend(job, now, tx)) return false;
      await this.markReviewed(tx, job.owner,batch);
      await tx.run("UPDATE detox_profiles SET batch=NULL,attempted=NULL,next_try=?,lease=NULL,lease_until=0 WHERE owner=? AND lease=?", now,job.owner,job.lease);
      await this.finishEmailIfDone(tx, job.owner);
      return true;
    });
  }
}
let instance: DetoxStore | undefined;
export async function detoxStore() {
  if (instance) { await instance.ready; return instance; }
  const path = process.env.SOLSHIELD_DETOX_DB_PATH?.trim();
  const webRoot = /(?:^|[\\/])(?:public|\.next)(?:[\\/]|$)/i;
  if (path && process.env.VERCEL !== "1") {
    if (!isAbsolute(path) || path.startsWith("\\\\") || path.startsWith("//") || webRoot.test(path)) {
      throw new MonitorStoreError(503, "Wallet monitoring needs a private local database path.");
    }
    mkdirSync(dirname(path),{ recursive:true, mode:0o700 });
    if (webRoot.test(realpathSync(existsSync(path) ? path : dirname(path)))) throw new MonitorStoreError(503,"Use a private database directory.");
    instance = new DetoxStore(path);
  } else {
    const url = process.env.SOLSHIELD_DETOX_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim();
    if (!url || !/^postgres(?:ql)?:\/\//i.test(url)) throw new MonitorStoreError(503, "Wallet monitoring storage is unavailable.");
    instance = new DetoxStore(url);
  }
  const store = instance;
  try {
    await store.ready;
    return store;
  } catch (error) {
    instance = undefined;
    await store.db.close().catch(() => {});
    throw error;
  }
}
