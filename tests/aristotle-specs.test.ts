import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(process.cwd());

describe("Harmonic Aristotle formal specifications and parity suites", () => {
  it("runs Policy Vault parity suite (12/12 shared JS/Anchor spec cases)", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(repoRoot, "experiments/aristotle-policy-vault/parity.cjs")],
      { encoding: "utf8" },
    );
    expect(out).toContain("12/12 JS/Anchor spec checks agreed");
  }, 20_000);

  it("runs Wallet Incident parity suite (10/10 Permission vs Payment cases)", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(repoRoot, "experiments/aristotle-wallet-incident/parity.cjs")],
      { encoding: "utf8" },
    );
    expect(out).toContain("10/10 TS/JS Wallet Incident checks agreed");
  }, 20_000);

  it("records completed Aristotle proof reports for all three Rust decision kernels", () => {
    const expected = [
      {
        dir: "aristotle-reward",
        projectId: "52820b7b-084f-46cf-bd37-321d3516abcc",
        marker: "71 Aristotle credits",
      },
      {
        dir: "aristotle-policy-vault",
        projectId: "c25cdd84-9836-55a4-a5a3-be43a243b289",
        marker: "**9 Proved** and **0 Refuted**",
      },
      {
        dir: "aristotle-wallet-incident",
        projectId: "1c2023e9-187d-522f-b7e0-14e6ce05228c",
        marker: "**11 Proved, 0 Refuted**",
      },
    ];

    for (const item of expected) {
      const md = readFileSync(
        path.join(repoRoot, "experiments", item.dir, "aristotle-result.md"),
        "utf8",
      );
      expect(md).toContain(item.projectId);
      expect(md).toContain(item.marker);
    }
  });
});
