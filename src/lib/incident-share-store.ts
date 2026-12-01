import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { EVM_CHAINS } from "./evm-security";
import { incidentScope } from "./report-agent-evidence";
import { verifiedIncidentReceipt } from "./incident-share-proof";
import { getScanCacheDir } from "./scan-cache";
import { getUpstashConfig, runUpstashCommand } from "./upstash-rest";
import type { IncidentNetwork, IncidentReport } from "./wallet-incident";
import type { IncidentCaseValuation } from "./incident-mamahramonu";

export interface IncidentCaseSnapshot {
  title: string;
  receipts: IncidentReport[];
  featuredReceipt?: { network: IncidentNetwork; signature: string };
  findings?: { text: string; network: IncidentNetwork; signature: string }[];
  valuation?: IncidentCaseValuation;
  sourcePost?: string;
}

export interface SharedIncidentReport extends IncidentCaseSnapshot {
  id: string;
  savedAt: string;
}

export const MAX_INCIDENT_SHARE_BYTES = 512 * 1024;
const idPattern = /^wi_[a-f0-9]{32}$/;
export class InvalidIncidentShare extends Error {}

function snapshotReceipt(receipt: IncidentReport, selection?: string[]): IncidentReport {
  const { network, networkLabel, nativeSymbol, signature, status, slot, time, feePayer, fee, signers } = receipt;
  const scope = incidentScope(receipt);
  const selected = selection && new Set(selection);
  if (selected && [...selected].some(id => !scope.transfers.some(t => t.instruction === id))) {
    throw new InvalidIncidentShare("The selected transfers are not present in this receipt.");
  }
  const transfers = selected ? scope.transfers.filter(t => selected.has(t.instruction)) : scope.transfers;
  const notes = [...receipt.notes];
  const transferSelectionOnly = !!selected && !receipt.wallet;
  if (transferSelectionOnly || transfers.length !== receipt.transfers.length) notes.push("This snapshot shows the selected transfer evidence from this receipt.");
  return {
    network, networkLabel, nativeSymbol, signature, status, slot, time, feePayer, fee, signers,
    explorerBase:
      network === "solana"
        ? "https://explorer.solana.com"
        : network === "tron"
          ? "https://tronscan.org"
          : EVM_CHAINS[network].explorerUrl,
    wallet: receipt.walletObserved ? receipt.wallet : null, walletObserved: receipt.walletObserved,
    transfers, approvals: transferSelectionOnly ? [] : scope.approvals, balances: transferSelectionOnly ? [] : scope.balances, notes,
  };
}

export function caseFromAttestedReceipts(input: unknown): IncidentCaseSnapshot {
  if (!Array.isArray(input) || input.length === 0 || input.length > 30) {
    throw new InvalidIncidentShare("Choose between 1 and 30 checked receipts to share.");
  }
  const seen = new Set<string>();
  const receipts = input.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new InvalidIncidentShare("Invalid receipt selection.");
    const { report, transferInstructions } = item as Record<string, unknown>;
    const receipt = verifiedIncidentReceipt(report);
    if (!receipt) throw new InvalidIncidentShare("This receipt could not be verified. Open a fresh analysis before sharing.");
    const key = receipt.network + "/" + receipt.signature;
    if (seen.has(key)) throw new InvalidIncidentShare("A receipt was included more than once.");
    seen.add(key);
    if (transferInstructions !== undefined && (!Array.isArray(transferInstructions) || transferInstructions.length > receipt.transfers.length ||
      transferInstructions.some(value => typeof value !== "string" || value.length > 80))) {
      throw new InvalidIncidentShare("Invalid transfer selection.");
    }
    return snapshotReceipt(receipt, transferInstructions);
  });
  return { title: "Wallet incident report", receipts };
}

export function incidentSnapshotId(snapshot: IncidentCaseSnapshot) {
  return "wi_" + createHash("sha256").update("incident-report:v1\0").update(JSON.stringify(snapshot)).digest("hex").slice(0, 32);
}

function localDirectory() {
  const dir = process.env.SOLSHIELD_INCIDENT_SHARE_DIR?.trim();
  if (dir) return path.resolve(dir);
  if (process.env.NODE_ENV === "production" || process.env.VERCEL || process.env.RAILWAY_PROJECT_ID) {
    throw new Error("Shared incident reports require shared storage or a mounted persistent directory.");
  }
  return path.join(getScanCacheDir(), "incident-reports");
}

function redisKey(id: string) { return "solshield:wallet-incident:share:v1:" + id; }

export async function getSharedIncidentReport(id: string): Promise<SharedIncidentReport | null> {
  if (!idPattern.test(id)) return null;
  let raw: string;
  if (getUpstashConfig()) {
    // MGET distinguishes an absent key ([null]) from a failed read (null).
    const result = await runUpstashCommand<unknown[]>(["MGET", redisKey(id)]);
    if (!Array.isArray(result) || result.length !== 1) throw new Error("The report store could not be reached.");
    if (result[0] === null) return null;
    if (typeof result[0] !== "string") throw new Error("Invalid stored snapshot.");
    raw = result[0];
  } else {
    try { raw = await readFile(path.join(localDirectory(), id + ".json"), "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  const stored = JSON.parse(raw) as SharedIncidentReport;
  const { id: storedId, savedAt, ...snapshot } = stored;
  if (storedId !== id || incidentSnapshotId(snapshot) !== id || !Number.isFinite(Date.parse(savedAt))) {
    throw new Error("Invalid stored snapshot.");
  }
  return stored;
}

export async function saveSharedIncidentReport(snapshot: IncidentCaseSnapshot): Promise<SharedIncidentReport> {
  const id = incidentSnapshotId(snapshot);
  const record = { ...snapshot, id, savedAt: new Date().toISOString() };
  const raw = JSON.stringify(record);
  if (Buffer.byteLength(raw) > MAX_INCIDENT_SHARE_BYTES) throw new InvalidIncidentShare("This snapshot is too large to share.");
  if (getUpstashConfig()) {
    // Repeated share actions must preserve the original snapshot and its timestamp.
    await runUpstashCommand(["SET", redisKey(id), raw, "NX"]);
  } else {
    const dir = localDirectory();
    await mkdir(dir, { recursive: true });
    const staged = path.join(dir, randomUUID() + ".tmp");
    await writeFile(staged, raw, { flag: "wx", mode: 0o600 });
    try {
      await link(staged, path.join(dir, id + ".json"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally { await unlink(staged); }
  }
  const saved = await getSharedIncidentReport(id);
  if (!saved) throw new Error("The snapshot was not saved.");
  return saved;
}
