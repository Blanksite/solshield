export type MonitorPermission = {
  key: string;
  label: string;
  amount?: string; // Raw token units, kept as a decimal string in snapshots and history.
  unlimited?: boolean;
  decimals?: number;
  expiry?: number; // Permit2 Unix seconds.
};

// Persist only the fields needed to identify and compare a permission.
export function normalizedPermissions(entries: readonly MonitorPermission[]) {
  const unique = new Map<string, MonitorPermission>();
  for (const { key, label, amount, decimals, unlimited, expiry } of entries) {
    const permission: MonitorPermission = { key, label };
    if (amount !== undefined) permission.amount = amount;
    if (decimals !== undefined) permission.decimals = decimals;
    if (unlimited !== undefined) permission.unlimited = unlimited;
    if (expiry !== undefined) permission.expiry = expiry;
    unique.set(key, permission);
  }
  return [...unique.values()];
}

export type PermissionChange = {
  kind: "added" | "removed" | "increased" | "decreased" | "unlimited" | "expiry";
  before?: MonitorPermission;
  after?: MonitorPermission;
};

export type ChangeReport = {
  checkedAt: number;
  previousAt: number;
  unchanged: number;
  changes: PermissionChange[];
};

export type WalletChanges = {
  lastCheckedAt: number | null;
  historyDays: number;
  intervalHours: number;
  alerts: boolean;
  nextCheckAt: number | null;
  history: ChangeReport[];
};

export function needsAlert(change: PermissionChange): boolean {
  return change.kind === "added" || change.kind === "increased" || change.kind === "unlimited";
}

function changedTerms(before: MonitorPermission, after: MonitorPermission): PermissionChange["kind"] | undefined {
  // Older snapshots only recorded a key and label. Unknown limits cannot establish a transition.
  if (after.unlimited && !before.unlimited && (before.amount !== undefined || before.unlimited === false)) return "unlimited";
  if (before.unlimited && !after.unlimited && (after.amount !== undefined || after.unlimited === false)) return "decreased";
  if (before.amount !== undefined && after.amount !== undefined) {
    const from = BigInt(before.amount), to = BigInt(after.amount);
    if (from !== to) return to > from ? "increased" : "decreased";
  }
  if (before.expiry !== undefined && after.expiry !== undefined && before.expiry !== after.expiry) return "expiry";
}

export function comparePermissions(
  previous: readonly MonitorPermission[],
  current: readonly MonitorPermission[],
  previousAt: number,
  checkedAt: number,
): ChangeReport {
  const prior = new Map(previous.map(p => [p.key, p]));
  const next = new Map(current.map(p => [p.key, p]));
  const changes: PermissionChange[] = [];
  let unchanged = 0;
  for (const key of [...new Set([...prior.keys(), ...next.keys()])].sort()) {
    const before = prior.get(key), after = next.get(key);
    if (!before) changes.push({ kind: "added", after });
    else if (!after) changes.push({ kind: "removed", before });
    else {
      const kind = changedTerms(before, after);
      if (kind) changes.push({ kind, before, after });
      else unchanged++;
    }
  }
  changes.sort((a, b) => Number(needsAlert(b)) - Number(needsAlert(a)));
  return { checkedAt, previousAt, unchanged, changes };
}
