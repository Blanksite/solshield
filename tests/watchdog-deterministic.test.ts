import { afterEach, expect, it, vi } from "vitest";
import { Connection } from "@solana/web3.js";
import { MINT_SIZE, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { probeProjectWatchdogSnapshot } from "../src/lib/project-watchdog";
import { scanSolanaTokenMint } from "../src/lib/token-scanner";

vi.mock("../src/lib/buildcheck/rugcheck-report", async importOriginal => ({
  ...await importOriginal<typeof import("../src/lib/buildcheck/rugcheck-report")>(),
  getRugCheckReport: vi.fn(async () => null),
}));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("uses only on-chain facts for Watchdog even when token scans have service-funded summaries", async () => {
  const address = "So11111111111111111111111111111111111111112";
  vi.stubEnv("VENICE_API_KEY", "test-key");
  const inference = vi.fn(async () => Response.json({ choices: [{ message: { content: "Fixture summary" } }] }));
  vi.stubGlobal("fetch", inference);
  const data = Buffer.alloc(MINT_SIZE);
  data.writeBigUInt64LE(1_000_000n, 36);
  data[44] = 6;
  data[45] = 1;
  vi.spyOn(Connection.prototype, "getMultipleAccountsInfo").mockResolvedValue([
    { data, owner: TOKEN_PROGRAM_ID, executable: false, lamports: 1, rentEpoch: 1 }, null,
  ]);
  vi.spyOn(Connection.prototype, "getSlot").mockResolvedValue(10);
  vi.spyOn(Connection.prototype, "getTokenLargestAccounts").mockResolvedValue({ context: { slot: 10 }, value: [] });
  const snapshot = await probeProjectWatchdogSnapshot({ contractAddress: address, chain: "solana" }, {
    fetchImpl: async () => Response.json({ pairs: [] }),
  });
  expect(snapshot.onchain).toMatchObject({ queried: true, chainFamily: "solana", isDeployed: true });
  expect(inference).not.toHaveBeenCalled();
  const report = await scanSolanaTokenMint(address);
  expect(inference).toHaveBeenCalledTimes(1);
  expect(report.executiveSummary).toBe("Fixture summary");
});
