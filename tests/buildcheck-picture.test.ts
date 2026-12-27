import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getReport = vi.fn();
vi.mock("../src/lib/buildcheck/report-store", () => ({
  getBuildCheckReportPermalink: getReport,
  isValidBuildCheckReportId: (id: string) => /^bc_[a-z0-9]{6,}$/.test(id),
}));

const MINT = "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC";
const report = {
  id: "bc_567c59581f", createdAt: "2026-12-27T05:41:04.822Z", target: { kind: "token_ca", rawInput: MINT }, claimsVsProof: [],
  browser: { mode: "remote-cdp", navigationLog: [], stops: [{ url: "https://elizaos.ai/lander", title: "", textExcerpt: "", stepLabel: "Project Site · elizaos.ai", outboundGithub: [], networkHosts: [] }] },
  domain: { hostname: "elizaos.ai" }, projectLink: { website: "unconfirmed", repository: "unconfirmed", evidence: "" },
  github: { exists: true, fullName: "elizaOS/eliza", url: "https://github.com/elizaOS/eliza", stars: 17800, isFork: false, hasPackageManifest: true, topLevelFiles: ["package.json"], recentCommitCount: 30, burstCommitRatio: 0, ageDays: 900, updatedAt: "2026-12-26T00:00:00Z" },
  chain: { mintAddress: MINT, dexPair: { liquidityUsd: 28834 }, tokenReport: { symbol: "ai16z", mintAuthority: "AZtt", freezeAuthority: null, flags: [] }, deep: { metadata: { symbol: "ai16z" }, market: { liquidityUsd: 18736 }, devHistory: null, holders: { verdict: "SKETCHY", totalHolders: 308020, distribution: { devPct: 0, insidersPct: 0 } } } },
};

describe("BuildCheck share picture", () => {
  beforeEach(() => getReport.mockReset());

  it("draws a 1200 by 630 picture of a saved check", async () => {
    getReport.mockResolvedValue(report);
    const { GET } = await import("../src/app/buildcheck/picture/[id]/route");
    const response = await GET(new Request("http://localhost/"), { params: Promise.resolve({ id: report.id }) });
    expect(response.headers.get("content-type")).toBe("image/png");
    const png = Buffer.from(await response.arrayBuffer());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    if (process.env.PICTURE_OUT) fs.writeFileSync(process.env.PICTURE_OUT, png);
  }, 30_000);

  it("answers 404 for an unknown or malformed id", async () => {
    getReport.mockResolvedValue(null);
    const { GET } = await import("../src/app/buildcheck/picture/[id]/route");
    for (const id of ["bc_unknown00", "../../etc"]) {
      expect((await GET(new Request("http://localhost/"), { params: Promise.resolve({ id }) })).status).toBe(404);
    }
  });
});
