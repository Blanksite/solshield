import { randomUUID } from "node:crypto";
import { monitorWalletLimit } from "./eligibility";
import { MailError, deliverMonitorMail, digestMail } from "./mail";
import { type Delivery, type DetoxStore, type MonitorPermission, type ReviewBatch, type ReviewLine, type Watched } from "./store";

export interface ReviewServices {
  check(wallet: Watched, original: readonly MonitorPermission[]): Promise<readonly MonitorPermission[]>;
  send(delivery: Delivery): Promise<void>;
  now(): number;
}
export async function sendDigest(delivery: Delivery): Promise<void> {
  await deliverMonitorMail(digestMail(delivery));
}

/** Runs the due reviews for one dashboard. Return true when work was picked up. */
export async function runDetoxReview(store: DetoxStore, io: ReviewServices): Promise<boolean> {
  const job = await store.claim(io.now());
  if (!job) return false;
  try {
    const limit = await monitorWalletLimit(job.owner);
    const active = await store.activeWalletIds(job.owner, limit);
    if (job.batch?.lines.some(line => !active.has(line.walletId))) {
      await store.cancelOverQuotaBatch(job, io.now());
      return true;
    }
    const due = job.wallets.filter(wallet => active.has(wallet.id));
    if (!job.batch && !due.length) {
      await store.defer(job, io.now());
      return true;
    }
    if (!job.batch) {
      const lines: ReviewLine[] = [];
      // Do not mail a partial digest. A transient RPC failure keeps the complete cohort pending.
      for (let index = 0; index < due.length; index += 4) {
        if (!await store.extend(job,io.now())) return true;
        const group = await Promise.all(due.slice(index, index + 4).map(async wallet => {
          const current = wallet.baseline.length ? await io.check(wallet, wallet.baseline) : [];
          const keys = new Set(current.map(row => row.key));
          const active = wallet.baseline.filter(permission => keys.has(permission.key));
          return { walletId: wallet.id, label: wallet.label, address: wallet.address, network: wallet.network,
            activeCount: active.length, active, reminder: wallet.reminder };
        }));
        lines.push(...group);
      }
      const batch: ReviewBatch = { id:randomUUID(),checkedAt:io.now(),lines };
      if (!await store.prepare(job,batch,io.now())) return true;
    }
    const delivery = await store.startDelivery(job,io.now());
    if (!delivery) return true;
    try { await io.send(delivery); }
    catch (error) {
      await store.deliveryError(job,io.now(),error instanceof MailError && error.rejected,delivery.priorAttempt);
      return true;
    }
    await store.delivered(job,delivery.batch,io.now());
  } catch {
    await store.defer(job,io.now());
  }
  return true;
}
