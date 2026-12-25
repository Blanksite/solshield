import { getUpstashConfig, runUpstashPipeline, sha256HexPrefix } from "./upstash-rest";

/** Phones on one mobile network can share an address, so this leaves room for more than one person. */
export const ANSWERS_PER_ADDRESS = 60;
const DEFAULT_TOTAL = 500;

export type QuotaResult = "ok" | "yours" | "everyone";

const counts = new Map<string, number>();
let countsDay = "";

export function dailyTotal(): number {
  const configured = Number(process.env.TERMINAL_DAILY_AI_ANSWERS?.trim() || NaN);
  return Number.isSafeInteger(configured) && configured >= 0 ? configured : DEFAULT_TOTAL;
}

/** Counts in this instance first, then across all instances when Redis is set up. Returns the higher number. */
async function add(name: string, day: string): Promise<number> {
  const local = (counts.get(name) ?? 0) + 1;
  counts.set(name, local);
  if (!getUpstashConfig()) return local;
  const key = `solshield:terminal:${day}:${name}`;
  const shared = Number((await runUpstashPipeline([["INCR", key], ["EXPIRE", key, 172_800]]))?.[0]);
  return Number.isFinite(shared) ? Math.max(local, shared) : local;
}

/**
 * The terminal has its own daily budget. A rush here can't use up the AI answers of the other tools,
 * and the most it can cost in a day is known in advance.
 */
export async function takeTerminalAnswer(clientIp: string, now = new Date()): Promise<QuotaResult> {
  const day = now.toISOString().slice(0, 10);
  if (day !== countsDay) { counts.clear(); countsDay = day; }
  // Only a one-way fingerprint of the address is kept, and it expires after two days.
  if (await add("ip:" + await sha256HexPrefix(day + clientIp, 16), day) > ANSWERS_PER_ADDRESS) return "yours";
  return await add("all", day) > dailyTotal() ? "everyone" : "ok";
}
