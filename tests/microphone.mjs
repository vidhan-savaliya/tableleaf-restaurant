// Pass a synthesized 16-bit PCM WAV as the first argument. No actual microphone is opened.
import { chromium } from "@playwright/test";
import { connect, migrate } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";
import { serveWeb } from "../apps/api/web.ts";
import path from "node:path";
import { once } from "node:events";
import { access } from "node:fs/promises";
const wav = path.resolve(process.argv[2]);
await access(wav);
const db = await connect(undefined, true);
await migrate(db);
await provision(
  db,
  "saffron",
  "Saffron",
  "test@saffron.test",
  "test-only-password",
  "test-only-password",
);
const app = api(db);
serveWeb(app);
const srv = app.listen(0, "127.0.0.1");
await once(srv, "listening");
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--use-file-for-fake-audio-capture=" + wav + "%noloop",
  ],
});
let ok = false;
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak(u) {
          setTimeout(() => u.onend(), 50);
        },
        cancel() {},
      },
    });
  });
  await page.goto("http://127.0.0.1:" + srv.address().port + "/r/saffron");
  await page.getByLabel("Chat with restaurant").click();
  await page.getByLabel("Voice settings").click();
  await page.getByLabel("Recognition").selectOption("local");
  await page.getByText("Start voice chat").click();
  try {
    await page.getByText(/That slot is available/).waitFor({ timeout: 33000 });
    console.log(
      "Local speech test passed",
      await page.locator(".me").first().textContent(),
    );
    ok = true;
  } finally {
    if (!ok) console.log(await page.locator("dialog").innerText());
  }
} finally {
  await browser.close();
  srv.close();
  await db.close();
  process.exit(ok ? 0 : 1);
}
