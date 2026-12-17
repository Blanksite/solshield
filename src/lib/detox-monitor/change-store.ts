import { randomUUID } from "node:crypto";
import { comparePermissions, needsAlert, normalizedPermissions, type ChangeReport, type MonitorPermission, type WalletChanges } from "./changes";
import type { DetoxDatabase, DetoxQuery } from "./db";
import { MAX_MONITORED_WALLETS, REMINDER_DAY_MS as DAY } from "./preferences";

const HOUR = DAY / 24;
const LEASE_MS = 5 * 60_000;
const MAX_REPORTS = 90;

// The bundled Vercel cron runs at 00:00 UTC. Use the next UTC day, so a
// later start today cannot cause tomorrow's slightly earlier job to skip.
export const dailyCron = () => process.env.VERCEL === "1" && process.env.SOLSHIELD_DETOX_CONTINUOUS_WORKER !== "1";

export function changePolicy(limit: number) {
  return limit >= MAX_MONITORED_WALLETS
    ? { historyDays: 90, intervalHours: dailyCron() ? 24 : 6 }
    : { historyDays: 7, intervalHours: 24 };
}

export function nextChangeCheck(limit: number, now: number) {
  return dailyCron() ? (Math.floor(now / DAY) + 1) * DAY : now + changePolicy(limit).intervalHours * HOUR;
}

// Changes track every visible approval. This cursor must never overwrite the
// original set the user asked us to recheck for their one-time reminder.
export async function initializeChanges(tx: DetoxQuery) {
  await tx.run(`CREATE TABLE IF NOT EXISTS detox_changes (
    wallet_id TEXT PRIMARY KEY REFERENCES detox_wallets(id) ON DELETE CASCADE,
    checked BIGINT, snapshot TEXT, history TEXT NOT NULL DEFAULT '[]',
    next_check BIGINT, flagged BIGINT, pending TEXT,
    lease TEXT, lease_until BIGINT NOT NULL DEFAULT 0)`);
  await tx.run("CREATE INDEX IF NOT EXISTS detox_changes_due ON detox_changes(next_check)");
}

export async function seedChanges(tx: DetoxQuery, id: string, baseline: MonitorPermission[], now: number) {
  await tx.run("INSERT INTO detox_changes(wallet_id,checked,snapshot) VALUES (?,?,?)", id,now,JSON.stringify(baseline));
}

export async function stopChangeAlerts(tx: DetoxQuery, owner: string, id?: string) {
  await tx.run(`UPDATE detox_changes SET next_check=NULL,flagged=NULL,pending=NULL,lease=NULL,lease_until=0
    WHERE wallet_id IN (SELECT id FROM detox_wallets WHERE owner=?${id ? " AND id=?" : ""}) AND next_check IS NOT NULL`,
    owner,...(id ? [id] : []));
}

function recent(value: unknown, cutoff: number): ChangeReport[] {
  if (typeof value !== "string") return [];
  return (JSON.parse(value) as ChangeReport[]).filter(report => report.checkedAt >= cutoff);
}

export async function loadChanges(db: DetoxDatabase, owner: string, active: Set<string>, limit: number, now = Date.now()) {
  const policy = changePolicy(limit);
  const output = new Map<string,WalletChanges>();
  const rows = await db.all(`SELECT w.id,w.due,c.checked,c.next_check,c.history FROM detox_wallets w
    LEFT JOIN detox_changes c ON c.wallet_id=w.id WHERE w.owner=?`,owner);
  for (const row of rows) {
    const id = String(row.id);
    if (!active.has(id)) continue;
    const next = row.next_check == null || Number(row.due) <= now ? null : Number(row.next_check);
    output.set(id,{
      ...policy, lastCheckedAt: row.checked == null ? null : Number(row.checked),
      alerts: next !== null, nextCheckAt: next !== null && next < Number(row.due) ? next : null,
      history:recent(row.history,now - policy.historyDays * DAY),
    });
  }
  return output;
}

export type ChangeFailure = "wallet_missing" | "wallet_limit" | "changes_busy" | "changes_conflict" | "verify_required";
export class ChangeError extends Error {
  constructor(readonly code: ChangeFailure) { super(code); }
}

async function findWallet(tx: DetoxQuery, owner: string, id: string, limit: number) {
  const wallet = await tx.get("SELECT network,address,reviewed,due FROM detox_wallets WHERE owner=? AND id=?", owner,id);
  if (!wallet) throw new ChangeError("wallet_missing");
  const active = await tx.get("SELECT 1 FROM (SELECT id FROM detox_wallets WHERE owner=? ORDER BY id LIMIT ?) AS slots WHERE slots.id=?",owner,limit,id);
  if (!active) throw new ChangeError("wallet_limit");
  await tx.run("INSERT INTO detox_changes(wallet_id) VALUES (?) ON CONFLICT (wallet_id) DO NOTHING",id);
  return wallet;
}

