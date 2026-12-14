import express from "express";
import { randomBytes } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  digest,
  statements,
  hash,
  verify,
  type Database,
} from "../../packages/database/db.ts";
import { id, phone, title } from "../../packages/shared/model.ts";
import { check, readOrders } from "./service.ts";
import { dashboard } from "./pages.ts";
import type { GuestSharing } from "./sharing.ts";
import { requestReset, resetPassword } from "./recovery.ts";
import type { SendMail } from "./mail.ts";

const email = z.email().max(200).toLowerCase();
const password = z.string().min(12).max(128);
const registration = z
  .object({
    name: title,
    slug: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/,
        "Use 3–50 lowercase letters, digits or hyphens.",
      ),
    address: z.string().trim().min(3).max(300),
    phone,
    owner: title,
    email,
    password,
  })
  .strict();
const gate = (limit: number) =>
  rateLimit({
    windowMs: 60000,
    limit,
    message: { error: "Please try again in a minute." },
  });
const cookie = "platform_session";
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/api/_platform",
  secure: !!process.env.PUBLIC_URL?.startsWith("https:"),
};
export function platformRoutes(
  db: Database,
  sharing: GuestSharing,
  restaurantRouter: express.Router,
  sendMail: SendMail | undefined,
) {
  const router = express.Router();
  const sql = statements(db);
  router.post("/register", gate(6), async (req, res) => {
    const b = registration.parse(req.body);
    const secret = await hash(b.password);
    await db.tx(async (q) => {
      const [r] = await q(
        "insert into restaurants(name,slug,address,phone,active,review_status) values($1,$2,$3,$4,false,'pending') on conflict(slug) do nothing returning id",
        [b.name, b.slug, b.address, b.phone],
      );
      check(r, "That menu address is taken. Choose another.", 409);
      await q(
        "insert into members(restaurant_id,name,email,password_hash,role) values($1,$2,$3,$4,'owner')",
        [r.id, b.owner, b.email, secret],
      );
      await q("insert into agent_configurations(restaurant_id) values($1)", [
        r.id,
      ]);
      await q(
        "insert into platform_activity(restaurant_id,action) values($1,'submitted')",
        [r.id],
      );
    });
    res.status(201).json({ slug: b.slug, status: "pending" });
  });
  router.post("/forgot-password", gate(4), async (req, res) => {
    await requestReset(db, req.body, sendMail);
    res.status(202).json({ ok: true });
  });
  router.post("/reset-password", gate(8), async (req, res) => {
    await resetPassword(db, req.body);
    res.json({ ok: true });
  });
  router.post("/login", gate(8), async (req, res) => {
    const b = z
      .object({ email, password: z.string().max(128) })
      .parse(req.body);
    const [owner] = await sql(
      "select email,password_hash from @.platform_owner where singleton",
    );
    check(
      owner &&
        (await verify(b.password, owner.password_hash)) &&
        owner.email === b.email,
      "Invalid platform owner credentials.",
      401,
    );
    const token = randomBytes(32).toString("hex");
    const [current] = await sql(
      `with expired as (delete from @.platform_sessions where expires<=now())
      insert into @.platform_sessions(digest) select $1 from @.platform_owner where singleton and password_hash=$2 for share returning owner`,
      [digest(token), owner.password_hash],
    );
    check(current, "Sign in again with your current password.", 401);
    res
      .cookie(cookie, token, { ...cookieOptions, maxAge: 8 * 3600000 })
      .json({ ok: true });
  });
  router.use(async (req, res, next) => {
    const token = req.headers.cookie?.match(
      /(?:^|;\s*)platform_session=([0-9a-f]{64})(?:;|$)/,
    )?.[1];
    check(token, "Platform owner sign-in required.", 401);
    res.locals.platformDigest = digest(token);
    next();
  });
  router.get("/restaurants", async (_req, res) => {
    const [directory] = await sql(
      `select p.email,(
      select coalesce(json_agg(entries),'[]'::json) from (
       select r.id,r.slug,r.name,r.address,r.phone,r.review_status,r.review_note,r.reviewed_at,r.created_at,r.opens,r.closes,
       m.name as owner_name,m.email as owner_email,m.active as owner_active,
       (select count(*)::int from @.members where restaurant_id=r.id and active) team,
       totals.orders,totals.open_orders,totals.sales
       from @.restaurants r left join @.members m on m.restaurant_id=r.id and m.role='owner'
       cross join lateral (select count(*)::int as orders,count(*) filter(where status not in ('served','cancelled'))::int as open_orders,
       coalesce(sum(total) filter(where status='served'),0)::text as sales from @.orders where restaurant_id=r.id) totals
       order by (r.review_status='pending') desc,r.created_at desc nulls last,r.name
      ) entries) as restaurants
      from @.platform_sessions s join @.platform_owner p on s.owner=p.singleton where s.digest=$1 and s.expires>now()`,
      [res.locals.platformDigest],
    );
    check(directory, "Sign in again to continue.", 401);
    res.json(directory);
  });
  // The dashboard query checks the platform session in the same statement.
  router.get("/workspace/:slug/manage", dashboard(db, sharing));
  router.use(async (_req, res, next) => {
    const [owner] = await sql(
      "select s.digest,p.email from @.platform_sessions s join @.platform_owner p on s.owner=p.singleton where s.digest=$1 and s.expires>now()",
      [res.locals.platformDigest],
    );
    check(owner, "Sign in again to continue.", 401);
    res.locals.platform = owner;
    next();
  });
  router.post("/logout", async (_req, res) => {
    await sql("delete from @.platform_sessions where digest=$1", [
      res.locals.platform.digest,
    ]);
    res.clearCookie(cookie, cookieOptions).json({ ok: true });
  });
  router.post("/restaurants/:id/review", async (req, res) => {
    const rid = id.parse(req.params.id);
    const input = z
      .object({
        action: z.enum([
          "approve",
          "reject",
          "suspend",
          "restore",
          "reconsider",
        ]),
        note: z.string().trim().max(300).default(""),
      })
      .parse(req.body);
    const transitions = {
      approve: ["pending", "approved"],
      reject: ["pending", "rejected"],
      suspend: ["approved", "suspended"],
      restore: ["suspended", "approved"],
      reconsider: ["rejected", "pending"],
    };
    const [from, to] = transitions[input.action];
    const active = to === "approved";
    if (to === "rejected" || to === "suspended")
      check(input.note, "Give the restaurant owner a reason.");
    await db.tx(async (q) => {
      const [changed] = await q(
        "update restaurants set review_status=$1,active=$2,review_note=$3,reviewed_at=now() where id=$4 and review_status=$5 returning id",
        [to, active, input.note, rid, from],
      );
      check(changed, "This registration changed. Refresh the list.", 409);
      if (!active)
        await q(
          "delete from sessions where member_id in (select id from members where restaurant_id=$1)",
          [rid],
        );
      await q(
        "insert into platform_activity(restaurant_id,action,note) values($1,$2,$3)",
        [rid, to, input.note],
      );
    });
    res.json({ status: to });
  });
  router.get("/restaurants/:id/history", async (req, res) => {
    const rid = id.parse(req.params.id);
    const offset = z.coerce
      .number()
      .int()
      .min(0)
      .max(1000000)
      .parse(req.query.offset ?? 0);
    const [{ orders, events }] = await sql(
      `select
      (select coalesce(json_agg(o),'[]'::json) from (${readOrders} from @.orders o where o.restaurant_id=$1 order by o.number desc limit 21 offset $2) o) orders,
      (select coalesce(json_agg(e),'[]'::json) from (select action,note,created_at from @.platform_activity where restaurant_id=$1 order by id desc limit 15) e) events`,
      [rid, offset],
    );
    res.json({ orders: orders.slice(0, 20), more: orders.length > 20, events });
  });
  // A platform session can enter a specific active restaurant only through this namespace.
  router.use(
    "/workspace/:slug",
    (req, _res, next) => {
      check(
        req.path === "/manage" || req.path.startsWith("/manage/"),
        "Invalid workspace route.",
        404,
      );
      next();
    },
    restaurantRouter,
  );
  router.use((_req, res) =>
    res.status(404).json({ error: "Unknown platform action." }),
  );
  return router;
}
