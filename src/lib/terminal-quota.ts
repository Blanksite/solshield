import { getUpstashConfig, runUpstashPipeline, sha256HexPrefix } from "./upstash-rest";

/** Phones on one mobile network can share an address, so this leaves room for more than one person. */
export const ANSWERS_PER_ADDRESS = 60;
const DEFAULT_TOTAL = 500;
/** A picture costs more to read than a question. */
export const IMAGES_PER_ADDRESS = 15;
const DEFAULT_IMAGE_TOTAL = 150;
/** Following money asks public indexes dozens of questions, so it has a budget too. */
export const TRAILS_PER_ADDRESS = 25;
const DEFAULT_TRAIL_TOTAL = 400;
/** Perisai picks one step at a time. This is about a dozen stories a day for one person. */
export const STEPS_PER_ADDRESS = 80;
const DEFAULT_STEP_TOTAL = 900;

/** Explaining a pasted command, on the page Before You Run It. */
export const COMMANDS_PER_ADDRESS = 40;
const DEFAULT_COMMAND_TOTAL = 400;

export type QuotaResult = "ok" | "yours" | "everyone";

const counts = new Map<string, number>();
let countsDay = "";

function configured(value: string | undefined, fallback: number): number {
  const number = Number(value?.trim() || NaN);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}
export const dailyTotal = () => configured(process.env.TERMINAL_DAILY_AI_ANSWERS, DEFAULT_TOTAL);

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
export const takeTerminalAnswer = (clientIp: string, now = new Date()) => take("", clientIp, ANSWERS_PER_ADDRESS, dailyTotal(), now);
export const takeTerminalImage = (clientIp: string, now = new Date()) =>
  take("image:", clientIp, IMAGES_PER_ADDRESS, configured(process.env.TERMINAL_DAILY_IMAGES, DEFAULT_IMAGE_TOTAL), now);

export const takeTerminalTrail = (clientIp: string, now = new Date()) =>
  take("trail:", clientIp, TRAILS_PER_ADDRESS, configured(process.env.TERMINAL_DAILY_TRAILS, DEFAULT_TRAIL_TOTAL), now);

export const takeTerminalStep = (clientIp: string, now = new Date()) =>
  take("step:", clientIp, STEPS_PER_ADDRESS, configured(process.env.TERMINAL_DAILY_STEPS, DEFAULT_STEP_TOTAL), now);

export const takeCommand = (clientIp: string, now = new Date()) =>
  take("command:", clientIp, COMMANDS_PER_ADDRESS, configured(process.env.TERMINAL_DAILY_COMMANDS, DEFAULT_COMMAND_TOTAL), now);

async function take(kind: string, clientIp: string, perAddress: number, total: number, now: Date): Promise<QuotaResult> {
  const day = now.toISOString().slice(0, 10);
  if (day !== countsDay) { counts.clear(); countsDay = day; }
  // Only a one-way fingerprint of the address is kept, and it expires after two days.
  if (await add(kind + "ip:" + await sha256HexPrefix(day + clientIp, 16), day) > perAddress) return "yours";
  return await add(kind + "all", day) > total ? "everyone" : "ok";
}

// Encrypted chat checks have their own budget, independent of the terminal.
export const takeBisik = (clientIp: string, now = new Date()) =>
  take("bisik:", clientIp, 8, configured(process.env.BISIK_DAILY_CHECKS, 100), now);
