import test from "node:test";
import assert from "node:assert/strict";
import { connect } from "../packages/database/db.ts";
import { installSample } from "../packages/database/supabase.ts";

test("private dataset is atomic, repeatable and isolated from public tables", async (t) => {
  const db = await connect(process.env.TEST_DATABASE_URL, true, true);
  t.after(() => db.close());
  await db.query("set search_path to saffron_app");
  const [publicBefore] = await db.query(
    "select to_regclass('public.restaurants')::oid as id",
  );
  await assert.rejects(
    installSample(db, async () => {
      throw Error("injected rollback");
    }),
    /injected rollback/,
  );
  const [afterRollback] = await db.query(
    "select to_regnamespace('saffron_app') as schema",
  );
  assert.equal(afterRollback.schema, null);
  const seed = () =>
    installSample(db, async () => ({
      owner: "sample-password-owner",
      chef: "sample-password-chef",
    }));
  assert.deepEqual(await seed(), {
    created: true,
    categories: 6,
    dishes: 12,
    tables: 6,
    members: 2,
    assistants: 1,
  });
  await db.query("update menu_items set price=74100 where name='Garlic Naan'");
  assert.equal((await seed()).created, false);
  const [dish] = await db.query(
    "select price from menu_items where name='Garlic Naan'",
  );
  assert.equal(dish.price, 74100);
  const [publicAfter] = await db.query(
    "select to_regclass('public.restaurants')::oid as id",
  );
  assert.equal(publicBefore.id, publicAfter.id);
});
