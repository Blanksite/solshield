import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncidentReport } from "./wallet-incident";

function proof(report: Omit<IncidentReport, "shareProof">): Buffer | undefined {
  const secret = process.env.SOLSHIELD_API_SECRET?.trim() || process.env.VENICE_API_KEY?.trim();
  if (!secret) return undefined;
  return createHmac("sha256", secret).update("solshield:incident-share:receipt:v1\0").update(JSON.stringify(report)).digest();
}

export function attestIncidentReceipt(report: IncidentReport): IncidentReport {
  const signature = proof(report);
  return signature ? { ...report, shareProof: signature.toString("hex") } : report;
}

/** Only accept receipts returned by our analyzer. Never use client-supplied case narratives or explorer URLs. */
export function verifiedIncidentReceipt(value: unknown): IncidentReport | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { shareProof, ...receipt } = value as IncidentReport;
  if (typeof shareProof !== "string" || !/^[0-9a-f]{64}$/.test(shareProof)) return null;
  const expected = proof(receipt);
  return expected && timingSafeEqual(expected, Buffer.from(shareProof, "hex")) ? receipt : null;
}
