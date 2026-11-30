import { runUpstashCommand } from "../upstash-rest";
import { identifyReportToken } from "./report-token";
import type { BuildCheckReport } from "./types";

export const TOKEN_HISTORY_LIMIT = 10;
const indexKey = ({ network, address }: NonNullable<ReturnType<typeof identifyReportToken>>) =>
  `solshield:buildcheck:history:v1:${network}:${address}`;

// One atomic command keeps a unique, bounded index even when concurrent reports finish out of order.
const indexReport = `
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[2])
  redis.call('ZREMRANGEBYRANK', KEYS[1], 0, -tonumber(ARGV[3]) - 1)
  redis.call('EXPIRE', KEYS[1], ARGV[4])
  return 1
`;

export async function recordTokenHistoryReference(report: BuildCheckReport, ttl: number) {
  const identity = identifyReportToken(report);
  const timestamp = Date.parse(report.createdAt);
  const now = Date.now();
  if (!identity || !Number.isFinite(timestamp) || timestamp < now - ttl * 1000 || timestamp > now) return;
  await runUpstashCommand(["EVAL", indexReport, 1, indexKey(identity), timestamp, report.id.toLowerCase(), TOKEN_HISTORY_LIMIT, ttl]);
}

export async function readTokenHistoryReferences(identity: NonNullable<ReturnType<typeof identifyReportToken>>) {
  const raw = await runUpstashCommand<unknown[]>(["ZRANGE", indexKey(identity), 0, TOKEN_HISTORY_LIMIT - 1, "REV"]);
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string").slice(0, TOKEN_HISTORY_LIMIT) : [];
}
