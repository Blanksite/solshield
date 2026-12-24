import { Pool, neon } from "@neondatabase/serverless";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { resolve } from "node:path";

type Row = Record<string, unknown>;

export interface DetoxQuery {
  all(sql: string, ...values: SQLInputValue[]): Promise<Row[]>;
  get(sql: string, ...values: SQLInputValue[]): Promise<Row | undefined>;
  run(sql: string, ...values: SQLInputValue[]): Promise<number>;
}

export interface DetoxDatabase extends DetoxQuery {
  transaction<T>(callback: (query: DetoxQuery) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const sqliteQueues = new Map<string, Promise<void>>();

export function sqliteDatabase(path: string): DetoxDatabase {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  const key = path === ":memory:" ? null : resolve(path);
  let privateQueue: Promise<void> = Promise.resolve();

  function serialize<T>(callback: () => Promise<T>): Promise<T> {
    const previous = key !== null ? sqliteQueues.get(key) ?? Promise.resolve() : privateQueue;
    const result = previous.then(callback);
    const next = result.then(() => undefined, () => undefined);
    if (key !== null) {
      sqliteQueues.set(key, next);
      void next.then(() => { if (sqliteQueues.get(key) === next) sqliteQueues.delete(key); });
    } else {
      privateQueue = next;
    }
    return result;
  }

  const raw: DetoxQuery = {
    all: async (sql, ...values) => db.prepare(sql).all(...values),
    get: async (sql, ...values) => db.prepare(sql).get(...values),
    run: async (sql, ...values) => Number(db.prepare(sql).run(...values).changes),
  };
  return {
    all: (sql, ...values) => serialize(() => raw.all(sql, ...values)),
    get: (sql, ...values) => serialize(() => raw.get(sql, ...values)),
    run: (sql, ...values) => serialize(() => raw.run(sql, ...values)),
    close: () => serialize(async () => { db.close(); }),
    transaction: callback => serialize(async () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await callback(raw);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }),
  };
}

function postgresSql(sql: string, schema: string) {
  let index = 0;
  return sql
    .replace(/\b(detox_settings|detox_profiles|detox_wallets|detox_changes|detox_exploits|detox_verify_limits|detox_login_challenge|detox_login_session)\b/g, `${schema}.$1`)
    .replace(/\?/g, () => "$" + ++index);
}

export function postgresDatabase(connectionString: string, schema: string): DetoxDatabase {
  if (!/^wallet_detox(?:_test_[a-f0-9]+)?$/.test(schema)) throw new Error("Invalid Wallet Detox database schema.");
  const http = neon(connectionString, { fullResults: true });
  const pool = new Pool({ connectionString, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 5_000 });
  pool.on("error", () => console.error("Wallet Detox lost an idle database connection."));

  const query = (execute: (sql: string, values: SQLInputValue[]) => Promise<{ rows: Row[]; rowCount: number | null }>): DetoxQuery => ({
    all: async (text, ...values) => (await execute(postgresSql(text, schema), values)).rows,
    get: async (text, ...values) => (await execute(postgresSql(text, schema), values)).rows[0],
    run: async (text, ...values) => (await execute(postgresSql(text, schema), values)).rowCount ?? 0,
  });

  return {
    ...query((sql, values) => http.query(sql, values)),
    close: () => pool.end(),
    async transaction(callback) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '8s'");
        // Keep the wallet cap, recipient throttling and delivery leases atomic across instances.
        await client.query("SELECT pg_advisory_xact_lock(729195381)");
        const result = await callback(query((sql, values) => client.query(sql, values)));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