export async function toggleChangeAlerts(db: DetoxDatabase, owner: string, id: string, enabled: boolean, limit: number, now: number) {
  return db.transaction(async tx => {
    const wallet = await findWallet(tx,owner,id,limit);
    if (!enabled) return stopChangeAlerts(tx,owner,id);
    if (wallet.reviewed != null || Number(wallet.due) <= now) throw new ChangeError("changes_conflict");
    const verified = await tx.get("SELECT 1 FROM detox_profiles WHERE owner=? AND verified IS NOT NULL AND subscription IS NOT NULL",owner);
    if (!verified) throw new ChangeError("verify_required");
    // A legacy or filtered watchlist needs a full first reading before it can alert.
    const next = nextChangeCheck(limit, now);
    await tx.run(`UPDATE detox_changes SET next_check=CASE WHEN checked IS NULL THEN CAST(? AS BIGINT) ELSE CAST(? AS BIGINT) END
      WHERE wallet_id=? AND next_check IS NULL`,dailyCron() ? next : now,next,id);
  });
}

export type ChangeNotice = { id: string; observedAt: number; firstAttempt: number };
type ChangeJob = {
  id: string; owner: string; lease: string; network: string; address: string;
  checked: number | null; previous: MonitorPermission[]; pending: ChangeNotice | null;
};

// The database transaction ends before any network call. A failed or expired
// lease cannot publish a late scan over a newer successful reading.
async function lock(tx: DetoxQuery, owner: string, id: string, wallet: Record<string,unknown>, now: number, auto: boolean): Promise<ChangeJob> {
  const row = await tx.get("SELECT * FROM detox_changes WHERE wallet_id=?",id);
  if (!row || Number(row.lease_until) > now) throw new ChangeError("changes_busy");
  const checked = row.checked == null ? null : Number(row.checked);
  if (!auto && checked !== null && row.history !== "[]" && now - checked < 60_000) throw new ChangeError("changes_busy");
  const lease = randomUUID();
  await tx.run("UPDATE detox_changes SET lease=?,lease_until=? WHERE wallet_id=?",lease,now+LEASE_MS,id);
  return {id,owner,lease,network:String(wallet.network),address:String(wallet.address),checked,
    previous:row.snapshot ? JSON.parse(String(row.snapshot)) : [],
    pending:row.pending ? JSON.parse(String(row.pending)) : null};
}

export function claimManual(db: DetoxDatabase, owner: string, id: string, limit: number, now: number) {
  return db.transaction(async tx => lock(tx,owner,id,await findWallet(tx,owner,id,limit),now,false));
}

export function claimAutomatic(db: DetoxDatabase, now: number) {
  return db.transaction(async tx => {
    const row = await tx.get(`SELECT w.id,w.owner,w.network,w.address FROM detox_changes c
      JOIN detox_wallets w ON c.wallet_id=w.id JOIN detox_profiles p ON p.owner=w.owner
      WHERE c.next_check<=? AND c.lease_until<=? AND w.reviewed IS NULL AND w.due>?
      AND p.verified IS NOT NULL AND p.subscription IS NOT NULL ORDER BY c.next_check,w.id LIMIT 1`,now,now,now);
    return row ? lock(tx,String(row.owner),String(row.id),row,now,true) : null;
  });
}

export async function saveScan(db: DetoxDatabase, job: ChangeJob, current: MonitorPermission[], limit: number, now: number, auto: boolean) {
  const policy = changePolicy(limit);
  const snapshot = normalizedPermissions(current);
  const report = job.checked === null ? null : comparePermissions(job.previous,snapshot,job.checked,now);
  return db.transaction(async tx => {
    const row = await tx.get("SELECT history,next_check,flagged FROM detox_changes WHERE wallet_id=? AND lease=? AND lease_until>?",job.id,job.lease,now);
    if (!row) throw new ChangeError("changes_conflict");
    const past = recent(row.history,now - policy.historyDays*DAY).filter(item=>item.changes.length);
    // Retain the latest result even when nothing changed, without filling the
    // timeline with identical readings or forgetting earlier changes.
    const history = report ? [report,...past].slice(0,MAX_REPORTS) : [];
    const flagged = row.flagged != null ? Number(row.flagged)
      : row.next_check != null && report?.changes.some(needsAlert) ? now : null;
    await tx.run(`UPDATE detox_changes SET checked=?,snapshot=?,history=?,flagged=? WHERE wallet_id=?`,
      now, JSON.stringify(snapshot), JSON.stringify(history),flagged, job.id);
    if (auto && flagged !== null) {
      const notice: ChangeNotice = {id:randomUUID(),observedAt:flagged,firstAttempt:now};
      await tx.run("UPDATE detox_changes SET pending=?,flagged=NULL WHERE wallet_id=?",JSON.stringify(notice),job.id);
      return notice;
    }
    await release(tx,job,auto ? nextChangeCheck(limit, now) : null);
    return null;
  });
}

export async function release(tx: DetoxQuery, job: ChangeJob, next: number | null, sent = false) {
  await tx.run(`UPDATE detox_changes SET lease=NULL,lease_until=0,
    next_check=CASE WHEN next_check IS NULL THEN NULL ELSE COALESCE(?,next_check) END,
    pending=CASE WHEN ?=1 THEN NULL ELSE pending END WHERE wallet_id=? AND lease=?`,
    next,sent ? 1 : 0,job.id,job.lease);
}
