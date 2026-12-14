import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const derive = promisify(scrypt);
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function hash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const key = (await derive(password, salt, 64)) as Buffer;
  return salt + ":" + key.toString("hex");
}
export async function verify(password: string, stored: string) {
  const computed = await hash(password, stored.split(":")[0]);
  return timingSafeEqual(Buffer.from(stored), Buffer.from(computed));
}
export type Row = Record<string, any>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;
export type Database = {
  query: Query;
  qualified?: Query;
  tx: <T>(
    fn: (q: Query, exec: (sql: string) => Promise<unknown>) => Promise<T>,
  ) => Promise<T>;
  close: () => Promise<void>;
};
// Static statements mark each application table with @. so pooled connections
// can execute a single command without relying on session search_path.
export function statements(db: Database): Query {
  const query = db.qualified ?? db.query;
  const prefix = db.qualified ? "saffron_app." : "";
  return (sql, params) => query(sql.replaceAll("@.", prefix), params);
}
export function configuredUrl() {
  return (
    process.env.DATABASE_URL ||
    (process.env.PGPASSWORD && process.env.SUPABASE_URL_PG) ||
    undefined
  );
}
export async function connect(
  url?: string,
  memory = false,
  isolated = !!url && url === process.env.SUPABASE_URL_PG,
): Promise<Database> {
  let db: Database;
  if (url) {
    const endpoint = new URL(url);
    if (endpoint.hostname.endsWith(".pooler.supabase.com")) {
      if (isolated && process.env.SUPABASE_POOL_MODE === "transaction")
        endpoint.port = "6543";
      endpoint.searchParams.set("sslmode", "verify-full");
      endpoint.searchParams.set(
        "sslrootcert",
        fileURLToPath(new URL("./prod-ca-2021.crt", import.meta.url)),
      );
      url = endpoint.toString();
    }
    const scopedTransaction = isolated && endpoint.port === "6543";
    const pool = new pg.Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 120000,
      connectionTimeoutMillis: 12000,
      onConnect: async (client) => {
        if (isolated && !scopedTransaction)
          await client.query("SET search_path TO saffron_app");
      },
    });
    pool.on("error", (error) =>
      console.error("Database connection dropped", error.name),
    );
    db = {
      qualified: isolated
        ? async (s, p) => (await pool.query(s, p)).rows
        : undefined,
      // Transaction pooling can change the underlying server session after each commit.
      query: async (s, p) =>
        scopedTransaction
          ? db.tx((q) => q(s, p))
          : (await pool.query(s, p)).rows,
      close: () => pool.end(),
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query("begin");
          if (scopedTransaction)
            await c.query("SET LOCAL search_path TO saffron_app");
          const result = await fn(
            async (s, p) => (await c.query(s, p)).rows,
            (s) => c.query(s),
          );
          await c.query("commit");
          return result;
        } catch (e) {
          await c.query("rollback");
          throw e;
        } finally {
          c.release();
        }
      },
    };
  } else {
    if (!memory) await mkdir(".local", { recursive: true });
    const local = new PGlite(memory ? "memory://" : ".local/pgdata");
    db = {
      query: async (s, p) => (await local.query<Row>(s, p)).rows,
      close: () => local.close(),
      tx: (fn) =>
        local.transaction((t) =>
          fn(
            async (s, p) => (await t.query<Row>(s, p)).rows,
            (s) => t.exec(s),
          ),
        ),
    };
  }
  return db;
}
export async function migrate(db: Database) {
  const dir = new URL("./migrations/", import.meta.url);
  await db.query(
    "create table if not exists migrations (version text primary key)",
  );
  for (const version of (await readdir(dir))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (
      (await db.query("select 1 from migrations where version=$1", [version]))
        .length
    )
      continue;
    const sql = await readFile(new URL(version, dir), "utf8");
    await db.tx(async (q, exec) => {
      await exec(sql);
      await q("insert into migrations values($1)", [version]);
    });
  }
}
