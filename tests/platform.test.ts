import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { connect, migrate, hash } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";

test("platform review, workspace isolation, staff access and suspension", async (t) => {
  const db = await connect(undefined, true);
  t.after(() => db.close());
  await migrate(db);
  const email = "owner@demo.test",
    password = "test-secret-only",
    platformEmail = "platform@demo.test";
  const original = await provision(
    db,
    "saffron",
    "Saffron",
    email,
    password,
    password,
  );
  await db.query(
    "insert into platform_owner(email,password_hash) values($1,$2)",
    [platformEmail, await hash(password)],
  );
  const app = api(db),
    platform = request.agent(app),
    owner = request.agent(app),
    chef = request.agent(app);
  const base = "/api/_platform",
    list = base + "/restaurants",
    workspace = base + "/workspace",
    manage = workspace + "/olive/manage";
  const post = (path: string, data: object, client = platform) =>
    client.post(path).set("X-Restaurant", "1").send(data);
  const details = {
    name: "Olive",
    owner: "Test",
    address: "Pune",
    phone: "9876543210",
    slug: "olive",
    email,
    password,
  };
  await post(base + "/register", { ...details, active: true }, owner).expect(
    400,
  );
  await post(base + "/register", details, owner).expect(201);
  await post(base + "/register", details, owner).expect(409);
  await owner.get("/api/olive/menu").expect(404);
  await owner.get(list).expect(401);
  await owner.get(manage).expect(401);
  await post("/api/olive/login", { email, password }, owner).expect(
    403,
    /pending/,
  );
  await post(base + "/login", { email, password }, owner).expect(401);
  await post(base + "/login", { email: platformEmail, password }).expect(200);
  const rows = (await platform.get(list).expect(200)).body.restaurants;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].review_status, "pending");
  assert.equal(rows[1].review_status, "approved");
  assert.equal(rows[0].password_hash, undefined);
  const url = list + "/" + rows[0].id;
  const review = (action: string, note = "") =>
    post(url + "/review", { action, note });
  await platform.get(manage).expect(404);
  await review("reject").expect(400);
  await review("reject", "Address unclear").expect(200);
  await post("/api/olive/login", { email, password: "other" }, owner).expect(
    401,
    /Invalid email/,
  );
  await post("/api/olive/login", { email, password }, owner).expect(
    403,
    /Address unclear/,
  );
  await review("approve").expect(409);
  await review("reconsider").expect(200);
  await review("approve").expect(200);
  await review("approve").expect(409);
  await owner.get("/api/olive/menu").expect(200);
  await post("/api/olive/login", { email, password }, owner).expect(200);
  await owner.get(list).expect(401);
  await owner.get(manage).expect(401);
  await owner.get("/api/saffron/manage").expect(401);
  await platform.get("/api/olive/manage").expect(401);
  await platform.get(workspace + "/olive/menu").expect(404);
  const profile = (await platform.get(manage).expect(200)).body;
  assert.equal(profile.user.platform, true);
  assert.equal(profile.items.length, 0);
  const access = { id: profile.members[0].id, active: false };
  await post("/api/olive/manage/access", access, owner).expect(404);
  await post(manage + "/access", access).expect(200);
  await owner.get("/api/olive/manage").expect(401);
  await post(manage + "/access", { ...access, active: true }).expect(200);
  await post("/api/olive/login", { email, password }, owner).expect(200);
  const saffron = workspace + "/saffron/manage";
  const data = (await platform.get(saffron).expect(200)).body;
  const staff = data.members.find((m: any) => m.role === "chef");
  await post(
    "/api/saffron/login",
    { email: staff.email, password },
    chef,
  ).expect(200);
  const update = { id: staff.id, role: "staff", permissions: ["reservations"] };
  await post(manage + "/permissions", update).expect(404);
  await post(saffron + "/permissions", update).expect(200);
  await chef.get("/api/saffron/manage").expect(401);
  await post(
    "/api/saffron/login",
    { email: staff.email, password },
    chef,
  ).expect(200);
  assert.equal((await chef.get("/api/saffron/manage")).body.orders, undefined);
  const item = data.items[0];
  await post(saffron + "/item", item).expect(403);
  await post(saffron + "/category", data.categories[0]).expect(403);
  await post(saffron + "/availability", {
    id: item.id,
    available: false,
  }).expect(403);
  await post(
    "/api/saffron/manage/availability",
    { id: item.id, available: false },
    chef,
  ).expect(403);
  const { body: order } = await post(saffron + "/order", {
    request_id: randomUUID(),
    table: data.tables[0].token,
    items: [{ id: item.id, qty: 1, choice: "Hot", price: item.price }],
  }).expect(200);
  await post(manage + "/status", { id: order.id, status: "accepted" }).expect(
    404,
  );
  await post(saffron + "/status", { id: order.id, status: "accepted" }).expect(
    200,
  );
  assert.equal(
    (await platform.get(list + "/" + original + "/history").expect(200)).body
      .orders[0].status,
    "accepted",
  );
  assert.equal(
    (await platform.get(url + "/history").expect(200)).body.orders.length,
    0,
  );
  await review("suspend", "Closed").expect(200);
  await owner.get("/api/olive/menu").expect(404);
  await platform.get(manage).expect(404);
  await review("restore").expect(200);
  await owner.get("/api/olive/manage").expect(401);
  await post(base + "/logout", {}).expect(200);
  await platform.get(list).expect(401);
  await platform
    .get(saffron)
    .set("Cookie", "platform_session=" + "f".repeat(64))
    .expect(401);
});
