import { describe, expect, it } from "vitest";
import { comparePermissions, needsAlert, type MonitorPermission } from "../src/lib/detox-monitor/changes";

const previousAt = 1_800_000_000_000;
const checkedAt = previousAt + 3_600_000;
const maxAllowance = ((1n << 256n) - 1n).toString();
const approval = (key: string, amount = "100"): MonitorPermission => ({ key, label: "USDC", amount, decimals: 6 });

describe("Wallet Changes", () => {
  it("flags a newly unlimited approval even when all five permissions remain active", () => {
    const previous = [1, 2, 3, 4, 5].map(id => approval(`erc20:token:spender${id}`));
    const current = previous.slice();
    current[2] = { ...previous[2], amount: maxAllowance, unlimited: true };
    const report = comparePermissions(previous, current, previousAt, checkedAt);
    expect(report).toEqual({
      previousAt, checkedAt, unchanged: 4,
      changes: [{ kind: "unlimited", before: previous[2], after: current[2] }],
    });
    expect(needsAlert(report.changes[0])).toBe(true);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("matches exact keys even with identical labels and shows additions before removals", () => {
    const oldDelegate = approval("spl:program:account:mint:Delegate");
    const newDelegate = approval("spl:program:account:mint:delegate");
    const report = comparePermissions([oldDelegate], [newDelegate], previousAt, checkedAt);
    expect(report.unchanged).toBe(0);
    expect(report.changes).toEqual([
      { kind: "added", after: newDelegate },
      { kind: "removed", before: oldDelegate },
    ]);
    expect(report.changes.filter(needsAlert)).toEqual([report.changes[0]]);
  });

  it("compares single raw units beyond Number precision and sorts deterministically", () => {
    const previous = [approval("a", "9007199254740993"), approval("b", "9007199254740992"), approval("c", "99")];
    const current = [approval("a", "9007199254740992"), approval("b", "9007199254740993"), approval("c", "100")];
    const report = comparePermissions(previous, current, previousAt, checkedAt);
    expect(report.changes).toEqual([
      { kind: "increased", before: previous[1], after: current[1] },
      { kind: "increased", before: previous[2], after: current[2] },
      { kind: "decreased", before: previous[0], after: current[0] },
    ]);
    expect(report.changes.map(needsAlert)).toEqual([true, true, false]);
    expect(comparePermissions(previous.slice().reverse(), current.slice().reverse(), previousAt, checkedAt)).toEqual(report);
  });

  it("records a newly capped allowance without an alert", () => {
    const before = { ...approval("erc20:token:spender", maxAllowance), unlimited: true };
    const after = { ...approval(before.key), unlimited: false };
    const report = comparePermissions([before], [after], previousAt, checkedAt);
    expect(report.changes).toEqual([{ kind: "decreased", before, after }]);
    expect(report.changes.some(needsAlert)).toBe(false);
  });

  it("keeps Permit2 expiry seconds and reports an accompanying limit increase only once", () => {
    const before = { ...approval("permit2:token:spender"), expiry: 1_800_005_000 };
    const after = { ...before, expiry: before.expiry + 86_400 };
    const expiry = comparePermissions([before], [after], previousAt, checkedAt);
    expect(expiry.changes).toEqual([{ kind: "expiry", before, after }]);
    expect(expiry.changes.some(needsAlert)).toBe(false);
    const raised = { ...after, amount: "101" };
    expect(comparePermissions([before], [raised], previousAt, checkedAt).changes).toEqual([
      { kind: "increased", before, after: raised },
    ]);
  });

  it("ignores display metadata and newly available details on legacy permissions", () => {
    const legacy = { key: "permit2:token:spender", label: "Token" };
    const enriched = { ...approval(legacy.key), amount: ((1n << 160n) - 1n).toString(), unlimited: true, expiry: 1_900_000_000 };
    const known = approval("erc20:token:spender");
    const relabeled = { ...known, label: "Updated symbol", decimals: 8 };
    const report = comparePermissions([legacy, known], [relabeled, enriched], previousAt, checkedAt);
    expect(report).toEqual({ checkedAt, previousAt, unchanged: 2, changes: [] });
  });
});
