import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import QRCode from "qrcode";

import { connect, migrate } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";

test("restaurant API", async (t) => {
  const db = await connect(process.env.TEST_DATABASE_URL, true);
  t.after(() => db.close());
  await migrate(db);
  await migrate(db);
  const password = "test-password-only",
    email = "owner@example.test";
  const rid = await provision(db, "saffron", "Test", email, password, password);
  await provision(db, "other", "Other", email, password);
  const app = api(db),
    root = "/api/saffron",
    owner = request.agent(app),
    chef = request.agent(app),
    guest = request.agent(app);
  const send = (path: string, data: unknown, client = guest) =>
    client
      .post(root + path)
      .set("X-Restaurant", "1")
      .send(data as any);
  const signedIn = await send("/login", { email, password }, owner).expect(200);
  await send("/login", { email: "chef@saffron.test", password }, chef).expect(
    200,
  );
  const load = async () => (await owner.get(root + "/manage").expect(200)).body;
  const data = await load();
  const item = data.items[0],
    table = data.tables[0];
  const body = {
    request_id: randomUUID(),
    items: [{ id: item.id, qty: 2, choice: "Hot", price: item.price }],
    total: 0,
    table: table.token,
  };
  await t.test(
    "HTTPS dashboards and QR downloads use the configured restaurant URL",
    async () => {
      const original = process.env.PUBLIC_URL;
      try {
        process.env.PUBLIC_URL = "https://menus.example.test/";
        const deployed = api(db);
        const cookie = signedIn.headers["set-cookie"][0].split(";")[0];
        const profile = await request(deployed)
          .get(root + "/manage")
          .set("Host", "untrusted.example.test")
          .set("Cookie", cookie)
          .expect(200);
        assert.equal(profile.body.qrMode, "public");
        assert.equal(
          profile.body.menuUrl,
          "https://menus.example.test/r/saffron",
        );
        assert.equal(
          profile.body.tables[0].qrUrl,
          profile.body.menuUrl + "?table=" + table.token,
        );
        const png = await request(deployed)
          .get(root + "/manage/qr/" + table.id)
          .set("Cookie", cookie)
          .expect(200);
        assert.deepEqual(
          png.body,
          await QRCode.toBuffer(profile.body.tables[0].qrUrl, { width: 512 }),
        );
      } finally {
        if (original === undefined) delete process.env.PUBLIC_URL;
        else process.env.PUBLIC_URL = original;
      }
    },
  );
  await t.test(
    "numbered tables are scoped, ordered and safe to regenerate",
    async () => {
      const path = "/manage/numbered-tables";
      await send(path, { count: 10 }, chef).expect(403);
      for (const count of [0, -1, 2.5, 201, "10"])
        await send(path, { count }, owner).expect(400);
      await send(
        "/manage/table",
        { label: "Patio", active: true },
        owner,
      ).expect(200);
      await send(
        "/manage/table",
        { label: "Table 7", active: false },
        owner,
      ).expect(200);
      const results = await Promise.all([
        send(path, { count: 10 }, owner).expect(200),
        send(path, { count: 10 }, owner).expect(200),
      ]);
      assert.equal(results[0].body.created + results[1].body.created, 3);
      await send(path, { count: 3 }, owner).expect(200, { created: 0 });
      const { tables } = await load();
      assert.deepEqual(
        tables.map((t: any) => t.label),
        ["Patio", ...Array.from({ length: 10 }, (_, i) => "Table " + (i + 1))],
      );
      assert.equal(new Set(tables.map((t: any) => t.token)).size, 11);
      assert.equal(tables[7].active, false);
      assert.equal(tables[1].token, table.token);
      assert.equal(
        (await guest.get(root + "/menu?table=" + tables[10].token).expect(200))
          .body.table.label,
        "Table 10",
      );
      await guest.get("/api/other/menu?table=" + tables[10].token).expect(404);
    },
  );
  await t.test(
    "dish photos are owner-only, scoped, replaceable and removed with a preset",
    async () => {
      const bytes = await sharp({
        create: { width: 70, height: 40, channels: 3, background: "orange" },
      })
        .jpeg()
        .toBuffer();
      const photoUpload = "data:image/jpeg;base64," + bytes.toString("base64");
      const upload = { ...item, photoUpload };
      await send("/manage/item", upload).expect(401);
      await send("/manage/item", upload, chef).expect(403);
      await send(
        "/manage/item",
        { ...item, photoUpload: "data:image/jpeg;base64,/9gAAQ==" },
        owner,
      ).expect(400);
      await send("/manage/item", upload, owner).expect(200);
      const current = (await load()).items[0];
      const path = "/photos/" + current.photo;
      assert.equal(current.photo.length, 36);
      assert.equal(current.photoUpload, undefined);
      const photo = await guest
        .get(root + path)
        .expect(200)
        .expect("Content-Type", "image/webp");
      assert.equal((await sharp(photo.body).metadata()).width, 70);
      await guest.get("/api/other" + path).expect(404);
      await send(
        "/manage/item",
        { ...data.items[1], photo: current.photo },
        owner,
      ).expect(409);
      await send(
        "/manage/item",
        { ...current, description: "Updated" },
        owner,
      ).expect(200);
      await guest.get(root + path).expect(200);
      await send("/manage/item", upload, owner).expect(200);
      await guest.get(root + path).expect(404);
      const next = (await load()).items[0].photo;
      await guest.get(root + "/photos/" + next).expect(200);
      await send("/manage/item", item, owner).expect(200);
      await guest.get(root + "/photos/" + next).expect(404);
      assert.equal((await db.query("select * from dish_photos")).length, 0);
    },
  );
  await t.test(
    "owner-created restaurant admin is scoped and revocable",
    async () => {
      const admin = request.agent(app);
      const credentials = { email: "manager@example.test", password };
      await send(
        "/manage/member",
        {
          ...credentials,
          name: "Manager",
          role: "admin",
          permissions: ["orders"],
        },
        owner,
      ).expect(200);
      await send("/login", credentials, admin).expect(200);
      const profile = (await admin.get(root + "/manage").expect(200)).body;
      assert.equal(profile.user.role, "admin");
      assert.ok(profile.tables.length && profile.items.length);
      assert.equal(profile.categories, undefined);
      assert.ok(profile.orders && profile.reservations);
      for (const field of [
        "agent",
        "members",
        "conversations",
        "handoffs",
        "restaurant",
      ])
        assert.equal(profile[field], undefined);
      for (const task of [
        "member",
        "access",
        "agent",
        "resolve",
        "settings",
        "sharing",
      ])
        await send("/manage/" + task, {}, admin).expect(403);
      await admin.get("/api/other/manage").expect(401);
      await send("/manage/remove-table", { id: table.id }, admin).expect(403);
      await send("/manage/numbered-tables", { count: 15 }, admin).expect(403);
      await send(
        "/manage/item",
        { ...item, description: "New description" },
        admin,
      ).expect(403);
      await send(
        "/manage/item",
        { ...item, description: "New description" },
        owner,
      ).expect(200);
      assert.equal(
        (await guest.get(root + "/menu")).body.items[0].description,
        "New description",
      );
      await send("/manage/category", data.categories[0], admin).expect(403);
      await send(
        "/manage/availability",
        { id: item.id, available: false },
        admin,
      ).expect(200);
      assert.ok(
        !(await guest.get(root + "/availability")).body.includes(item.id),
      );
      await send("/orders", body).expect(409);
      await send(
        "/manage/availability",
        { id: item.id, available: true },
        admin,
      ).expect(200);
      await send("/manage/table", table, admin).expect(200);
      await admin.get(root + "/manage/qr/" + table.id).expect(200);
      await send(
        "/manage/access",
        { id: profile.user.id, active: false },
        owner,
      ).expect(200);
      await admin.get(root + "/manage").expect(401);
    },
  );
  await t.test("table codes stay private and expire on rotation", async () => {
    const publicMenu = (await guest.get(root + "/menu").expect(200)).body;
    assert.deepEqual(Object.keys(publicMenu.tables[0]).sort(), ["id", "label"]);
    const target = data.tables[1];
    const manual = {
      ...body,
      table: undefined,
      tableId: target.id,
      tableCode: target.code,
    };
    await send("/orders", { ...manual, fulfillment: "pickup" }).expect(400);
    await send("/orders", { ...manual, table: table.token }).expect(400);
    await send("/orders", { ...manual, tableCode: undefined }).expect(400);
    await send("/manage/rotate", { id: target.id }, owner).expect(200);
    await send("/orders", manual).expect(403);
    await send("/manage/table", { ...target, active: false }, owner).expect(
      200,
    );
    assert.ok(
      !(await guest.get(root + "/menu")).body.tables.some(
        (x: any) => x.id === target.id,
      ),
    );
    await send("/manage/table", target, owner).expect(200);
  });
  await t.test("isolation and chef permissions", async () => {
    await guest.get(root + "/manage").expect(401);
    await owner.get("/api/other/manage").expect(401);
    await send("/manage/item", item, chef).expect(403);
    await send(
      "/manage/availability",
      { id: item.id, available: false, price: 0 },
      chef,
    ).expect(400);
    await send(
      "/manage/availability",
      { id: randomUUID(), available: false },
      chef,
    ).expect(404);
    await send(
      "/manage/availability",
      { id: item.id, available: false },
      chef,
    ).expect(200);
    assert.equal((await load()).items[0].available, false);
    await send(
      "/manage/availability",
      { id: item.id, available: true },
      chef,
    ).expect(200);
    assert.equal((await load()).items[0].price, item.price);
    await send("/manage/order", body, chef).expect(403);
    assert.equal((await chef.get(root + "/manage")).body.members, undefined);
    await owner
      .get(root + "/manage/qr/" + table.id)
      .expect(200)
      .expect("Content-Type", /png/);
  });
  await t.test("QR, totals, duplicates, history and snapshots", async () => {
    await send("/orders", { ...body, table: randomUUID() }).expect(403);
    await send("/orders", {
      ...body,
      items: [{ ...body.items[0], price: 0 }],
    }).expect(409);
    const { id, total } = (await send("/orders", body).expect(200)).body;
    assert.equal(total, item.price * 2);
    assert.equal((await send("/orders", body)).body.id, id);
    await send("/manage/item", { ...item, available: false }, owner).expect(
      200,
    );
    await send("/orders", { ...body, request_id: randomUUID() }).expect(409);
    await send("/manage/item", { ...item, price: 200 }, owner).expect(200);
    assert.equal(
      (await guest.get(root + "/orders/" + id)).body.items[0].price,
      item.price,
    );
    await send("/manage/status", { id, status: "ready" }, chef).expect(409);
    for (const status of ["accepted", "preparing", "ready"])
      await send("/manage/status", { id, status }, chef).expect(200);
    await send("/manage/status", { id, status: "served" }, chef).expect(409);
    await send("/manage/status", { id, status: "served" }, owner).expect(200);
    assert.equal(
      (await db.query("select * from order_history where order_id=$1", [id]))
        .length,
      5,
    );
    await send("/manage/rotate", { id: table.id }, owner).expect(200);
    await guest.get(root + "/menu?table=" + table.token).expect(404);
    const rotated = (await load()).tables.find((t: any) => t.id === table.id);
    await send("/manage/remove-table", { id: table.id }, chef).expect(403);
    await send("/manage/remove-table", { id: table.id }, owner).expect(200);
    assert.ok(!(await load()).tables.some((t: any) => t.id === table.id));
    await guest.get(root + "/menu?table=" + rotated.token).expect(404);
    await send(
      "/orders",
      { ...body, request_id: randomUUID(), table: rotated.token },
      guest,
    ).expect(403);
    await send("/manage/table", table, owner).expect(404);
    await owner.get(root + "/manage/qr/" + table.id).expect(404);
    await send("/manage/numbered-tables", { count: 1 }, owner).expect(200, {
      created: 1,
    });
    const replacement = (await load()).tables.find(
      (t: any) => t.label === table.label,
    );
    assert.notEqual(replacement.token, rotated.token);
    assert.notEqual(replacement.id, table.id);
    assert.equal(
      (await guest.get(root + "/orders/" + id)).body.table_label,
      table.label,
    );
  });
  await t.test("booking rules and assigned access", async () => {
    const b = {
      slot: "2035-01-01T14:00",
      party: 5,
      guest: "Sample",
      phone: "9999999999",
      request_id: randomUUID(),
    };
    await send(
      "/manage/settings",
      {
        ...data.restaurant,
        opens: "11:00",
        closes: "21:00",
        capacity: 6,
        max_party: 5,
      },
      owner,
    ).expect(200);
    await send("/reservations", { ...b, slot: "2035-01-01T08:00" }).expect(400);
    await send("/reservations", b).expect(200);
    await send("/reservations", b).expect(200);
    await send("/reservations", { ...b, request_id: randomUUID() }).expect(409);
    await send(
      "/manage/member",
      {
        email: "staff@test.dev",
        role: "staff",
        permissions: ["reservations"],
        password,
        name: "Staff",
      },
      owner,
    ).expect(200);
    const staff = request.agent(app);
    await send("/login", { email: "staff@test.dev", password }, staff).expect(
      200,
    );
    const s = (await staff.get(root + "/manage")).body;
    assert.equal(s.orders, undefined);
    await send(
      "/manage/booking",
      { id: s.reservations[0].id, status: "confirmed" },
      staff,
    ).expect(200);
    await send(
      "/manage/access",
      { id: s.user.id, active: false },
      owner,
    ).expect(200);
    await staff.get(root + "/manage").expect(401);
  });
  await t.test(
    "restricted conversations, confirmations and handoff",
    async () => {
      let conversation: string | undefined;
      const say = async (message: string) => {
        const res = await send("/chat", { message, conversation }).expect(200);
        conversation = res.body.conversation;
        return res.body;
      };
      assert.match((await say("tell me the weather")).text, /only help/);
      await say("two butter chicken");
      const chosen = await say("hot");
      assert.equal(chosen.cart[0].qty, 2);
      assert.equal(chosen.cart[0].choice, "Hot");
      await say("confirm");
      assert.equal((await load()).orders.length, 1);
      for (const m of [
        "reserve",
        "2",
        "tomorrow",
        "7 pm",
        "Guest",
        "9999999999",
      ])
        await say(m);
      assert.equal((await load()).reservations.length, 1);
      assert.match((await say("yes")).text, /requested/);
      await say("staff");
      await say("9999999999");
      assert.equal((await load()).handoffs.length, 1);
      assert.equal((await load()).reservations.length, 2);
      await send(
        "/manage/agent",
        {
          ...data.agent,
          opens: "10:00",
          closes: "20:00",
          max_party: 4,
          capacity: 20,
          info: "Courtyard seating",
        },
        owner,
      ).expect(200);
      assert.match((await say("info")).text, /Courtyard seating/);
      assert.match((await say("hours")).text, /10:00/);
    },
  );

  await t.test(
    "voice and text edit a single cart and never bypass checkout",
    async () => {
      let conversation: string | undefined;
      let cart: any[] = [];
      async function say(message: string, voice = true, language = "en-IN") {
        const response = await send("/chat", {
          conversation,
          voice,
          cart,
          language,
          message,
        }).expect(200);
        conversation = response.body.conversation;
        if (response.body.cart) cart = response.body.cart;
        return response.body;
      }
      await request(app).post("/voice").expect(404);
      await say("order two garlic naan", false);
      await say("make that three");
      assert.equal(cart[0].qty, 3);
      await say("add two mild paneer tikka and one mango lassi");
      assert.deepEqual(
        cart.map((l) => l.qty),
        [3, 2, 1],
      );
      assert.equal(cart[1].choice, "Mild");
      await say("remove the mango lassi");
      assert.equal(cart.length, 2);
      assert.equal((await say("done")).review, true);
      assert.equal((await load()).orders.length, 1);
      await send("/orders", {
        items: cart,
        fulfillment: "pickup",
        guest: "Sample",
        phone: "9876543210",
        request_id: randomUUID(),
      }).expect(200);
      assert.equal((await load()).orders.length, 2);
      assert.equal((await load()).orders[0].items.length, 2);
      cart = [];
      for (const message of [
        "reserve",
        "three",
        "tomorrow",
        "at six thirty pm",
        "Test Guest",
        "nine eight seven six five four three two one zero",
      ])
        await say(message);
      assert.match((await say("confirm")).text, /requested/);
      assert.ok(
        (await load()).reservations.some((b: any) => b.source === "voice"),
      );
      const hindi = (message: string) => say(message, true, "hi-IN");
      assert.match(
        (await hindi("कल शाम साढ़े सात बजे चार लोगों के लिए टेबल बुक करो")).text,
        /नाम/,
      );
      await hindi("मेरा नाम विद्या है");
      assert.match((await hindi("9876543210")).text, /कन्फर्म/);
      await hindi("कल शाम छह बजे");
      assert.match((await hindi("हाँ कन्फर्म")).text, /अनुरोध/);
      assert.ok(
        (await load()).reservations.some(
          (b: any) =>
            b.party === 4 &&
            b.slot_text.endsWith("18:00") &&
            b.guest === "विद्या",
        ),
      );
      assert.match(
        (await hindi("दो पनीर टिक्का और एक गार्लिक नान चाहिए")).text,
        /विकल्प/,
      );
      const added = await hindi("मीडियम");
      assert.deepEqual(
        added.cart.map((l: any) => l.qty),
        [2, 1],
      );
      await hindi("रद्द");
      assert.match(
        (await say("kal shaam saat baje do log ke liye table book karo")).text,
        /name/,
      );
      await say("cancel");
      await send(
        "/manage/agent",
        {
          ...data.agent,
          voice: false,
          opens: "10:00",
          closes: "20:00",
          max_party: 4,
          capacity: 20,
        },
        owner,
      ).expect(200);
      await send("/chat", { voice: true, message: "hours" }).expect(403);
      assert.match((await say("hours", false)).text, /10:00/);
    },
  );
});
