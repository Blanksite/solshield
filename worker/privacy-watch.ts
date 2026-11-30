import { setTimeout as delay } from "node:timers/promises";
import { inspectWatchPage } from "../src/lib/privacy-watch";
import { watchStore } from "../src/lib/privacy-watch-store";

const store = watchStore();
let stopped = false;
process.on("SIGTERM", () => { stopped = true; });
process.on("SIGINT", () => { stopped = true; });

// Subscriptions are wake-up hints. Finalized RPC history is authoritative and
// reconciles gaps after a disconnected socket or worker restart.
let socket: WebSocket | null = null, membership = "", retryAt = 0;
function connect(addresses: string[]) {
  const members = [...addresses].sort().join(",");
  if (members === membership && (socket || Date.now() < retryAt)) return;
  const old = socket;
  socket = null;
  old?.close();
  membership = members;
  if (!members) return;
  const url = new URL(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(url);
  socket = ws;
  const topics = new Map<number, string>();
  ws.addEventListener("open", () => {
    if (socket !== ws) return;
    addresses.forEach((address, i) => ws.send(JSON.stringify({ jsonrpc: "2.0", id: i + 1,
      method: "logsSubscribe", params: [{ mentions: [address] }, { commitment: "finalized" }] })));
  });
  ws.addEventListener("message", ({ data }) => {
    if (ws !== socket || typeof data !== "string") return;
    try {
      const msg = JSON.parse(data);
      if (msg.error) { ws.close(); return; }
      if (Number.isInteger(msg.result) && addresses[msg.id - 1]) topics.set(msg.result, addresses[msg.id - 1]);
      const address = topics.get(msg.params?.subscription);
      if (msg.method === "logsNotification" && address) store.wake(address);
    } catch { /* Periodic finalized reconciliation also covers dropped hints. */ }
  });
  ws.addEventListener("error", () => { if (socket === ws) ws.close(); });
  ws.addEventListener("close", () => { if (socket === ws) { socket = null; retryAt = Date.now() + 30000; } });
}

async function run() {
  let cleanedAt = 0;
  console.log("Privacy Watch worker ready.");
  while (!stopped) {
    store.heartbeat();
    if (Date.now() - cleanedAt > 60_000) { store.cleanup(); cleanedAt = Date.now(); }
    connect(store.addresses());
    const job = store.claim();
    if (!job) { await delay(2000); continue; }
    try {
      const page = await inspectWatchPage(job.address, job.point);
      store.complete(job.address, job.lease, page);
    } catch { store.fail(job.address, job.lease); }
  }
  socket?.close();
  store.db.close();
}
run().catch(() => { console.error("Privacy Watch worker stopped. Check database access and RPC configuration."); process.exitCode = 1; });
