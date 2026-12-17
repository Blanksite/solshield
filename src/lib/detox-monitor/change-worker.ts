import { claimAutomatic, dailyCron, nextChangeCheck, release, saveScan } from "./change-store";
import type { MonitorPermission } from "./changes";
import { monitorWalletLimit } from "./eligibility";
import { changeMail, deliverMonitorMail, type MonitorMail } from "./mail";
import { scanChanges } from "./permissions";
import { RETRY_DELIVERY_WINDOW, RETRY_MS, type DetoxStore } from "./store";

type ChangeServices = {
  now(): number;
  limit(owner: string): Promise<number>;
  scan(target: { network: string; address: string }, previous: readonly MonitorPermission[]): Promise<MonitorPermission[]>;
  send(mail: MonitorMail): Promise<unknown>;
};
const defaults: ChangeServices = { now: Date.now, limit: monitorWalletLimit, scan: scanChanges, send: deliverMonitorMail };

/** Process one opted-in wallet. Networking never holds a database transaction. */
export async function runChangeCheck(store: DetoxStore, io: ChangeServices = defaults): Promise<boolean> {
  const job = await claimAutomatic(store.db, io.now());
  if (!job) return false;
  try {
    const limit = await io.limit(job.owner);
    if (!(await store.activeWalletIds(job.owner, limit)).has(job.id)) {
      // A temporary balance lookup failure can also pause a holder slot.
      await release(store.db, job, nextChangeCheck(limit, io.now()));
      return true;
    }
    let notice = job.pending;
    if (!notice) {
      const current = await io.scan({ network: job.network, address: job.address }, job.previous);
      notice = await saveScan(store.db, job, current, limit, io.now(), true);
    }
    if (notice) {
      // Preserve the same body and idempotency key on an ambiguous delivery.
      // Never retry it beyond the provider's deduplication window.
      if (io.now() - notice.firstAttempt < RETRY_DELIVERY_WINDOW) {
        const recipient = await store.changeRecipient(job.owner, job.id, job.lease, io.now());
        if (recipient) await io.send(changeMail(recipient, job, notice));
      }
      await release(store.db, job, nextChangeCheck(limit, io.now()), true);
    }
  } catch {
    const now = io.now();
    await release(store.db, job, dailyCron() ? nextChangeCheck(0, now) : now + RETRY_MS);
  }
  return true;
}
