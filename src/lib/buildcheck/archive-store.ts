import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { neon } from "@neondatabase/serverless";
import { put as vercelBlobPut } from "@vercel/blob";
import { getScanCacheDir, isScanDiskPersistenceEnabled } from "../scan-cache";
import {
  reportVerdictSlug,
  resolveDisplayVerdict,
  type DisplayVerdictCode,
} from "./report-presentation";
import {
  computeCombinedBuildHolderScore,
  computeDualAxisSummary,
  computeOneClipDumpImpact,
} from "./war-room-metrics";
import type {
  BuildCheckReport,
  BuildCheckTargetKind,
  BuildCheckVerdict,
} from "./types";

const MAX_COVER_BYTES = 300_000;

export type ArchiveBackendKind = "neon" | "sqlite" | "none";

export interface BuildCheckFeedItem {
  id: string;
  slug: string;
  seoPath: string;
  targetKind: BuildCheckTargetKind;
  chain: string;
  address: string | null;
  symbol: string | null;
  name: string | null;
  headline: string;
  verdict: BuildCheckVerdict;
  displayVerdict: DisplayVerdictCode;
  displayLabel: string;
  /** Null when the scan found too little evidence to score. */
  buildScore: number | null;
  holderScore: number | null;
  combinedScore: number | null;
  oneClipWorstDropPct: number | null;
  deployerAddress: string | null;
  asksCount: number;
  coverScreenshotPath: string | null;
  createdAt: string;
}

export interface BuildCheckFeedTally {
  totalReports: number;
  uniqueTargets: number;
  last24h: number;
}

export interface BuildCheckFeedQuery {
  q?: string;
  kind?: string;
  chain?: string;
  verdict?: string;
  preset?: "any" | "verified" | "fair_holders" | "hide_critical";
  sort?: "latest" | "asks" | "highest" | "critical";
  limit?: number;
  offset?: number;
}

export interface DeployerBoardEntry {
  address: string;
  chain: string;
  checkedCount: number;
  verifiedCount: number;
  flaggedCount: number;
  latestSymbol: string | null;
  latestMint: string | null;
  latestReportId: string | null;
  lastSeenAt: string;
}

export type ArchivedCoverResult =
  | { kind: "bytes"; contentType: string; data: Buffer }
  | { kind: "redirect"; url: string };

/** Minimal parameterized SQL interface (implemented natively by Neon serverless). */
export interface ArchivePgClient {
  query(text: string, params?: unknown[]): Promise<Array<Record<string, unknown>>>;
}

export type ArchiveBlobUploader = (
  pathname: string,
  body: Buffer,
  options: {
    access: "public";
    addRandomSuffix: boolean;
    allowOverwrite: boolean;
    contentType: string;
    token?: string;
  }
) => Promise<{ url: string }>;

export interface ArchiveRuntimeDeps {
  pgClient?: ArchivePgClient;
  blobPut?: ArchiveBlobUploader;
}

interface ArchiveState {
  sqlite?: { dbPath: string; db: DatabaseSync };
  pg?: { url: string; client: ArchivePgClient; schemaReady: boolean };
}

function getArchiveState(): ArchiveState {
  const g = globalThis as unknown as {
    __solshieldBuildCheckArchiveV2?: ArchiveState;
  };
  if (!g.__solshieldBuildCheckArchiveV2) {
    g.__solshieldBuildCheckArchiveV2 = {};
  }
  return g.__solshieldBuildCheckArchiveV2;
}

function resolvePostgresUrl(): string | null {
  const url =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    "";
  return url && /^postgres(?:ql)?:\/\//i.test(url) ? url : null;
}

function resolveBlobToken(): string | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim() || "";
  return token || null;
}

/**
 * Lazy Neon Postgres client initializer (never invoked at import/build time,
 * never wrapped in a JS Proxy, per Vercel Storage best practices).
 */
function getPgClient(deps?: ArchiveRuntimeDeps): ArchivePgClient | null {
  if (deps?.pgClient) return deps.pgClient;
  const url = resolvePostgresUrl();
  if (!url) return null;

  const state = getArchiveState();
  if (state.pg && state.pg.url === url) {
    return state.pg.client;
  }

  const sql = neon(url);
  const client: ArchivePgClient = {
    query: async (text: string, params: unknown[] = []) => {
      const rows = await sql.query(text, params);
      return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    },
  };
  state.pg = { url, client, schemaReady: false };
  return client;
}

