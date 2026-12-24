import { setTimeout as delay } from "node:timers/promises";
import { runChangeCheck } from "../src/lib/detox-monitor/change-worker";
import { runExploitCheck } from "../src/lib/detox-monitor/exploit-worker";
import { recheckPermissions } from "../src/lib/detox-monitor/permissions";
import { detoxStore } from "../src/lib/detox-monitor/store";
import { runDetoxReview, sendDigest } from "../src/lib/detox-monitor/worker";

async function main() {
  const db = await detoxStore();
  const once = process.argv.includes("--once");
  const stopping = new AbortController();
  process.once("SIGINT",() => stopping.abort());
  process.once("SIGTERM",() => stopping.abort());
  const services = { check:recheckPermissions,send:sendDigest,now:Date.now };
  try {
    while (!stopping.signal.aborted) {
      const processed = await runExploitCheck(db) || await runDetoxReview(db,services) || await runChangeCheck(db);
      if (!processed && once) break;
      if (!processed) await delay(60_000,undefined,{signal:stopping.signal}).catch(() => undefined);
    }
  } finally { await db.db.close(); }
}
main().catch(() => { console.error("Wallet Detox reminders stopped. Check the local database and worker configuration."); process.exitCode=1; });
