export const FREE_MONITOR_LIMIT = 2;
export const MAX_MONITORED_WALLETS = 20;

export const REMINDER_UNITS = ["days", "weeks", "months"] as const;
export const REMINDER_SCOPES = ["all", "unlimited"] as const;
export type ReminderPreferences = {
  interval: number;
  unit: typeof REMINDER_UNITS[number];
  scope: typeof REMINDER_SCOPES[number];
};

export const REMINDER_DAY_MS = 86_400_000;
export const DEFAULT_REMINDER: Readonly<ReminderPreferences> = { interval: 30, unit: "days", scope: "all" };

export function parseReminderPreferences(value: unknown): ReminderPreferences | null {
  if (value === undefined) return { ...DEFAULT_REMINDER };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { interval, unit, scope } = value as Partial<ReminderPreferences>;
  if (typeof interval !== "number" || !Number.isSafeInteger(interval) || interval < 1 ||
      !unit || !REMINDER_UNITS.includes(unit) || !scope || !REMINDER_SCOPES.includes(scope)) return null;
  return { interval, unit, scope };
}

export function sameReminder(a: ReminderPreferences, b: ReminderPreferences) {
  return a.interval === b.interval && a.unit === b.unit && a.scope === b.scope;
}

export function reminderDueAt({ interval, unit }: ReminderPreferences, start: number): number | null {
  let due: number;
  if (unit === "months") {
    const date = new Date(start);
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + interval, 1);
    const end = new Date(date);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    due = date.setUTCDate(Math.min(day, end.getUTCDate()));
  } else {
    due = start + interval * (unit === "weeks" ? 7 : 1) * REMINDER_DAY_MS;
  }
  return due > start && Number.isFinite(new Date(due).getTime()) ? due : null;
}
