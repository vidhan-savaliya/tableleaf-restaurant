import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { connect, migrate, type Database } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";
import express from "express";

test("Concurrent menu reads share one statement per restaurant and never reuse a stale result", async (t) => {
  const db = await connect(undefined, true);
  t.after(() => db.close());
  await migrate(db);
  const password = "local-only-password",
    email = "demo@owner.test";
  await provision(db, "saffron", "Saffron", email, password, password);
  await provision(db, "olive", "Olive", email, password);
  let reads = 0,
    arrived = 0;
  const clients = 32;
  let release!: () => void;
  const allStarted = new Promise<void>((resolve) => {
    release = resolve;
  });
  const counted: Database = {
    ...db,
    query: async (sql, params) => {
      reads++;
      await allStarted;
      return db.query(sql, params);
    },
  };
  const app = express();
  app.use((_req, _res, next) => {
    if (++arrived === clients) release();
    next();
  });
  app.use(api(counted));
  const menus = await Promise.all(
    Array.from({ length: clients }, (_, i) =>
      request(app)
        .get("/api/" + (i % 2 ? "olive" : "saffron") + "/menu")
        .expect(200),
    ),
  );
  assert.equal(reads, 2);
  menus.forEach(({ body }, i) => {
    assert.equal(body.restaurant.slug, i % 2 ? "olive" : "saffron");
    assert.equal(body.items.length, i % 2 ? 0 : 12);
    assert.equal(body.table, undefined);
  });
  await db.query("update menu_items set available=false where id=$1", [
    menus[0].body.items[0].id,
  ]);
  const fresh = await request(app).get("/api/saffron/menu").expect(200);
  assert.equal(fresh.body.items[0].available, false);
  assert.equal(reads, 3);
  await request(app).get("/api/saffron/manage").expect(401);
  assert.equal(reads, 3);
  const owner = request.agent(app);
  await owner
    .post("/api/saffron/login")
    .set("X-Restaurant", "1")
    .send({ email, password })
    .expect(200);
  reads = 0;
  const data = await owner.get("/api/saffron/manage").expect(200);
  assert.equal(reads, 1);
  assert.equal(data.body.members.length, 2);
  const queue = await owner.get("/api/saffron/manage?section=1").expect(200);
  assert.equal(reads, 2);
  assert.equal(queue.body.members, undefined);
  assert.equal(queue.body.conversations, undefined);
  assert.ok(queue.body.orders);
  await owner.get("/api/olive/manage?section=6").expect(401);
});
