import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { mamahramonuCase } from "@/lib/incident-mamahramonu";
import {
  caseFromAttestedReceipts, InvalidIncidentShare, MAX_INCIDENT_SHARE_BYTES, saveSharedIncidentReport,
} from "@/lib/incident-share-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guard = await guardApiRoute(request, { profile: "web-tool", kind: "fresh", consumeDailyBudget: false });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: object, status: number) => NextResponse.json(body, {
    status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" },
  });

  let body: Record<string, unknown>;
  try { body = await readBoundedJsonObject(request, MAX_INCIDENT_SHARE_BYTES); }
  catch (error) { return json({ error: "Invalid or oversized report request." }, error instanceof JsonBodyTooLargeError ? 413 : 400); }
  if (Object.keys(body).length !== 1 || (body.example !== undefined && body.example !== "mamahramonu")) {
    return json({ error: "Choose a saved example or checked receipts." }, 400);
  }
  try {
    const snapshot = body.example === "mamahramonu" ? mamahramonuCase : caseFromAttestedReceipts(body.receipts);
    const saved = await saveSharedIncidentReport(snapshot);
    return json({ id: saved.id, path: "/wallet-incident/report/" + saved.id }, 201);
  } catch (error) {
    if (error instanceof InvalidIncidentShare) return json({ error: error.message }, 400);
    return json({ error: "The snapshot could not be saved. Please try again." }, 503);
  }
}