const PG_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS buildcheck_reports (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    target_kind TEXT NOT NULL,
    chain TEXT NOT NULL,
    address TEXT,
    symbol TEXT,
    name TEXT,
    headline TEXT NOT NULL,
    verdict TEXT NOT NULL,
    display_verdict TEXT NOT NULL,
    display_label TEXT NOT NULL,
    build_score INTEGER NOT NULL,
    holder_score INTEGER,
    combined_score INTEGER,
    one_clip_drop DOUBLE PRECISION,
    deployer_address TEXT,
    asks_count INTEGER NOT NULL DEFAULT 1,
    cover_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    report_json JSONB NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bc_reports_created ON buildcheck_reports (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bc_reports_chain ON buildcheck_reports (chain)`,
  `CREATE INDEX IF NOT EXISTS idx_bc_reports_verdict ON buildcheck_reports (display_verdict)`,
  `CREATE INDEX IF NOT EXISTS idx_bc_reports_asks ON buildcheck_reports (asks_count DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bc_reports_address ON buildcheck_reports (LOWER(address))`,
  `CREATE TABLE IF NOT EXISTS buildcheck_deployers (
    address TEXT PRIMARY KEY,
    chain TEXT NOT NULL,
    checked_count INTEGER NOT NULL DEFAULT 0,
    verified_count INTEGER NOT NULL DEFAULT 0,
    flagged_count INTEGER NOT NULL DEFAULT 0,
    latest_symbol TEXT,
    latest_mint TEXT,
    latest_report_id TEXT,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bc_deployers_checked ON buildcheck_deployers (checked_count DESC)`,
];

async function ensurePgSchema(
  client: ArchivePgClient,
  deps?: ArchiveRuntimeDeps
): Promise<void> {
  if (deps?.pgClient) {
    // Injected test client: always run DDL statements so tests can assert or initialize cleanly
    for (const stmt of PG_SCHEMA_STATEMENTS) {
      await client.query(stmt);
    }
    return;
  }
  const state = getArchiveState();
  if (state.pg?.schemaReady) return;
  for (const stmt of PG_SCHEMA_STATEMENTS) {
    await client.query(stmt);
  }
  if (state.pg) {
    state.pg.schemaReady = true;
  }
}

function resolveSqliteDbPath(): string | null {
  const explicit = process.env.BUILDCHECK_ARCHIVE_DB?.trim();
  if (explicit) return explicit;
  if (!isScanDiskPersistenceEnabled()) return null;
  return path.join(getScanCacheDir(), "buildcheck-archive.sqlite");
}

function openSqliteDb(): DatabaseSync | null {
  const dbPath = resolveSqliteDbPath();
  if (!dbPath) return null;

  const state = getArchiveState();
  if (state.sqlite) {
    if (state.sqlite.dbPath === dbPath && fs.existsSync(dbPath)) {
      return state.sqlite.db;
    }
    try {
      state.sqlite.db.close();
    } catch {
      // Ignore close error
    }
    state.sqlite = undefined;
  }

  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec(`
      PRAGMA busy_timeout = 4000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        target_kind TEXT NOT NULL,
        chain TEXT NOT NULL,
        address TEXT,
        symbol TEXT,
        name TEXT,
        headline TEXT NOT NULL,
        verdict TEXT NOT NULL,
        display_verdict TEXT NOT NULL,
        display_label TEXT NOT NULL,
        build_score INTEGER NOT NULL,
        holder_score INTEGER,
        combined_score INTEGER,
        one_clip_drop REAL,
        deployer_address TEXT,
        asks_count INTEGER NOT NULL DEFAULT 1,
        has_cover INTEGER NOT NULL DEFAULT 0,
        cover_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        report_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reports_created ON reports(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_reports_chain ON reports(chain);
      CREATE INDEX IF NOT EXISTS idx_reports_display_verdict ON reports(display_verdict);
      CREATE INDEX IF NOT EXISTS idx_reports_asks ON reports(asks_count DESC);
      CREATE INDEX IF NOT EXISTS idx_reports_address ON reports(address);

      CREATE TABLE IF NOT EXISTS screenshots (
        report_id TEXT PRIMARY KEY,
        content_type TEXT NOT NULL,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS deployers (
        address TEXT PRIMARY KEY,
        chain TEXT NOT NULL,
        checked_count INTEGER NOT NULL DEFAULT 0,
        verified_count INTEGER NOT NULL DEFAULT 0,
        flagged_count INTEGER NOT NULL DEFAULT 0,
        latest_symbol TEXT,
        latest_mint TEXT,
        latest_report_id TEXT,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deployers_checked ON deployers(checked_count DESC);
    `);

    // Backfill `cover_url` column on pre-existing local SQLite databases
    const cols = db.prepare("PRAGMA table_info(reports)").all() as Array<{ name?: string }>;
    if (!cols.some((c) => c.name === "cover_url")) {
      db.exec("ALTER TABLE reports ADD COLUMN cover_url TEXT");
    }

    state.sqlite = { dbPath, db };
    return db;
  } catch {
    return null;
  }
}

export function closeBuildCheckArchive(): void {
  const state = getArchiveState();
  if (state.sqlite) {
    try {
      state.sqlite.db.close();
    } catch {
      // Ignore close error
    }
    state.sqlite = undefined;
  }
  state.pg = undefined;
}

(globalThis as unknown as { __solshieldCloseArchive?: () => void }).__solshieldCloseArchive =
  closeBuildCheckArchive;

function resolveChainKey(report: BuildCheckReport): string {
  if (report.chain?.evmSecurity?.chainKey) {
    return report.chain.evmSecurity.chainKey.toLowerCase();
  }
  if (report.chain?.robinhood?.isRobinhoodChain || report.robinhood?.isRobinhoodChain) {
    return "robinhood";
  }
  if (report.chain?.chainFamily === "solana") return "solana";
  if (report.chain?.chainFamily === "evm") {
    const net = (report.chain.networkName || "").toLowerCase();
    if (net.includes("robinhood")) return "robinhood";
    if (net.includes("base")) return "base";
    if (net.includes("arbitrum")) return "arbitrum";
    if (net.includes("optimism")) return "optimism";
    if (net.includes("polygon")) return "polygon";
    if (net.includes("bsc") || net.includes("bnb")) return "bsc";
    return "ethereum";
  }
  if (report.target.kind === "token_ca") return "solana";
  if (report.target.kind === "evm_contract") return "ethereum";
  return "offchain";
}

function resolveTargetIdentity(report: BuildCheckReport): {
  address: string | null;
  symbol: string | null;
  name: string | null;
} {
  const address =
    report.chain?.mintAddress ||
    report.target.mintAddress ||
    report.target.contractAddress ||
    report.github?.fullName ||
    report.domain?.registrableDomain ||
    report.target.hostname ||
    null;
  const symbol =
    report.chain?.deep?.metadata?.symbol ||
    report.chain?.tokenReport?.symbol ||
    null;
  const name =
    report.chain?.deep?.metadata?.name ||
    report.chain?.tokenReport?.name ||
    report.github?.fullName ||
    report.domain?.registrableDomain ||
    report.target.xHandle ||
    report.target.hostname ||
    null;
  return { address, symbol, name };
}

function decodeCoverBuffer(rawCoverBase64?: string): Buffer | null {
  if (!rawCoverBase64 || rawCoverBase64.length <= 32) return null;
  try {
    const cleaned = rawCoverBase64.replace(/^data:image\/[a-z+]+;base64,/i, "");
    const buf = Buffer.from(cleaned, "base64");
    if (buf.length > 0 && buf.length <= MAX_COVER_BYTES) return buf;
    return null;
  } catch {
    return null;
  }
}

async function uploadCoverToVercelBlob(
  normalizedId: string,
  buf: Buffer,
  deps?: ArchiveRuntimeDeps
): Promise<string | null> {
  const token = resolveBlobToken();
  const uploader: ArchiveBlobUploader | null =
    deps?.blobPut ?? (token ? (vercelBlobPut as unknown as ArchiveBlobUploader) : null);
  if (!uploader) return null;

  try {
    const result = await uploader(`buildcheck/shots/${normalizedId}.jpg`, buf, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "image/jpeg",
      ...(token ? { token } : {}),
    });
    return typeof result?.url === "string" && /^https:\/\//i.test(result.url)
      ? result.url
      : null;
  } catch {
    return null;
  }
}

function mapRowToFeedItem(row: Record<string, unknown>): BuildCheckFeedItem {
  const id = String(row.id);
  const slug = String(row.slug);
  const coverUrl =
    typeof row.cover_url === "string" && row.cover_url
      ? row.cover_url
      : Number(row.has_cover) === 1
        ? `/api/buildcheck/shot/${id}`
        : null;
  const createdRaw = row.created_at;
  const createdAt =
    createdRaw instanceof Date
      ? createdRaw.toISOString()
      : String(createdRaw || new Date().toISOString());

  // Saved before the token link check: the verdict may rest on someone else's repository.
  const recheck = row.display_verdict === "VERIFIED_BUILD" && Boolean(row.link_unchecked);
  const displayVerdict = recheck ? "PARTIAL_PROOF" : String(row.display_verdict) as DisplayVerdictCode;
  const scored = !recheck && displayVerdict !== "INSUFFICIENT_EVIDENCE";

  return {
    id,
    slug,
    seoPath: `/buildcheck/c/${encodeURIComponent(id)}/${encodeURIComponent(slug)}`,
    targetKind: String(row.target_kind) as BuildCheckTargetKind,
    chain: String(row.chain),
    address: row.address ? String(row.address) : null,
    symbol: row.symbol ? String(row.symbol) : null,
    name: row.name ? String(row.name) : null,
    headline: String(row.headline || ""),
    verdict: recheck ? "UNPROVEN_HYPE" : String(row.verdict) as BuildCheckVerdict,
    displayVerdict,
    displayLabel: recheck ? "NEEDS NEW SCAN" : String(row.display_label),
    buildScore: scored ? Number(row.build_score ?? 0) : null,
    holderScore:
      row.holder_score !== null && row.holder_score !== undefined
        ? Number(row.holder_score)
        : null,
    combinedScore:
      scored && row.combined_score !== null && row.combined_score !== undefined
        ? Number(row.combined_score)
        : null,
    oneClipWorstDropPct:
      row.one_clip_drop !== null && row.one_clip_drop !== undefined
        ? Number(row.one_clip_drop)
        : null,
    deployerAddress: row.deployer_address ? String(row.deployer_address) : null,
    asksCount: Number(row.asks_count ?? 1),
    coverScreenshotPath: coverUrl,
    createdAt,
  };
}

function mapRowToDeployerEntry(row: Record<string, unknown>): DeployerBoardEntry {
  const lastSeenRaw = row.last_seen_at;
  const lastSeenAt =
    lastSeenRaw instanceof Date
      ? lastSeenRaw.toISOString()
      : String(lastSeenRaw || new Date().toISOString());
  return {
    address: String(row.address),
    chain: String(row.chain),
    checkedCount: Number(row.checked_count ?? 0),
    verifiedCount: Number(row.verified_count ?? 0),
    flaggedCount: Number(row.flagged_count ?? 0),
    latestSymbol: row.latest_symbol ? String(row.latest_symbol) : null,
    latestMint: row.latest_mint ? String(row.latest_mint) : null,
    latestReportId: row.latest_report_id ? String(row.latest_report_id) : null,
    lastSeenAt,
  };
}

/**
 * Permanently archives a public BuildCheck report, its cover screenshot, and
 * deployer reputation stats.
 *
 * Storage Priority (Option A — Vercel-Native Free Tier):
 * 1. Neon Postgres (`DATABASE_URL`) + Vercel Blob (`BLOB_READ_WRITE_TOKEN`)
 * 2. Automatic local SQLite (`node:sqlite`) fallback for local dev & tests
 */
export async function archiveBuildCheckReport(
  publicReport: BuildCheckReport,
  rawCoverBase64?: string,
  deps?: ArchiveRuntimeDeps
): Promise<{
  archived: boolean;
  backend: ArchiveBackendKind;
  hasCover: boolean;
  coverUrl: string | null;
  slug: string;
}> {
  const slug = reportVerdictSlug(publicReport);
  const normalizedId = publicReport.id.trim().toLowerCase();
  const display = resolveDisplayVerdict(publicReport);
  const dual = computeDualAxisSummary(publicReport);
  const combined = computeCombinedBuildHolderScore(publicReport);
  const dump = computeOneClipDumpImpact(publicReport);
  const chain = resolveChainKey(publicReport);
  const { address, symbol, name } = resolveTargetIdentity(publicReport);
  const deployerAddress = publicReport.chain?.deep?.devHistory?.devAddress || null;
  const nowIso = new Date().toISOString();
  const createdAtIso = publicReport.createdAt || nowIso;

  const coverBuf = decodeCoverBuffer(rawCoverBase64);
  let blobCoverUrl: string | null = null;
  if (coverBuf) {
    blobCoverUrl = await uploadCoverToVercelBlob(normalizedId, coverBuf, deps);
  }

  // --- Priority 1: Neon Postgres (Vercel-Native Option A) ---
  const pg = getPgClient(deps);
  if (pg) {
    try {
      await ensurePgSchema(pg, deps);

      const existingRows = await pg.query(
        "SELECT asks_count, cover_url FROM buildcheck_reports WHERE id = $1",
        [normalizedId]
      );
      const existing = existingRows[0];
      const asksCount = existing ? Number(existing.asks_count || 1) + 1 : 1;
      const finalCoverUrl =
        blobCoverUrl ||
        (typeof existing?.cover_url === "string" && existing.cover_url
          ? existing.cover_url
          : null);

      const reportToStore: BuildCheckReport = finalCoverUrl
        ? {
            ...publicReport,
            id: publicReport.id.trim(),
            coverScreenshotPath: finalCoverUrl,
          }
        : { ...publicReport, id: publicReport.id.trim() };

      await pg.query(
        `INSERT INTO buildcheck_reports (
          id, slug, target_kind, chain, address, symbol, name, headline,
          verdict, display_verdict, display_label, build_score, holder_score,
          combined_score, one_clip_drop, deployer_address, asks_count, cover_url,
          created_at, updated_at, report_json
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13,
          $14, $15, $16, $17, $18,
          $19::timestamptz, $20::timestamptz, $21::jsonb
        )
        ON CONFLICT (id) DO UPDATE SET
          slug = EXCLUDED.slug,
          headline = EXCLUDED.headline,
          verdict = EXCLUDED.verdict,
          display_verdict = EXCLUDED.display_verdict,
          display_label = EXCLUDED.display_label,
          build_score = EXCLUDED.build_score,
          holder_score = EXCLUDED.holder_score,
          combined_score = EXCLUDED.combined_score,
          one_clip_drop = EXCLUDED.one_clip_drop,
          asks_count = EXCLUDED.asks_count,
          cover_url = COALESCE(EXCLUDED.cover_url, buildcheck_reports.cover_url),
          updated_at = EXCLUDED.updated_at,
          report_json = EXCLUDED.report_json`,
        [
          normalizedId,
          slug,
          publicReport.target.kind,
          chain,
          address,
          symbol,
          name,
          publicReport.headline || "",
          publicReport.verdict,
          display.code,
          display.label,
          publicReport.authenticityScore,
          dual.holderPosture.score,
          combined,
          dump?.worstDropPct ?? null,
          deployerAddress,
          asksCount,
          finalCoverUrl,
          createdAtIso,
          nowIso,
          JSON.stringify(reportToStore),
        ]
      );

      if (deployerAddress && !existing) {
        const isVerified = display.code === "VERIFIED_BUILD" ? 1 : 0;
        const isFlagged =
          display.code === "CRITICAL_RISK" || display.code === "CLAIM_CONTRADICTED"
            ? 1
            : 0;

        await pg.query(
          `INSERT INTO buildcheck_deployers (
            address, chain, checked_count, verified_count, flagged_count,
            latest_symbol, latest_mint, latest_report_id, last_seen_at
          ) VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8::timestamptz)
          ON CONFLICT (address) DO UPDATE SET
            checked_count = buildcheck_deployers.checked_count + 1,
            verified_count = buildcheck_deployers.verified_count + EXCLUDED.verified_count,
            flagged_count = buildcheck_deployers.flagged_count + EXCLUDED.flagged_count,
            latest_symbol = COALESCE(EXCLUDED.latest_symbol, buildcheck_deployers.latest_symbol),
            latest_mint = COALESCE(EXCLUDED.latest_mint, buildcheck_deployers.latest_mint),
            latest_report_id = EXCLUDED.latest_report_id,
            last_seen_at = EXCLUDED.last_seen_at`,
          [
            deployerAddress,
            chain,
            isVerified,
            isFlagged,
            symbol,
            address,
            normalizedId,
            createdAtIso,
          ]
        );
      }

      return {
        archived: true,
        backend: "neon",
        hasCover: Boolean(finalCoverUrl),
        coverUrl: finalCoverUrl,
        slug,
      };
    } catch (err) {
      console.warn(
        "[ArchiveStore] Neon Postgres archive failed, falling back to local SQLite:",
        err instanceof Error ? err.message : err
      );
    }
  }

  // --- Priority 2: Local SQLite Fallback (offline dev & unit tests) ---
  const db = openSqliteDb();
  if (!db) {
    return {
      archived: false,
      backend: "none",
      hasCover: Boolean(blobCoverUrl),
      coverUrl: blobCoverUrl,
      slug,
    };
  }

  let hasCover = Boolean(blobCoverUrl);
  let coverUrl: string | null = blobCoverUrl;

  if (!blobCoverUrl && coverBuf) {
    try {
      db.prepare(
        `INSERT INTO screenshots (report_id, content_type, data, created_at)
         VALUES (?, 'image/jpeg', ?, ?)
         ON CONFLICT(report_id) DO UPDATE SET data = excluded.data, created_at = excluded.created_at`
      ).run(normalizedId, coverBuf, nowIso);
      hasCover = true;
      coverUrl = `/api/buildcheck/shot/${normalizedId}`;
    } catch {
      hasCover = false;
    }
  } else if (!blobCoverUrl) {
    const existingShot = db
      .prepare("SELECT 1 FROM screenshots WHERE report_id = ?")
      .get(normalizedId);
    if (existingShot) {
      hasCover = true;
      coverUrl = `/api/buildcheck/shot/${normalizedId}`;
    }
  }

  const reportToStore: BuildCheckReport = coverUrl
    ? {
        ...publicReport,
        id: publicReport.id.trim(),
        coverScreenshotPath: coverUrl,
      }
    : { ...publicReport, id: publicReport.id.trim() };

  try {
    const existingRow = db
      .prepare("SELECT asks_count FROM reports WHERE id = ?")
      .get(normalizedId) as { asks_count?: number } | undefined;

    const asksCount = existingRow ? Number(existingRow.asks_count || 1) + 1 : 1;

    db.prepare(
      `INSERT INTO reports (
        id, slug, target_kind, chain, address, symbol, name, headline,
        verdict, display_verdict, display_label, build_score, holder_score,
        combined_score, one_clip_drop, deployer_address, asks_count, has_cover,
        cover_url, created_at, updated_at, report_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        headline = excluded.headline,
        verdict = excluded.verdict,
        display_verdict = excluded.display_verdict,
        display_label = excluded.display_label,
        build_score = excluded.build_score,
        holder_score = excluded.holder_score,
        combined_score = excluded.combined_score,
        one_clip_drop = excluded.one_clip_drop,
        asks_count = ?,
        has_cover = MAX(reports.has_cover, excluded.has_cover),
        cover_url = COALESCE(excluded.cover_url, reports.cover_url),
        updated_at = excluded.updated_at,
        report_json = excluded.report_json`
    ).run(
      normalizedId,
      slug,
      publicReport.target.kind,
      chain,
      address,
      symbol,
      name,
      publicReport.headline || "",
      publicReport.verdict,
      display.code,
      display.label,
      publicReport.authenticityScore,
      dual.holderPosture.score,
      combined,
      dump?.worstDropPct ?? null,
      deployerAddress,
      asksCount,
      hasCover ? 1 : 0,
      coverUrl,
      createdAtIso,
      nowIso,
      JSON.stringify(reportToStore),
      asksCount
    );

    if (deployerAddress && !existingRow) {
      const isVerified = display.code === "VERIFIED_BUILD" ? 1 : 0;
      const isFlagged =
        display.code === "CRITICAL_RISK" || display.code === "CLAIM_CONTRADICTED"
          ? 1
          : 0;

      db.prepare(
        `INSERT INTO deployers (
          address, chain, checked_count, verified_count, flagged_count,
          latest_symbol, latest_mint, latest_report_id, last_seen_at
        ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(address) DO UPDATE SET
          checked_count = deployers.checked_count + 1,
          verified_count = deployers.verified_count + excluded.verified_count,
          flagged_count = deployers.flagged_count + excluded.flagged_count,
          latest_symbol = COALESCE(excluded.latest_symbol, deployers.latest_symbol),
          latest_mint = COALESCE(excluded.latest_mint, deployers.latest_mint),
          latest_report_id = excluded.latest_report_id,
          last_seen_at = excluded.last_seen_at`
      ).run(
        deployerAddress,
        chain,
        isVerified,
        isFlagged,
        symbol,
        address,
        normalizedId,
        createdAtIso
      );
    }

    return { archived: true, backend: "sqlite", hasCover, coverUrl, slug };
  } catch {
    return { archived: false, backend: "none", hasCover, coverUrl, slug };
  }
}

/**
 * An address lookup never starts a scan or creates a database. Fetch only the
 * newest report for each recorded network identity; legacy rows without chain
 * evidence can share the archive's default "ethereum" index with real ETH rows.
 */
export async function readArchivedContractReports(
  address: string, isEvm: boolean, deps?: ArchiveRuntimeDeps
): Promise<BuildCheckReport[]> {
  const kind = isEvm ? "evm_contract" : "token_ca";
  const sql = (table: string, parameter: string, kindParam: string) => {
    const compare = (field: string) => (isEvm ? `LOWER(${field})` : field) + " = " + parameter;
    // Historical archives sometimes retain a resolved token that conflicts with
    // the requested target. Filter before ranking so they cannot hide a valid report.
    const corroboratingFields = [
      "report_json -> 'target' ->> 'mintAddress'",
      "report_json -> 'chain' ->> 'mintAddress'",
      "report_json -> 'chain' -> 'tokenReport' ->> 'mintAddress'",
      "report_json -> 'chain' -> 'evmSecurity' ->> 'address'",
    ];
    const matchingEvidence = corroboratingFields
      .map(field => `(${field} IS NULL OR ${compare(field)})`).join(" AND ");
    // The existing PostgreSQL index uses LOWER(address), including for Solana.
    // The second predicate below retains exact, case-sensitive Solana identity.
    const addressIndex = table === "buildcheck_reports" && !isEvm
      ? `LOWER(address) = LOWER(${parameter}) AND ` : "";
    return `WITH candidates AS (
      SELECT id, ROW_NUMBER() OVER (
        PARTITION BY chain,
          report_json -> 'chain' -> 'evmSecurity' ->> 'chainKey',
          report_json -> 'chain' -> 'evmSecurity' ->> 'chainId',
          report_json -> 'chain' ->> 'networkName'
        ORDER BY created_at DESC, id DESC) AS pos
      FROM ${table} WHERE ${addressIndex}${compare("address")} AND target_kind = ${kindParam}
        AND report_json -> 'target' ->> 'kind' = ${kindParam}
        AND ${compare("COALESCE(report_json -> 'target' ->> 'contractAddress', report_json -> 'target' ->> 'mintAddress')")}
        AND ${matchingEvidence}
        AND LOWER(report_json ->> 'id') = id
        AND LOWER(COALESCE(CAST(report_json ->> 'shareable' AS TEXT),'true')) NOT IN ('false','0')
    ) SELECT t.report_json FROM ${table} t JOIN candidates c ON t.id=c.id WHERE c.pos=1`;
  };
  const decode = (row: Record<string, unknown>) =>
    (typeof row.report_json === "string" ? JSON.parse(row.report_json) : row.report_json) as BuildCheckReport;
  const pg = getPgClient(deps);
  const remote = pg ? await pg.query(sql("buildcheck_reports", "$1", "$2"), [address, kind]) : [];
  const file = resolveSqliteDbPath();
  if (!file) {
    if (!pg) throw new Error("No BuildCheck archive configured");
    return remote.map(decode);
  }
  // A local development archive may not have received its first report yet.
  if (!fs.statSync(file, { throwIfNoEntry: false })) return remote.map(decode);
  const db = new DatabaseSync(file, {readOnly: true});
  try {
    const rows = db.prepare(sql("reports", "@address", "@kind")).all({address, kind});
    return [...remote, ...rows].map(decode);
  } finally { db.close(); }
}

export async function getArchivedBuildCheckReport(
  rawId: string,
  deps?: ArchiveRuntimeDeps
): Promise<BuildCheckReport | null> {
  const normalizedId = rawId.trim().toLowerCase();

  const pg = getPgClient(deps);
  if (pg) {
    try {
      await ensurePgSchema(pg, deps);
      const rows = await pg.query(
        "SELECT report_json FROM buildcheck_reports WHERE id = $1 LIMIT 1",
        [normalizedId]
      );
      const raw = rows[0]?.report_json;
      if (raw) {
        return (
          typeof raw === "string" ? JSON.parse(raw) : raw
        ) as BuildCheckReport;
      }
    } catch {
      // Fall through to SQLite fallback
    }
  }

  const db = openSqliteDb();
  if (!db) return null;
  try {
    const row = db
      .prepare("SELECT report_json FROM reports WHERE id = ?")
      .get(normalizedId) as { report_json?: string } | undefined;
    if (!row?.report_json) return null;
    return JSON.parse(row.report_json) as BuildCheckReport;
  } catch {
    return null;
  }
}

export async function getArchivedCoverScreenshot(
  rawId: string,
  deps?: ArchiveRuntimeDeps
): Promise<ArchivedCoverResult | null> {
  const normalizedId = rawId.trim().toLowerCase();

  const pg = getPgClient(deps);
  if (pg) {
    try {
      await ensurePgSchema(pg, deps);
      const rows = await pg.query(
        "SELECT cover_url FROM buildcheck_reports WHERE id = $1 LIMIT 1",
        [normalizedId]
      );
      const coverUrl = rows[0]?.cover_url;
      if (typeof coverUrl === "string" && /^https:\/\//i.test(coverUrl)) {
        return { kind: "redirect", url: coverUrl };
      }
    } catch {
      // Fall through to SQLite fallback
    }
  }

  const db = openSqliteDb();
  if (!db) return null;
  try {
    const urlRow = db
      .prepare("SELECT cover_url FROM reports WHERE id = ?")
      .get(normalizedId) as { cover_url?: string } | undefined;
    if (urlRow?.cover_url && /^https:\/\//i.test(urlRow.cover_url)) {
      return { kind: "redirect", url: urlRow.cover_url };
    }

    const row = db
      .prepare("SELECT content_type, data FROM screenshots WHERE report_id = ?")
      .get(normalizedId) as { content_type?: string; data?: Uint8Array } | undefined;
    if (!row?.data) return null;
    return {
      kind: "bytes",
      contentType: row.content_type || "image/jpeg",
      data: Buffer.from(row.data),
    };
  } catch {
    return null;
  }
}

/** A token report that never recorded the link check. A recorded null means the check did not apply. */
const LINK_UNCHECKED_SQL = "(target_kind IN ('token_ca', 'evm_contract') AND (report_json -> 'projectLink') IS NULL)";

function buildFeedOrderClause(sort: BuildCheckFeedQuery["sort"]): string {
  if (sort === "asks") {
    return "ORDER BY asks_count DESC, created_at DESC";
  }
  if (sort === "highest") {
    return `ORDER BY CASE WHEN display_verdict = 'INSUFFICIENT_EVIDENCE' OR (display_verdict = 'VERIFIED_BUILD' AND ${LINK_UNCHECKED_SQL}) THEN 1 ELSE 0 END, COALESCE(combined_score, build_score) DESC, created_at DESC`;
  }
  if (sort === "critical") {
    return "ORDER BY CASE display_verdict WHEN 'CRITICAL_RISK' THEN 0 WHEN 'CLAIM_CONTRADICTED' THEN 1 WHEN 'UNPROVEN_HYPE' THEN 2 ELSE 3 END ASC, build_score ASC, created_at DESC";
  }
  return "ORDER BY created_at DESC";
}

export async function queryArchivedFeed(
  query: BuildCheckFeedQuery = {},
  deps?: ArchiveRuntimeDeps
): Promise<{
  items: BuildCheckFeedItem[];
  total: number;
  tally: BuildCheckFeedTally;
  backend: ArchiveBackendKind;
}> {
  const limit = Math.max(1, Math.min(90, Math.floor(query.limit ?? 30)));
  const offset = Math.max(0, Math.floor(query.offset ?? 0));
  const orderBy = buildFeedOrderClause(query.sort);
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // --- Priority 1: Neon Postgres ---
  const pg = getPgClient(deps);
  if (pg) {
    try {
      await ensurePgSchema(pg, deps);
      const conditions: string[] = [];
      const params: unknown[] = [];
      const pushParam = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };

      if (query.q?.trim()) {
        const pattern = `%${query.q.trim().toLowerCase()}%`;
        const p = pushParam(pattern);
        conditions.push(
          `(LOWER(COALESCE(symbol, '')) LIKE ${p} OR LOWER(COALESCE(name, '')) LIKE ${p} OR LOWER(COALESCE(address, '')) LIKE ${p} OR LOWER(COALESCE(deployer_address, '')) LIKE ${p} OR LOWER(headline) LIKE ${p})`
        );
      }
      if (query.kind && query.kind.toLowerCase() !== "all") {
        const kindNorm = query.kind.toLowerCase();
        if (kindNorm === "token") {
          conditions.push("(target_kind = 'token_ca' OR target_kind = 'evm_contract')");
        } else if (kindNorm === "x") {
          conditions.push("(target_kind = 'x_post' OR target_kind = 'x_profile')");
        } else {
          conditions.push(`target_kind = ${pushParam(kindNorm)}`);
        }
      }
      if (query.chain && query.chain.toLowerCase() !== "all") {
        conditions.push(`chain = ${pushParam(query.chain.toLowerCase())}`);
      }
      if (query.verdict && query.verdict.toLowerCase() !== "all") {
        conditions.push(`display_verdict = ${pushParam(query.verdict.toUpperCase())}`);
        if (query.verdict.toUpperCase() === "VERIFIED_BUILD") conditions.push(`NOT ${LINK_UNCHECKED_SQL}`);
      }
      if (query.preset === "verified") {
        conditions.push(`((display_verdict = 'VERIFIED_BUILD' AND NOT ${LINK_UNCHECKED_SQL}) OR display_verdict = 'PARTIAL_PROOF')`);
      } else if (query.preset === "fair_holders") {
        conditions.push("(holder_score IS NOT NULL AND holder_score >= 65)");
      } else if (query.preset === "hide_critical") {
        conditions.push(
          "display_verdict NOT IN ('CRITICAL_RISK', 'CLAIM_CONTRADICTED') AND (holder_score IS NULL OR holder_score >= 45)"
        );
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const countRows = await pg.query(
        `SELECT COUNT(*)::int AS n FROM buildcheck_reports ${whereClause}`,
        params
      );
      const total = Number(countRows[0]?.n ?? 0);

      const limP = `$${params.length + 1}`;
      const offP = `$${params.length + 2}`;
      const rows = await pg.query(
        `SELECT id, slug, target_kind, chain, address, symbol, name, headline,
                verdict, display_verdict, display_label, build_score, holder_score,
                combined_score, one_clip_drop, deployer_address, asks_count, cover_url, created_at,
                ${LINK_UNCHECKED_SQL} AS link_unchecked
         FROM buildcheck_reports
         ${whereClause}
         ${orderBy}
         LIMIT ${limP} OFFSET ${offP}`,
        [...params, limit, offset]
      );

      const tallyRows = await pg.query(
        `SELECT
           COUNT(*)::int AS total_reports,
           COUNT(DISTINCT COALESCE(address, id))::int AS unique_targets,
           SUM(CASE WHEN created_at >= $1::timestamptz THEN 1 ELSE 0 END)::int AS last_24h
         FROM buildcheck_reports`,
        [since24h]
      );
      const t = tallyRows[0] || {};

      return {
        items: rows.map(mapRowToFeedItem),
        total,
        tally: {
          totalReports: Number(t.total_reports ?? 0),
          uniqueTargets: Number(t.unique_targets ?? 0),
          last24h: Number(t.last_24h ?? 0),
        },
        backend: "neon",
      };
    } catch {
      // Fall through to SQLite fallback
    }
  }

  // --- Priority 2: Local SQLite Fallback ---
  const db = openSqliteDb();
  if (!db) {
    return {
      items: [],
      total: 0,
      tally: { totalReports: 0, uniqueTargets: 0, last24h: 0 },
      backend: "none",
    };
  }

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (query.q?.trim()) {
    const pattern = `%${query.q.trim().toLowerCase()}%`;
    conditions.push(
      "(LOWER(COALESCE(symbol, '')) LIKE ? OR LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(address, '')) LIKE ? OR LOWER(COALESCE(deployer_address, '')) LIKE ? OR LOWER(headline) LIKE ?)"
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (query.kind && query.kind.toLowerCase() !== "all") {
    const kindNorm = query.kind.toLowerCase();
    if (kindNorm === "token") {
      conditions.push("(target_kind = 'token_ca' OR target_kind = 'evm_contract')");
    } else if (kindNorm === "x") {
      conditions.push("(target_kind = 'x_post' OR target_kind = 'x_profile')");
    } else {
      conditions.push("target_kind = ?");
      params.push(kindNorm);
    }
  }
  if (query.chain && query.chain.toLowerCase() !== "all") {
    conditions.push("chain = ?");
    params.push(query.chain.toLowerCase());
  }
  if (query.verdict && query.verdict.toLowerCase() !== "all") {
    conditions.push("display_verdict = ?");
    if (query.verdict.toUpperCase() === "VERIFIED_BUILD") conditions.push(`NOT ${LINK_UNCHECKED_SQL}`);
    params.push(query.verdict.toUpperCase());
  }
  if (query.preset === "verified") {
    conditions.push(`((display_verdict = 'VERIFIED_BUILD' AND NOT ${LINK_UNCHECKED_SQL}) OR display_verdict = 'PARTIAL_PROOF')`);
  } else if (query.preset === "fair_holders") {
    conditions.push("(holder_score IS NOT NULL AND holder_score >= 65)");
  } else if (query.preset === "hide_critical") {
    conditions.push(
      "display_verdict NOT IN ('CRITICAL_RISK', 'CLAIM_CONTRADICTED') AND (holder_score IS NULL OR holder_score >= 45)"
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const countRow = db
      .prepare(`SELECT COUNT(*) AS n FROM reports ${whereClause}`)
      .get(...params) as { n?: number } | undefined;
    const total = Number(countRow?.n ?? 0);

    const rows = db
      .prepare(
        `SELECT id, slug, target_kind, chain, address, symbol, name, headline,
                verdict, display_verdict, display_label, build_score, holder_score,
                combined_score, one_clip_drop, deployer_address, asks_count, has_cover, cover_url, created_at,
                ${LINK_UNCHECKED_SQL} AS link_unchecked
         FROM reports
         ${whereClause}
         ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const tallyRow = db
      .prepare(
        `SELECT
           COUNT(*) AS total_reports,
           COUNT(DISTINCT COALESCE(address, id)) AS unique_targets,
           SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last_24h
         FROM reports`
      )
      .get(since24h) as
      | { total_reports?: number; unique_targets?: number; last_24h?: number }
      | undefined;

    return {
      items: rows.map(mapRowToFeedItem),
      total,
      tally: {
        totalReports: Number(tallyRow?.total_reports ?? 0),
        uniqueTargets: Number(tallyRow?.unique_targets ?? 0),
        last24h: Number(tallyRow?.last_24h ?? 0),
      },
      backend: "sqlite",
    };
  } catch {
    return {
      items: [],
      total: 0,
      tally: { totalReports: 0, uniqueTargets: 0, last24h: 0 },
      backend: "none",
    };
  }
}

export async function queryArchivedDeployers(
  options: { limit?: number; sort?: "checked" | "verified" | "flagged" } = {},
  deps?: ArchiveRuntimeDeps
): Promise<DeployerBoardEntry[]> {
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
  let orderBy = "ORDER BY checked_count DESC, last_seen_at DESC";
  if (options.sort === "verified") {
    orderBy = "ORDER BY verified_count DESC, checked_count DESC";
  } else if (options.sort === "flagged") {
    orderBy = "ORDER BY flagged_count DESC, checked_count DESC";
  }

  const pg = getPgClient(deps);
  if (pg) {
    try {
      await ensurePgSchema(pg, deps);
      const rows = await pg.query(
        `SELECT address, chain, checked_count, verified_count, flagged_count,
                latest_symbol, latest_mint, latest_report_id, last_seen_at
         FROM buildcheck_deployers
         ${orderBy}
         LIMIT $1`,
        [limit]
      );
      return rows.map(mapRowToDeployerEntry);
    } catch {
      // Fall through to SQLite
    }
  }

  const db = openSqliteDb();
  if (!db) return [];
  try {
    const rows = db
      .prepare(
        `SELECT address, chain, checked_count, verified_count, flagged_count,
                latest_symbol, latest_mint, latest_report_id, last_seen_at
         FROM deployers
         ${orderBy}
         LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map(mapRowToDeployerEntry);
  } catch {
    return [];
  }
}
