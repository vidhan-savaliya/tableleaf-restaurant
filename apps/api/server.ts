import { configuredUrl, connect, migrate } from "../../packages/database/db.ts";
import { demo } from "../../packages/database/setup.ts";
import { bootstrap } from "../../packages/database/platform.ts";
import { serveWeb } from "./web.ts";
import { api } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const dev = process.argv.includes("--dev");
if (dev) {
  const { build } = await import("vite");
  await build();
}
const url = configuredUrl();
if (process.env.NODE_ENV === "production") {
  if (!url)
    throw new Error("Production requires a configured PostgreSQL database.");
  if (!process.env.PUBLIC_URL?.startsWith("https://"))
    throw new Error("Set PUBLIC_URL to the deployed HTTPS origin.");
}
const db = await connect(url);
if (!url) {
  await migrate(db);
  await demo(db);
  await bootstrap(db, false);
}
const app = api(db);
serveWeb(app);
try {
  await app.locals.sharing.start();
} catch (error) {
  console.error(
    "Wi-Fi menu offline.",
    error instanceof Error
      ? error.message
      : "Check GUEST_ADDRESS and GUEST_PORT.",
  );
}
const server = app.listen(port, host, () =>
  console.log("Restaurant running at http://" + host + ":" + port),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () =>
    server.close(async () => {
      await app.locals.sharing.stop();
      await db.close();
      process.exit(0);
    }),
  );
