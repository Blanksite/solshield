import { DatabaseSync } from "node:sqlite";
import { createHmac, randomUUID } from "node:crypto";
import { clientNetworkPrefix } from "./client-network";
import { dirname, isAbsolute } from "node:path";
import { mkdirSync } from "node:fs";
import { initialCheckpoint, type Checkpoint, type WatchItem, type WatchView, type inspectWatchPage } from "./privacy-watch";

export const WATCH_LIFETIME = 30 * 86400_000;
export const PUBLIC_WATCH_LIFETIME = 86400_000;
const MAX_WALLETS = 32;
const MAX_DEVICES = 256;
const PUBLIC_WALLETS = MAX_WALLETS - 4;
const PUBLIC_DEVICES = MAX_DEVICES - 16;
const DEVICES_PER_NETWORK = 2;
type Admission = { clientIp: string; operator: boolean };

type Page = Awaited<ReturnType<typeof inspectWatchPage>>;
interface Subscription { address: string; alerts_from: number | null }
interface Wallet { address: string; point: string; checked: number; unsupported: number; last_check: number | null; issue: string | null }
export class WatchStore {
  readonly db: DatabaseSync;
  private readonly quotaSalt: Uint8Array;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS wallets(address TEXT PRIMARY KEY, point TEXT NOT NULL, due INTEGER NOT NULL,
        lease TEXT, leased_until INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0,
        unsupported INTEGER NOT NULL DEFAULT 0, last_check INTEGER, issue TEXT);
      CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
        alerts_from INTEGER, expires INTEGER NOT NULL, principal TEXT);
      CREATE INDEX IF NOT EXISTS devices_address ON devices(address);
      CREATE TABLE IF NOT EXISTS events(address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
        sig TEXT NOT NULL, slot INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(address,sig));
      CREATE TABLE IF NOT EXISTS alerts(device TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        sig TEXT NOT NULL, slot INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(device,sig));
      CREATE TABLE IF NOT EXISTS heartbeat(id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS quota_config(id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB NOT NULL);
      INSERT OR IGNORE INTO quota_config(id,salt) VALUES(1,randomblob(32));`);
    this.atomic(() => {
      if (!this.db.prepare("PRAGMA table_info(devices)").all().some(row => row.name === "principal")) {
        this.db.exec("ALTER TABLE devices ADD COLUMN principal TEXT");
        // Existing devices retain their promised expiry and continue using their cookie.
      }
      this.db.exec("CREATE INDEX IF NOT EXISTS devices_principal ON devices(principal)");
    });
    this.quotaSalt = this.db.prepare("SELECT salt FROM quota_config WHERE id=1").get()!.salt as Uint8Array;
  }
  private atomic<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  heartbeat(now = Date.now()) {
    this.db.prepare("INSERT OR REPLACE INTO heartbeat(id,at) VALUES(1,?)").run(now);
  }
  online(now = Date.now()) {
    return !!this.db.prepare("SELECT 1 FROM heartbeat WHERE id=1 AND at>?").get(now - 120_000);
  }
  cleanup(now = Date.now()) {
    this.atomic(() => {
      this.db.prepare("DELETE FROM devices WHERE expires<=?").run(now);
      this.prune();
    });
  }
  private prune() {
    this.db.exec("DELETE FROM wallets WHERE NOT EXISTS (SELECT 1 FROM devices WHERE devices.address=wallets.address)");
  }
  register(id: string, address: string, slot: number, admission: Admission, now = Date.now()) {
    return this.atomic(() => {
      this.db.prepare("DELETE FROM devices WHERE expires<=?").run(now);
      this.prune();
      const old = this.subscription(id, now);
      if (old?.address === address) return true;
      const network = clientNetworkPrefix(admission.clientIp);
      if (!admission.operator && network === "unknown") return false;
      const principal = admission.operator ? null :
        createHmac("sha256", this.quotaSalt).update(network).digest("hex");
      if (principal) {
        const others = this.db.prepare("SELECT COUNT(*) AS n FROM devices WHERE principal=? AND id<>?").get(principal,id);
        if (Number(others?.n) >= DEVICES_PER_NETWORK) return false;
      }
      const deviceLimit = admission.operator ? MAX_DEVICES : PUBLIC_DEVICES;
      if (!old && Number(this.db.prepare("SELECT COUNT(*) AS n FROM devices").get()?.n) >= deviceLimit) return false;
      const known = this.db.prepare("SELECT 1 FROM wallets WHERE address=?").get(address);
      const walletLimit = admission.operator ? MAX_WALLETS : PUBLIC_WALLETS;
      if (!known && Number(this.db.prepare("SELECT COUNT(*) AS n FROM wallets").get()?.n) >= walletLimit) {
        // Moving the only subscription off an address releases its worker slot.
        if (!old || this.db.prepare("SELECT 1 FROM devices WHERE address=? AND id<>?").get(old.address,id)) return false;
      }
      this.db.prepare("INSERT OR IGNORE INTO wallets(address,point,due) VALUES(?,?,?)")
        .run(address, JSON.stringify({ ...initialCheckpoint, startSlot: slot }), now);
      const lifetime = admission.operator ? WATCH_LIFETIME : PUBLIC_WATCH_LIFETIME;
      this.db.prepare("INSERT OR REPLACE INTO devices(id,address,expires,principal) VALUES(?,?,?,?)")
        .run(id, address, now + lifetime, principal);
      this.prune();
      return true;
    });
  }
  stop(id: string) {
    this.atomic(() => { this.db.prepare("DELETE FROM devices WHERE id=?").run(id); this.prune(); });
  }
  subscription(id: string, now = Date.now()) {
    return this.db.prepare("SELECT address,alerts_from FROM devices WHERE id=? AND expires>?").get(id, now) as unknown as Subscription | undefined;
  }
  setAlerts(id: string, address: string, from: number | null) {
    return this.atomic(() => {
      const result = this.db.prepare("UPDATE devices SET alerts_from=CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(alerts_from,?) END WHERE id=? AND address=? AND expires>?")
        .run(from, from, id, address, Date.now());
      if (result.changes !== 1) return false;
      // Include activity finalized between reading the activation slot and saving the preference.
      if (from !== null) this.db.prepare(`INSERT OR IGNORE INTO alerts(device,sig,slot,body)
        SELECT ?,sig,slot,body FROM events WHERE address=? AND slot>? AND json_extract(body,'$.preview.operation')='withdrawal'
          AND json_extract(body,'$.preview.publicWithdrawalSol') IS NOT NULL`).run(id,address,from);
      return true;
    });
  }
  view(id: string, now = Date.now()): WatchView | null {
    return this.atomic(() => {
      const device = this.subscription(id, now);
      if (!device) return null;
      const row = this.db.prepare("SELECT * FROM wallets WHERE address=?").get(device.address) as unknown as Wallet;
      const point: Checkpoint = JSON.parse(row.point);
      const read = (sql: string, key: string): WatchItem[] => this.db.prepare(sql).all(key).map(r => JSON.parse(String(r.body)));
      return { address: row.address, alertsOn: device.alerts_from !== null, lastCheck: row.last_check, issue: row.issue,
        checked: row.checked, unsupported: row.unsupported, catchingUp: !!point.pendingHead, workerOnline: this.online(now),
        history: read("SELECT body FROM events WHERE address=? ORDER BY slot DESC,sig LIMIT 100", row.address),
        alerts: read("SELECT body FROM alerts WHERE device=? ORDER BY slot DESC,sig LIMIT 100", id) };
    });
  }
  addresses() { return this.db.prepare("SELECT address FROM wallets").all().map(row => String(row.address)); }
  wake(address: string, now = Date.now()) {
    this.db.prepare("UPDATE wallets SET due=MIN(due,?) WHERE address=? AND issue IS NULL").run(now, address);
  }
  claim(now = Date.now()) {
    return this.atomic(() => {
      const row = this.db.prepare("SELECT address,point FROM wallets WHERE due<=? AND leased_until<=? ORDER BY due,address LIMIT 1").get(now, now);
      if (!row) return null;
      const lease = randomUUID(), address = String(row.address);
      this.db.prepare("UPDATE wallets SET lease=?,leased_until=? WHERE address=?").run(lease, now + 90_000, address);
      return { address, lease, point: JSON.parse(String(row.point)) as Checkpoint };
    });
  }
  fail(address: string, lease: string, now = Date.now()) {
    this.db.prepare("UPDATE wallets SET lease=NULL,leased_until=0,due=?,issue='RPC unavailable. Retrying the same page.' WHERE address=? AND lease=?")
      .run(now + 60_000, address, lease);
  }
  complete(address: string, lease: string, page: Page, now = Date.now()) {
    return this.atomic(() => {
      const updated = this.db.prepare("UPDATE wallets SET point=?,checked=checked+?,unsupported=unsupported+?,last_check=?,due=?,lease=NULL,leased_until=0,issue=NULL WHERE address=? AND lease=?")
        .run(JSON.stringify(page.checkpoint), page.checked, page.unsupported, now, now + (page.more ? 3000 : 120_000), address, lease);
      if (updated.changes !== 1) return false;
      const event = this.db.prepare("INSERT OR IGNORE INTO events(address,sig,slot,body) VALUES(?,?,?,?)");
      const alert = this.db.prepare("INSERT OR IGNORE INTO alerts(device,sig,slot,body) SELECT id,?,?,? FROM devices WHERE address=? AND expires>? AND alerts_from<?");
      for (const item of page.items) {
        const body = JSON.stringify(item);
        event.run(address,item.signature,item.slot,body);
        if (item.preview.operation === "withdrawal" && item.preview.publicWithdrawalSol) alert.run(item.signature,item.slot,body,address,now,item.slot);
      }
      this.db.prepare("DELETE FROM events WHERE address=? AND sig NOT IN (SELECT sig FROM events WHERE address=? ORDER BY slot DESC,sig LIMIT 100)").run(address,address);
      // Keep a bounded independent inbox, even when other history rolls off.
      for (const device of this.db.prepare("SELECT id FROM devices WHERE address=?").all(address)) {
        this.db.prepare("DELETE FROM alerts WHERE device=? AND sig NOT IN (SELECT sig FROM alerts WHERE device=? ORDER BY slot DESC,sig LIMIT 100)").run(device.id,device.id);
      }
      return true;
    });
  }
}

let store: WatchStore | undefined;
export function watchStore() {
  const path = process.env.PRIVACY_WATCH_DB?.trim();
  if (!path || !isAbsolute(path)) throw new Error("Privacy Watch needs a persistent database.");
  if (!store) { mkdirSync(dirname(path), { recursive: true }); store = new WatchStore(path); }
  return store;
}
