export const WATCH_SYNC_KEY_HEADER = "X-SolShield-Sync-Key";

export function isWatchdogSyncKey(value: string): boolean {
  // Retire the shared fallback values used by legacy clients.
  const key = value.toLowerCase();
  return /^[a-f0-9]{16,48}$/.test(key) &&
    key !== "000000000000000000000000" && key !== "0123456789abcdef01234567";
}
