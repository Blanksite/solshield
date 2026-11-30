import bs58 from "bs58";
import { initialCheckpoint, type Checkpoint, type WatchItem } from "./privacy-watch-page";

const dbName = "solshield-privacy-watch";
const storeName = "watches";
const recordKey = "publicnode-v1";
export const WATCH_TTL_MS = 24 * 60 * 60 * 1000;

export type LocalWatch = {
  id: string; address: string; expires: number; checkpoint: Checkpoint;
  history: WatchItem[]; alerts: WatchItem[]; alertsFrom: number | null;
  checked: number; unsupported: number; lastCheck: number | null;
  issue: string | null; failures: number; nextCheck: number; lease: string | null;
};
type Page = {items: WatchItem[]; checkpoint: Checkpoint; checked: number; unsupported: number; more: boolean};

export function validWatchAddress(text: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) && bs58.decode(text).length === 32;
}
export function createLocalWatch(id: string, address: string, slot: number, now: number): LocalWatch {
  return {id, address, expires: now + WATCH_TTL_MS, checkpoint:{...initialCheckpoint, startSlot:slot},
    history:[], alerts:[], alertsFrom:null, checked:0, unsupported:0, lastCheck:null,
    issue:null, failures:0, nextCheck:now, lease:null};
}
export function activeWatch(value: LocalWatch | null, now: number): LocalWatch | null {
  return value && value.expires > now ? value : null;
}
export function claimLocalPage(current: LocalWatch | null, lease: string, now: number): LocalWatch | null {
  if (!current || current.nextCheck > now) return current;
  return {...current, lease, nextCheck: now + 65_000};
}
function newest(existing: WatchItem[], items: WatchItem[]): WatchItem[] {
  const unique = new Map(existing.map(item => [item.signature, item]));
  for (const item of items) unique.set(item.signature, item);
  return [...unique.values()].sort((a,b) => b.slot-a.slot || a.signature.localeCompare(b.signature)).slice(0,100);
}
function eligible(items: WatchItem[], from: number | null) {
  return from === null ? [] : items.filter(item => item.slot > from && item.preview.operation === "withdrawal" &&
    item.preview.publicWithdrawalSol != null);
}
export function setLocalAlerts(watch: LocalWatch, from: number | null): LocalWatch {
  const alertsFrom = from === null ? null : watch.alertsFrom ?? from;
  return {...watch, alertsFrom, alerts: newest(watch.alerts, eligible(watch.history, alertsFrom))};
}
export function completeLocalPage(current: LocalWatch | null, lease: string, page: Page, now: number): LocalWatch | null {
  if (!current || current.lease !== lease) return current;
  return {...current, lease:null, nextCheck:now+(page.more ? 4000 : 30_000),
    history:newest(current.history, page.items), alerts:newest(current.alerts, eligible(page.items, current.alertsFrom)),
    checked:current.checked+page.checked, unsupported:current.unsupported+page.unsupported,
    checkpoint:page.checkpoint, lastCheck:now, issue:null, failures:0};
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve,reject) => {
      const opening = indexedDB.open(dbName, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(storeName);
      opening.onsuccess = () => {
        const db = opening.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      opening.onerror = () => reject(opening.error);
    }).catch(reason => { database = undefined; throw reason; });
  }
  return database;
}

/** One read/write transaction coordinates checkpoints, preferences and Stop across same-origin tabs. */
export async function editLocalWatch(edit: (current: LocalWatch | null) => LocalWatch | null): Promise<LocalWatch | null> {
  const db = await openDatabase();
  return new Promise((resolve,reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    const records = transaction.objectStore(storeName);
    const request = records.get(recordKey);
    let result: LocalWatch | null;
    request.onsuccess = () => {
      const saved: LocalWatch | null = request.result ?? null;
      try {
        result = edit(activeWatch(saved, Date.now()));
        if (result !== saved) {
          if (result) records.put(result, recordKey);
          else records.delete(recordKey);
        }
      } catch (reason) { transaction.abort(); reject(reason); }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage is unavailable."));
  });
}