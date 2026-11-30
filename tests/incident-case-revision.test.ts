import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getMamahReportRevision, loadSharedIncidentReport } from "../src/lib/incident-case-revision";
import { mamahramonuCase, mamahramonuOriginalCase } from "../src/lib/incident-mamahramonu";
import { getSharedIncidentReport, incidentSnapshotId, saveSharedIncidentReport } from "../src/lib/incident-share-store";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "solshield-case-revision-"));
  vi.stubEnv("SOLSHIELD_INCIDENT_SHARE_DIR", dir);
  for (const key of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) vi.stubEnv(key, "");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Reopening a report cannot start a scan"); }));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true });
});

it("retains the published four-receipt snapshot and links it to a separately persisted revision", async () => {
  const first = await saveSharedIncidentReport(mamahramonuOriginalCase);
  expect(first.id).toBe("wi_19b60a4ee7676e7aa593dd9606b3d09d");
  const currentId = incidentSnapshotId(mamahramonuCase);
  expect(currentId).not.toBe(first.id);
  expect(getMamahReportRevision(first.id)).toEqual({ kind: "previous", currentId });
  expect(await getSharedIncidentReport(currentId)).toBeNull();
  const [fromLink, fromShare] = await Promise.all([loadSharedIncidentReport(currentId), saveSharedIncidentReport(mamahramonuCase)]);
  expect(fromLink).toEqual(fromShare);
  expect(fromLink?.receipts).toHaveLength(6);
  expect(getMamahReportRevision(currentId)).toEqual({ kind: "current", currentId });
  expect(await loadSharedIncidentReport(first.id)).toEqual(first);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

it("does not create snapshots for arbitrary IDs", async () => {
  const id = "wi_" + "0".repeat(32);
  expect(getMamahReportRevision(id)).toBeNull();
  expect(await loadSharedIncidentReport(id)).toBeNull();
  expect(await readdir(dir)).toEqual([]);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});
