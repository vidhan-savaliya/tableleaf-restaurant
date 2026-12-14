import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { connect, migrate, type Database } from "./db.ts";
import { provision } from "./setup.ts";

const accessFile = ".local/supabase-access.txt";
async function credentials() {
  await mkdir(".local", { recursive: true });
  const password = () => randomBytes(20).toString("base64url");
  try {
    await writeFile(
      accessFile,
      [
        "Restaurant: saffron",
        "Owner: owner@saffron.test   " + password(),
        "Chef: chef@saffron.test   " + password(),
      ].join("\n"),
      { flag: "wx", mode: 0o600 },
    );
  } catch (error: any) {
    if (error.code !== "EEXIST") throw error;
  }
  const lines = (await readFile(accessFile, "utf8")).trim().split(/\r?\n/);
  const [owner, chef] = lines
    .slice(1)
    .map((line) => line.trim().split(/\s+/).at(-1));
  if (!owner || !chef || Math.min(owner.length, chef.length) < 20)
    throw new Error("Invalid local access file.");
  return { owner, chef };
}

// Only the named, private schema is touched. All schema changes and sample
// data are committed together. Re-running preserves live menu edits.
export async function installSample(
  db: Database,
  getCredentials = credentials,
) {
  return db.tx(async (q, exec) => {
    const [namespace] = await q(
      "select to_regnamespace('saffron_app') is not null as present, current_setting('search_path') as path",
    );
    if (namespace.path !== "saffron_app")
      throw Error("Wrong schema selection.");
    if (!namespace.present) {
      await q("create schema saffron_app");
      await q("revoke all on schema saffron_app from public");
      await q("create table installation (app text primary key)");
      await q("alter table installation enable row level security");
      await q("insert into installation values ('saffron-restaurant')");
    } else {
      const [marker] = await q(
        "select to_regclass('saffron_app.installation') is not null as found",
      );
      if (
        !marker.found ||
        !(await q("select 1 from installation where app='saffron-restaurant'"))
          .length
      )
        throw Error("Schema already belongs to another project.");
    }
    const scoped: Database = {
      query: q,
      tx: (fn) => fn(q, exec),
      close: async () => {},
    };
    await migrate(scoped);
    let [record] = await q("select id from restaurants where slug='saffron'");
    const created = !record;
    if (!record) {
      const { owner, chef } = await getCredentials();
      const id = await provision(
        scoped,
        "saffron",
        "Saffron",
        "owner@saffron.test",
        owner,
        chef,
      );
      record = { id };
    }
    const [counts] = await q(
      `select
      (select count(*)::int from categories where restaurant_id=$1) categories,
      (select count(*)::int from menu_items where restaurant_id=$1) dishes,
      (select count(*)::int from dining_tables where restaurant_id=$1) tables,
      (select count(*)::int from members where restaurant_id=$1) members,
      (select count(*)::int from agent_configurations where restaurant_id=$1) assistants`,
      [record.id],
    );
    if (
      created &&
      (counts.dishes !== 12 ||
        counts.categories !== 6 ||
        counts.tables !== 6 ||
        counts.members !== 2 ||
        counts.assistants !== 1)
    )
      throw Error("Incomplete dataset.");
    return { created, ...counts };
  });
}

if (import.meta.main) {
  const url = process.env.SUPABASE_URL_PG;
  if (!url || !process.env.PGPASSWORD)
    throw Error("Set SUPABASE_URL_PG and PGPASSWORD locally in .env.");
  const endpoint = new URL(url);
  if (
    !endpoint.hostname.endsWith(".pooler.supabase.com") ||
    (endpoint.port || "5432") !== "5432" ||
    endpoint.searchParams.get("sslmode") !== "verify-full" ||
    endpoint.password
  )
    throw Error(
      "Use the Supabase session pooler on port 5432 with TLS verification and a separate PGPASSWORD.",
    );
  const db = await connect(url, false, true);
  try {
    console.log("Verified saffron_app", await installSample(db));
  } catch (error: any) {
    console.error(
      "Dataset import failed",
      error.code || error.name,
      String(error.message).replaceAll(process.env.PGPASSWORD, "[redacted]"),
    );
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
