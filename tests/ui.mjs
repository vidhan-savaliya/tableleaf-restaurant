import { chromium } from "@playwright/test";
import { connect, migrate, hash } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";
import { serveWeb } from "../apps/api/web.ts";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
const db = await connect(undefined, true);
await migrate(db);
const password = "temporary-test";
await provision(
  db,
  "saffron",
  "Saffron",
  "owner@saffron.test",
  password,
  password,
);
process.env.GUEST_PORT = "0";
const messages = [];
const app = api(
  db,
  false,
  () => [{ name: "Test Wi-Fi", address: "127.0.0.1", cidr: "127.0.0.1/8" }],
  async (mail) => {
    messages.push(mail);
  },
);
serveWeb(app);
await app.locals.sharing.start("127.0.0.1", 0);
const srv = app.listen(0, "127.0.0.1");
await once(srv, "listening");
const url = "http://127.0.0.1:" + srv.address().port;
process.env.PORT = String(srv.address().port);
const browser = await chromium.launch({
  channel: process.env.BROWSER || "chrome",
  headless: true,
});
try {
  await mkdir(".local", { recursive: true });
  const errors = [];
  async function load(path, width = 1366, height = 940) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(9000);
    page.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("401"))
        console.log(m.text().slice(0, 300));
    });
    await page.goto(url + path);
    return page;
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const [{ token }] = await db.query(
    "select token from dining_tables where label='Table 4'",
  );
  const desktop = await load("/r/saffron?table=" + token);
  const mobile = await load("/r/saffron?table=" + token, 390, 844);
  for (const [page, name] of [
    [desktop, "desktop"],
    [mobile, "mobile"],
  ]) {
    await page.getByText("Our menu").waitFor();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: ".local/" + name + ".png" });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
  }
  await click(mobile, "Add Paneer Tikka");
  await mobile
    .getByRole("dialog")
    .getByRole("button", { name: /Add ·/ })
    .click();
  await click(mobile, "Your cart, 1 items");
  await click(mobile, "Place order · Table 4");
  await mobile.getByText("received", { exact: true }).first().waitFor();
  const signIn = async (role) => {
    const p = await load("/r/saffron/staff");
    await p.getByLabel("Email").fill(role + "@saffron.test");
    await p.getByLabel("Password").fill(password);
    await click(p, "Sign in");
    return p;
  };
  const kitchen = await signIn("chef");
  for (const action of ["Accept", "Start preparing", "Mark ready"])
    await click(kitchen, action);
  await mobile
    .locator(".tag")
    .getByText("ready")
    .or(mobile.locator(".tag").filter({ hasText: "ready" }))
    .first()
    .waitFor();
  const owner = await signIn("owner");
  await owner.getByText("Active orders").waitFor();
  await owner.screenshot({ path: ".local/owner.png" });
  await owner.locator("aside").getByText("Orders", { exact: true }).click();
  await click(owner, "Mark served");
  await click(owner, "Tables & QR");
  await owner.locator(".qr").first().waitFor();
  await click(owner, "Chatbot & voice");
  await click(owner, "Configure assistant");
  await owner.getByLabel("Greeting").fill("Hi from Saffron");
  await click(owner, "Save");
  await owner.getByText("Hi from Saffron").waitFor();
  await click(mobile, "Close");
  await click(mobile, "Reserve a table");
  await mobile.getByLabel("Name", { exact: true }).fill("Guest");
  await mobile.getByLabel("Phone", { exact: true }).fill("9999999999");
  await mobile.getByLabel("Date", { exact: true }).fill("2035-01-01");
  await mobile.getByLabel("Time", { exact: true }).fill("18:30");
  await click(mobile, "Request reservation");
  await mobile.getByText("Request received").waitFor();
  await click(owner, "Reservations");
  await click(owner, "Confirm");
  await owner.getByText("confirmed", { exact: true }).waitFor();
  await desktop.addInitScript(() => {
    window.spoken = [];
    window.SpeechRecognition = class {
      start() {
        window.mic = this;
      }
      abort() {
        window.mic = null;
      }
    };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak(utterance) {
          if (window.mic) throw Error("Listening during speech");
          window.spoken.push(utterance.text);
          setTimeout(() => utterance.onend(), 30);
        },
        cancel() {},
      },
    });
  });
  await desktop.reload();
  await click(desktop, "Chat with restaurant");
  await desktop.getByText("Hi from Saffron").waitFor();
  await click(desktop, "Start voice chat");
  const say = async (text) => {
    await desktop.waitForFunction(() => !!window.mic);
    await desktop.evaluate(
      (transcript) => window.mic.onresult({ results: [[{ transcript }]] }),
      text,
    );
  };
  await say("reserve");
  await say("two");
  await desktop.getByText(/Which date/).waitFor();
  await desktop.waitForFunction(() => !!window.mic);
  assert.equal(await desktop.evaluate(() => window.spoken.length), 3);
  await click(desktop, "End voice");
  assert.equal(await desktop.evaluate(() => !!window.mic), false);
  await desktop.getByLabel("Message", { exact: true }).fill("tomorrow");
  await click(desktop, "Send");
  await desktop.getByText(/What time/).waitFor();
  await click(desktop, "Start voice chat");
  await say("cancel");
  await desktop.getByText(/Cleared/).waitFor();
  await desktop.getByRole("button", { name: "Start voice chat" }).waitFor();
  assert.equal(await desktop.evaluate(() => !!window.mic), false);
  await click(desktop, "Start voice chat");
  await desktop.waitForFunction(() => !!window.mic);
  await desktop.evaluate(() => window.mic.onerror({ error: "not-allowed" }));
  await desktop.getByText(/Allow microphone/).waitFor();
  await click(desktop, "Start voice chat");
  await desktop.waitForFunction(() => !!window.mic);
  await desktop.evaluate(() =>
    window.mic.onresult({
      results: [
        Object.assign([{ transcript: "two garlic" }], { isFinal: false }),
      ],
    }),
  );
  await desktop.getByText("two garlic…").waitFor();
  await say("add two garlic naan and one mango lassi");
  await desktop.locator(".chatBasket").waitFor();
  await desktop.screenshot({ path: ".local/assistant.png" });
  await click(desktop, "Close");
  await click(desktop, "Add Paneer Tikka");
  await desktop
    .getByRole("dialog")
    .getByRole("button", { name: /Add ·/ })
    .click();
  await desktop.reload();
  await click(desktop, "Your cart, 4 items");
  await desktop.getByRole("dialog").getByText("Garlic Naan").waitFor();
  assert.equal(await kitchen.getByText("#2 · Table 4").count(), 0);
  await click(desktop, "Place order · Table 4");
  await kitchen.getByText("#2 · Table 4").waitFor();
  await kitchen.getByText("2 × Garlic Naan").waitFor();
  await kitchen.getByText("1 × Mango Lassi").waitFor();
  await kitchen.getByText("1 × Paneer Tikka").waitFor();
  await mobile.goto(url + "/r/saffron");
  await click(mobile, "Add Lamb Biryani");
  await mobile
    .getByRole("dialog")
    .getByRole("button", { name: /Add ·/ })
    .click();
  await mobile.locator(".checkoutDock").click();
  await mobile.getByLabel("Dining table").waitFor();
  await click(mobile, "Pickup");
  await mobile.getByLabel("Pickup name").fill("Sample");
  await mobile.getByLabel("Phone number").fill("9876543210");
  await click(mobile, "Place order · Pickup");
  await kitchen.getByText("#3 · Pickup").waitFor();
  await click(mobile, "Close");
  await click(mobile, "Chat with restaurant");
  await click(mobile, "हिन्दी");
  await mobile
    .getByLabel("Message", { exact: true })
    .fill("दो गार्लिक नान चाहिए");
  await click(mobile, "Send");
  await mobile.locator(".chatBasket").waitFor();
  await mobile.screenshot({ path: ".local/assistant-mobile.png" });
  await click(owner, "Staff & settings");
  await click(owner, "Member");
  const form = owner.getByRole("dialog");
  await form.getByLabel("Name", { exact: true }).fill("Manager");
  await form.getByLabel("Email", { exact: true }).fill("admin@saffron.test");
  await form.getByLabel(/Password/).fill(password);
  await form.getByLabel("Role").selectOption("admin");
  await click(owner, "Save");
  await owner.getByText("Manager · admin").waitFor();
  const admin = await signIn("admin");
  await admin.getByRole("heading", { name: "Orders", exact: true }).waitFor();
  assert.equal(await admin.getByText("Staff & settings").count(), 0);
  assert.equal(
    await admin.getByRole("button", { name: "Menu", exact: true }).count(),
    0,
  );
  await click(admin, "Dish availability");
  await admin.getByText("Butter Chicken", { exact: true }).waitFor();
  await click(admin, "Mark sold out · Garlic Naan");
  await admin
    .getByRole("button", { name: "Make available · Garlic Naan" })
    .waitFor();
  await mobile.evaluate(() => window.dispatchEvent(new Event("focus")));
  await mobile
    .locator('button[aria-label="Add Garlic Naan"]:disabled')
    .waitFor();
  await click(kitchen, "Dish availability");
  await click(kitchen, "Make available · Garlic Naan");
  await kitchen
    .getByRole("button", { name: "Mark sold out · Garlic Naan" })
    .waitFor();
  await kitchen.screenshot({ path: ".local/kitchen-stock.png" });
  await kitchen.getByRole("button", { name: /Kitchen queue/ }).click();
  await click(owner, "Menu");
  await click(owner, "Dish");
  await form.getByLabel("Name", { exact: true }).fill("House curry");
  await form.getByLabel("Price (₹)").fill("295");
  const file = form.locator('input[type="file"]');
  await file.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("broken"),
  });
  await form.getByText(/Could not read the photo/).waitFor();
  await file.setInputFiles("public/special.png");
  await form.getByAltText("Dish photo preview").waitFor();
  await owner.screenshot({ path: ".local/dish-photo.png" });
  await click(owner, "Save");
  const createdDish = owner
    .locator("article")
    .filter({ hasText: "House curry" });
  await createdDish.locator(".uploaded img").waitFor();
  await createdDish.getByText("Edit", { exact: true }).click();
  await form.getByText("Replace photo").waitFor();
  await form.getByLabel("Description").fill("Freshly prepared");
  await click(owner, "Save");
  await form.waitFor({ state: "hidden" });
  await click(owner, "Tables & QR");
  await owner.getByLabel("Number of tables").fill("10");
  await owner.getByText(/Will add 4 new tables/).waitFor();
  await click(owner, "Generate QR codes");
  await owner.getByAltText("Open Table 10").waitFor();
  assert.equal(await owner.locator(".qr").count(), 10);
  await owner.screenshot({ path: ".local/numbered-tables.png" });
  await owner.getByText("Restaurant Wi-Fi", { exact: true }).waitFor();
  const share = await owner.locator(".qrDestination a").getAttribute("href");
  const alias = await owner
    .locator('a[href*="?table="]')
    .first()
    .getAttribute("href");
  const code = await owner.locator("strong.tableCode").first().innerText();
  assert.equal(share, new URL(share).origin + "/r/saffron");
  assert.equal(
    alias,
    share +
      "?table=" +
      (
        await db.query("select token from dining_tables where label='Table 1'")
      )[0].token,
  );
  await owner.emulateMedia({ media: "print" });
  const printCard = owner.locator(".printTable").first();
  await printCard.locator(".cardHeading strong").waitFor();
  assert.equal(await printCard.locator(".tableActions").isVisible(), false);
  await owner.screenshot({ path: ".local/printed-qr.png" });
  await owner.emulateMedia({ media: "screen" });
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  phone.setDefaultTimeout(10000);
  await phone.goto(share);
  await phone.getByText("Our menu").waitFor();
  const guestPhoto = phone
    .locator("article")
    .filter({ hasText: "House curry" })
    .locator(".uploaded img");
  await guestPhoto.scrollIntoViewIfNeeded();
  await guestPhoto.evaluate((img) => img.decode());
  assert.ok(await guestPhoto.evaluate((img) => img.naturalWidth > 0));
  console.log(
    "Owner dish upload, edit, guest photo and numbered QR cards passed",
  );
  assert.equal(await phone.getByText(/staff sign in/i).count(), 0);
  const guestOrigin = new URL(share).origin;
  for (const path of [
    "/r/saffron/staff",
    "/api/saffron/manage",
    "/api/other/menu",
    "/api/_platform/restaurants",
    "/owner",
    "/.env",
  ]) {
    assert.equal((await phone.request.get(guestOrigin + path)).status(), 403);
  }
  assert.equal(
    (
      await phone.request.post(guestOrigin + "/api/saffron/login", { data: {} })
    ).status(),
    403,
  );
  await click(phone, "Add Punjabi Samosa");
  await phone
    .getByRole("dialog")
    .getByRole("button", { name: /Add ·/ })
    .click();
  await phone.locator(".checkoutDock").click();
  await phone.getByLabel("Dining table").selectOption({ label: "Table 1" });
  await phone.screenshot({ path: ".local/guest-cart.png" });
  const field = phone.getByLabel("Table code");
  await field.fill(code === "000000" ? "111111" : "000000");
  await click(phone, "Place order · Table 1");
  await phone.getByRole("alert").waitFor();
  await field.fill(code);
  await click(phone, "Place order · Table 1");
  await kitchen.getByText("#4 · Table 1").waitFor();
  // A fresh listener loses all in-memory state. The original card still works.
  await app.locals.sharing.stop();
  await app.locals.sharing.start("127.0.0.1", Number(new URL(share).port));
  await phone.route(
    "**/api/saffron/menu?table=*",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "Starting service",
      }),
    { times: 1 },
  );
  await phone.goto(alias);
  await phone.getByText(/Your menu will open automatically/).waitFor();
  await phone.getByText("Our menu").waitFor();
  await phone.locator(".top .table").getByText("Table 1").waitFor();
  await phone.screenshot({ path: ".local/qr-table-menu.png" });
  await click(phone, "Add Garlic Naan");
  await phone
    .getByRole("dialog")
    .getByRole("button", { name: /Add ·/ })
    .click();
  await phone.locator(".checkoutDock").click();
  await phone.getByText("Verified by table QR").waitFor();
  await click(phone, "Place order · Table 1");
  await kitchen.getByText("#5 · Table 1").waitFor();
  const lastTable = owner.locator(".tableCard").filter({ hasText: "Table 10" });
  const oldLink = await lastTable.getByText("Open menu").getAttribute("href");
  owner.once("dialog", (dialog) => dialog.accept());
  await lastTable.getByText("Remove", { exact: true }).click();
  await lastTable.waitFor({ state: "detached" });
  await phone.goto(oldLink);
  await phone.getByText(/QR code has expired/).waitFor();
  await click(owner, "Generate QR codes");
  await lastTable.waitFor();
  assert.notEqual(
    await lastTable.getByText("Open menu").getAttribute("href"),
    oldLink,
  );
  console.log(
    "Wi-Fi QR survived a restart, selected the right table and was revoked on removal",
  );
  await db.query(
    "insert into platform_owner(email,password_hash) values($1,$2)",
    ["test@platform.example", await hash(password)],
  );
  const main = await load("/", 1366, 820),
    applicant = await load("/", 390, 844);
  for (const [p, device] of [
    [main, "desktop"],
    [applicant, "mobile"],
  ]) {
    await p.getByRole("heading", { name: "From table to kitchen." }).waitFor();
    await p.waitForLoadState("networkidle");
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.equal(await p.locator('a[href^="/r/"],form').count(), 0);
    await p.screenshot({
      path: ".local/landing-" + device + ".png",
      fullPage: true,
    });
    await p.getByText("Do guests need an app?").click();
    await p.getByText(/Guests open the table link/).waitFor();
    await p
      .locator(".introActions")
      .getByRole("link", { name: "Register your restaurant" })
      .click();
    await p.waitForURL(url + "/register");
    await p
      .getByRole("heading", { name: "Register your restaurant" })
      .waitFor();
    await p.waitForLoadState("networkidle");
    await p.screenshot({ path: ".local/welcome-" + device + ".png" });
  }
  await applicant.getByLabel("Restaurant name").fill("Olive House");
  assert.equal(
    await applicant.locator("[name=slug]").inputValue(),
    "olive-house",
  );
  await applicant.getByLabel("Restaurant phone").fill("+91 98765 43210");
  await applicant.getByLabel("Restaurant address").fill("Park Street, Pune");
  await click(applicant, "Continue");
  await applicant.getByLabel("Owner name").fill("Test Owner");
  await applicant.getByLabel("Email").fill("olive@restaurant.example");
  await applicant.getByLabel("Password", { exact: true }).fill(password);
  await applicant.getByLabel("Confirm password").fill(password);
  await click(applicant, "Submit for review");
  await applicant.getByText("Check status or sign in").click();
  const attempt = async (p, email) => {
    await p.getByLabel("Email").fill(email);
    await p.getByLabel("Password").fill(password);
    await click(p, "Sign in");
  };
  await attempt(applicant, "olive@restaurant.example");
  await applicant.getByText(/pending platform owner approval/).waitFor();
  await main.getByText("Platform owner", { exact: true }).click();
  await attempt(main, "test@platform.example");
  await main.getByText("Olive House", { exact: true }).waitFor();
  await main.screenshot({ path: ".local/platform.png" });
  await click(main, "Approve");
  await click(main, "Approve restaurant");
  const card = main.locator("article").filter({ hasText: "Olive House" });
  await card.getByText("Live", { exact: true }).waitFor();
  await card.getByText("Details & access").click();
  await main.getByText(/Test Owner · owner/).waitFor();
  await click(applicant, "Sign in");
  await applicant.getByText("Set up your menu").waitFor();
  await click(applicant, "Tables & QR");
  await applicant.getByLabel("Number of tables").fill("3");
  await click(applicant, "Generate QR codes");
  await applicant.getByAltText("Open Table 3").waitFor();
  assert.equal(await applicant.locator(".qr").count(), 3);
  assert.ok(
    await applicant.evaluate(() => document.body.scrollWidth <= innerWidth),
  );
  await applicant.screenshot({ path: ".local/numbered-mobile.png" });
  const oliveLink = await applicant
    .locator(".qrActions")
    .first()
    .getByText("Open menu")
    .getAttribute("href");
  await phone.goto(oliveLink);
  await phone.getByText("Olive House", { exact: true }).waitFor();
  await phone.locator(".top .table").getByText("Table 1").waitFor();
  await main.getByText("All restaurants", { exact: false }).click();
  await main
    .locator("article")
    .filter({ hasText: "Saffron" })
    .getByText("History")
    .click();
  await main.getByRole("dialog").getByText("Order history").waitFor();
  await click(main, "Close");
  await main
    .locator("article")
    .filter({ hasText: "Saffron" })
    .getByText("Details & access")
    .click();
  const manager = main
    .locator("article")
    .filter({ hasText: "Manager · admin" });
  await manager.getByText("Edit access").click();
  await main.getByLabel("Role").selectOption("staff");
  await main.getByRole("dialog").getByLabel("reservations").check();
  await click(main, "Save");
  await main.getByText("Manager · staff").waitFor();
  await main.getByText("All restaurants", { exact: false }).click();
  await main.setViewportSize({ width: 390, height: 844 });
  await main.getByText("Olive House", { exact: true }).waitFor();
  assert.ok(await main.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click(main, "Sign out");
  await main.getByLabel("Password").waitFor();
  await main.getByText("Forgot password?").click();
  await main.getByLabel("Email").fill("test@platform.example");
  await click(main, "Request reset link");
  await main.getByText("Request submitted").waitFor();
  assert.equal(messages.length, 1);
  const reset = messages[0].text.match(/http[^\s]+/)[0];
  await main.goto(reset);
  await main.getByLabel("New password").fill("new-password-test");
  await main.getByLabel("Confirm password").fill("new-password-test");
  await click(main, "Save new password");
  await main.getByText("Password changed").waitFor();
  await main.getByText("Back to sign in").click();
  await main.getByLabel("Email").fill("test@platform.example");
  await main.getByLabel("Password").fill("new-password-test");
  await click(main, "Sign in");
  await main.getByText("Olive House", { exact: true }).waitFor();
  await click(applicant, "Sign out");
  await applicant.getByText("Forgot password?").click();
  await applicant.getByLabel("Email").fill("olive@restaurant.example");
  await click(applicant, "Request reset link");
  await applicant.getByText("Request submitted").waitFor();
  assert.equal(messages.length, 2);
  await applicant.goto(messages[1].text.match(/http[^\s]+/)[0]);
  await applicant.getByLabel("New password").fill("restaurant-password-test");
  await applicant
    .getByLabel("Confirm password")
    .fill("restaurant-password-test");
  await click(applicant, "Save new password");
  await applicant.getByText("Password changed").waitFor();
  console.log(
    "Restaurant and platform recovery via captured email and kitchen availability passed",
  );
  console.log(
    "Mobile registration, approval, separate dashboard access and order history passed",
  );
  console.log(
    "Admin, guest link isolation, wrong-code rejection, manual and QR kitchen tickets passed",
  );
  assert.deepEqual(errors, []);
  console.log("Desktop, mobile, kitchen, owner and chat passed");
} finally {
  await app.locals.sharing.stop();
  await browser.close();
  srv.close();
  await db.close();
}
