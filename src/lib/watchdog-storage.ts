import type { WatchedProjectRecord } from "./project-watchdog";
import { getUpstashConfig, runUpstashCommand } from "./upstash-rest";
import { isWatchdogSyncKey } from "./watch-sync-key";

export const MAX_PROJECTS_PER_SYNC = 15;
const TTL_SEC = 30 * 24 * 60 * 60;
const MAX_LOCAL_LISTS = 128;
const localLists = new Map<string, { projects: WatchedProjectRecord[]; expires: number }>();

export class WatchdogStorageUnavailable extends Error {}

function pruneExpired(now: number) {
  for (const [key, list] of localLists) {
    if (list.expires <= now) localLists.delete(key);
  }
}

export async function readMonitoredProjects(syncKey: string): Promise<WatchedProjectRecord[]> {
  if (!isWatchdogSyncKey(syncKey)) return [];
  const key = `solshield:watchdog:${syncKey.toLowerCase()}`;
  if (getUpstashConfig()) {
    // MGET distinguishes a missing list ([null]) from an unavailable store (null).
    const raw = await runUpstashCommand<(string | null)[]>(["MGET", key]);
    if (!Array.isArray(raw) || raw.length !== 1) throw new WatchdogStorageUnavailable();
    if (raw[0] === null) return [];
    try {
      const projects: unknown = JSON.parse(raw[0]);
      if (Array.isArray(projects)) return projects.slice(0, MAX_PROJECTS_PER_SYNC);
    } catch { /* Handle malformed persisted data as a storage error. */ }
    throw new WatchdogStorageUnavailable();
  }
  pruneExpired(Date.now());
  const entry = localLists.get(key);
  if (!entry) return [];
  localLists.delete(key);
  localLists.set(key, entry);
  return entry.projects;
}

export async function saveMonitoredProjects(syncKey: string, projects: WatchedProjectRecord[]) {
  if (!isWatchdogSyncKey(syncKey)) return;
  const key = `solshield:watchdog:${syncKey.toLowerCase()}`;
  const trimmed = projects.slice(0, MAX_PROJECTS_PER_SYNC);
  if (getUpstashConfig()) {
    const result = trimmed.length
      ? await runUpstashCommand(["SET", key, JSON.stringify(trimmed), "EX", TTL_SEC])
      : await runUpstashCommand(["DEL", key]);
    if (result === null) throw new WatchdogStorageUnavailable();
    return;
  }
  const now = Date.now();
  pruneExpired(now);
  localLists.delete(key);
  if (!trimmed.length) return;
  if (localLists.size >= MAX_LOCAL_LISTS) {
    const oldest = localLists.keys().next();
    if (!oldest.done) localLists.delete(oldest.value);
  }
  localLists.set(key, { projects: trimmed, expires: now + TTL_SEC * 1000 });
}
