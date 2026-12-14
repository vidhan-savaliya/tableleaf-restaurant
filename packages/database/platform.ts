import { randomBytes } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { connect, configuredUrl, migrate, hash, type Database } from "./db.ts";

export async function bootstrap(db: Database, hosted: boolean) {
  if ((await db.query("select 1 from platform_owner")).length) return;
  await mkdir(".local", { recursive: true });
  const filename = hosted
    ? ".local/platform-access.txt"
    : ".local/demo-platform-access.txt";
  const email = "owner@tableleaf.test";
  try {
    await writeFile(
      filename,
      "Platform owner\nEmail: " +
        email +
        "\nPassword: " +
        randomBytes(24).toString("base64url") +
        "\n",
      { mode: 0o600, flag: "wx" },
    );
  } catch (e: any) {
    if (e.code !== "EEXIST") throw e;
  }
  const password = (await readFile(filename, "utf8")).match(
    /^Password: ([a-zA-Z0-9_-]{32})$/m,
  )?.[1];
  if (!password) throw Error("Platform credential file is incomplete.");
  await db.query(
    "insert into platform_owner(email,password_hash) values($1,$2) on conflict(singleton) do nothing",
    [email, await hash(password)],
  );
  console.log("Platform sign-in saved to " + filename);
}
if (import.meta.main) {
  const url = configuredUrl();
  const db = await connect(url);
  try {
    if (url === process.env.SUPABASE_URL_PG && url) {
      const [m] = await db.query("select app from saffron_app.installation");
      if (m?.app !== "saffron-restaurant")
        throw Error("Unexpected installation");
    }
    await migrate(db);
    await bootstrap(db, !!url);
  } finally {
    await db.close();
  }
}
