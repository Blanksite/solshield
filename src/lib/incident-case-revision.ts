import { mamahramonuCase } from "./incident-mamahramonu";
import { getSharedIncidentReport, incidentSnapshotId, saveSharedIncidentReport } from "./incident-share-store";

// This link was already published and keeps its original receipts and preview.
const previousMamahId = "wi_19b60a4ee7676e7aa593dd9606b3d09d";
const currentId = incidentSnapshotId(mamahramonuCase);

export function getMamahReportRevision(id: string): { kind: "previous" | "current"; currentId: string } | null {
  if (id === currentId) return { kind: "current", currentId };
  if (id === previousMamahId) return { kind: "previous", currentId };
  return null;
}

export async function loadSharedIncidentReport(id: string) {
  const saved = await getSharedIncidentReport(id);
  if (saved || id !== currentId) return saved;
  // The published revision can be opened before its first Share click. Both
  // entry points atomically save the same verified, bundled snapshot.
  return saveSharedIncidentReport(mamahramonuCase);
}
