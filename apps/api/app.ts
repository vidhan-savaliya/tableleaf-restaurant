import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomBytes, randomUUID } from "node:crypto";
import { encodePhoto, savePhoto } from "./photos.ts";
import QRCode from "qrcode";
import { z } from "zod";
import {
  hash,
  verify,
  digest,
  type Database,
  type Row,
  type Query,
} from "../../packages/database/db.ts";
import {
  id,
  maxNumberedTables,
  title,
  agent,
  settings,
  category,
  item,
  line,
  stages,
} from "../../packages/shared/model.ts";
import { check, Problem, restaurant, createOrder, reserve } from "./service.ts";
import { exchange } from "./assistant.ts";
import { transcribe } from "./transcribe.ts";
import { dashboard, guestPages } from "./pages.ts";
import { configuredUrl, statements } from "../../packages/database/db.ts";
import { GuestSharing, isManager, adapters } from "./sharing.ts";
import { platformRoutes } from "./platform.ts";
import { requestReset, resetPassword } from "./recovery.ts";
import { setupMail } from "./mail.ts";

const member = z.object({
  email: z.email().max(200).toLowerCase(),
  password: z.string().min(12).max(128),
  name: title,
  role: z.enum(["admin", "chef", "staff"]),
  permissions: z.array(z.enum(["orders", "reservations"])),
});
const table = z.object({ label: title, active: z.boolean() });
const limit = (max: number) =>
  rateLimit({
    windowMs: 60000,
    limit: max,
    message: { error: "Please slow down and try again in a minute." },
  });
export function api(
  db: Database,
  dev = false,
  networks = adapters,
  sendMail = setupMail()?.send,
) {
  const app = express();
  // Only enable this behind a known number of trusted ingress proxies.
  if (process.env.TRUST_PROXY_HOPS) {
    const hops = z.coerce
      .number()
      .int()
      .min(0)
      .max(5)
      .parse(process.env.TRUST_PROXY_HOPS);
    app.set("trust proxy", hops);
  }
  const sql = statements(db);
  const sharing = new GuestSharing(app, networks);
  app.locals.sharing = sharing;
  app.use(
    helmet({
      contentSecurityPolicy: dev
        ? false
        : process.env.PUBLIC_URL
          ? undefined
          : {
              directives: { "upgrade-insecure-requests": null },
            },
      strictTransportSecurity: process.env.PUBLIC_URL?.startsWith("https:")
        ? undefined
        : false,
    }),
  );
  app.get("/health", async (_req, res) => {
    await sql("select 1 from @.restaurants limit 1");
    res.json({ ok: true });
  });
  const json = express.json({ limit: "32kb" });
  app.use(
    "/api",
    (req, res, next) => {
      // Only parse larger dish payloads after verifying the owner's session.
      if (req.method === "POST" && /^\/[^/]+\/manage\/item\/?$/i.test(req.path))
        return next();
      json(req, res, next);
    },
    limit(300),
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (req.method !== "GET")
        check(
          (req.is("application/json") ||
            (req.path.endsWith("/transcribe") &&
              req.is("application/octet-stream"))) &&
            req.get("X-Restaurant") === "1",
          "Invalid request.",
          403,
        );
      next();
    },
  );
  const router = express.Router({ mergeParams: true });
  app.use("/api/_platform", platformRoutes(db, sharing, router, sendMail));
  app.use("/api/:slug", router);
  const guest = guestPages(db, !configuredUrl());
  router.get("/menu", guest.menu);
  router.get("/photos/:version", async (req, res) => {
    const [photo] = await sql(
      `select p.image from @.dish_photos p
       join @.menu_items i on i.id=p.item_id and i.photo=p.version::text
       join @.restaurants r on r.id=i.restaurant_id
       where p.version=$1 and r.slug=$2 and r.active`,
      [id.parse(req.params.version), String((req.params as Row).slug)],
    );
    check(photo, "Photo unavailable.", 404);
    res
      .set("Cache-Control", "private, max-age=86400, immutable")
      .type("image/webp")
      .send(Buffer.from(photo.image));
  });
  router.get("/availability", guest.availability);
  router.get(["/orders", "/orders/:id"], guest.orders);
  router.get("/manage", dashboard(db, sharing));
  router.post("/login", limit(10), async (req, res) => {
    const { email, password } = z
      .object({ email: z.email().toLowerCase(), password: z.string().max(128) })
      .parse(req.body);
    const [u] = await sql(
      "select m.id,m.restaurant_id,m.password_hash from @.members m join @.restaurants r on r.id=m.restaurant_id where r.slug=$1 and m.email=$2 and m.active",
      [String((req.params as Row).slug), email],
    );
    check(
      (await verify(
        password,
        u?.password_hash ?? "0".repeat(32) + ":" + "0".repeat(128),
      )) && u,
      "Invalid email or password.",
      401,
    );
    const token = randomBytes(32).toString("hex");
    const [r] = await sql(
      `with current_account as (
       select m.id,r.active,r.review_status,r.review_note from @.restaurants r join @.members m on m.restaurant_id=r.id
       where r.id=$1 and m.id=$2 and m.password_hash=$3 and m.active for share of r,m
     ), expired as (delete from @.sessions where expires<now()),
     saved as (insert into @.sessions(digest,member_id) select $4,id from current_account where active)
     select active,review_status,review_note from current_account`,
      [u.restaurant_id, u.id, u.password_hash, digest(token)],
    );
    check(r, "Sign in again with your current password.", 401);
    check(
      r.active,
      r.review_status === "pending"
        ? "Your registration is pending platform owner approval."
        : "Restaurant " + r.review_status + ". " + r.review_note,
      403,
    );
    res
      .cookie(cookie, token, {
        httpOnly: true,
        sameSite: "strict",
        secure: !!process.env.PUBLIC_URL?.startsWith("https:"),
        maxAge: 43200000,
      })
      .json({ ok: true });
  });

  router.use(async (req, res, next) => {
    res.locals.r = await restaurant(
      sql,
      String((req.params as Row).slug),
      req.method === "POST" &&
        ["/forgot-password", "/reset-password"].includes(req.path),
    );
    next();
  });
  router.post("/orders", limit(20), async (req, res) => {
    if (res.locals.guestOnly) {
      check(
        req.body?.fulfillment !== "pickup" &&
          !req.body?.phone &&
          !req.body?.guest,
        "This link is for dine-in only.",
        403,
      );
    }
    res.json(
      await db.tx((q) =>
        createOrder(
          q,
          res.locals.r,
          req.body,
          "qr",
          req.body?.fulfillment === "pickup",
        ),
      ),
    );
  });
  router.post("/reservations", limit(12), async (req, res) =>
    res.json(await db.tx((q) => reserve(q, res.locals.r, req.body, "web"))),
  );
  router.post(
    "/transcribe",
    limit(20),
    express.raw({ limit: 512000 }),
    async (req, res) => {
      check(
        req.socket.remoteAddress === "127.0.0.1" &&
          !req.headers["x-forwarded-for"] &&
          (process.env.HOST || "127.0.0.1") === "127.0.0.1",
        "Local speech is only available on this computer.",
        403,
      );
      check(Buffer.isBuffer(req.body), "Expected microphone audio.");
      const [config] = await db.query(
        "select chat,voice,(select string_agg(name, ', ') from menu_items where restaurant_id=$1 and available) dishes from agent_configurations where restaurant_id=$1",
        [res.locals.r.id],
      );
      check(config?.voice && config.chat, "Voice disabled.", 403);
      res.json({
        text: await transcribe(
          req.body,
          req.query.lang === "hi-IN" ? "hi" : "en",
          (config.dishes || "").slice(0, 400),
        ),
      });
    },
  );
  router.post("/chat", limit(45), async (req, res) => {
    const b = z
      .object({
        message: z.string().trim().min(1).max(250),
        conversation: id.optional(),
        voice: z.boolean().optional(),
        language: z.enum(["en-IN", "hi-IN"]).optional(),
        cart: z.array(line).max(40).default([]),
      })
      .parse(req.body);
    res.json(
      await db.tx((q) =>
        exchange(
          q,
          res.locals.r,
          b.message,
          b.voice ? "voice" : "chat",
          b.conversation,
          b.language,
          b.cart,
        ),
      ),
    );
  });
  const cookie = "restaurant_session";
  router.post("/forgot-password", limit(6), async (req, res) => {
    await requestReset(db, req.body, sendMail, res.locals.r);
    res.status(202).json({ ok: true });
  });
  router.post("/reset-password", limit(8), async (req, res) => {
    await resetPassword(db, req.body, res.locals.r.id);
    res.json({ ok: true });
  });
  router.use("/manage", async (req, res, next) => {
    if (res.locals.platform) {
      res.locals.user = {
        id: null,
        role: "owner",
        name: "Platform owner",
        permissions: [],
        platform: true,
      };
      return next();
    }
    const key = digest(
      req.headers.cookie?.match(
        /(?:^|; *)restaurant_session=([a-f0-9]{64})/,
      )?.[1] ?? "",
    );
    const [u] = await sql(
      "select m.id,m.name,m.role,m.permissions from @.members m join @.sessions s on m.id=s.member_id where s.digest=$1 and m.restaurant_id=$2 and s.expires>now() and m.active",
      [key, res.locals.r.id],
    );
    check(u, "Please sign in.", 401);
    res.locals.user = u;
    res.locals.key = key;
    next();
  });
  router.post("/manage/logout", async (req, res) => {
    check(!res.locals.platform, "Use platform sign out.", 403);
    await sql("delete from @.sessions where digest=$1", [res.locals.key]);
    res.clearCookie(cookie).json({ ok: true });
  });
  router.post("/manage/numbered-tables", async (req, res) => {
    const { user, r } = res.locals;
    check(
      user.role === "owner" && !user.platform,
      "Restaurant owner only.",
      403,
    );
    const { count } = z
      .object({ count: z.int().min(1).max(maxNumberedTables) })
      .strict()
      .parse(req.body);
    // One atomic insert. Existing credentials and inactive tables are preserved
    // even if two devices submit the same range at once.
    const created = await sql(
      `insert into @.dining_tables (restaurant_id, label)
       select $1, 'Table ' || n from generate_series(1, $2::int) as n
       on conflict (restaurant_id, label) where removed_at is null do nothing returning id`,
      [r.id, count],
    );
    res.json({ created: created.length });
  });
  router.post("/manage/remove-table", async (req, res) => {
    const { user, r } = res.locals;
    check(
      user.role === "owner" && !user.platform,
      "Restaurant owner only.",
      403,
    );
    const input = z.object({ id }).strict().parse(req.body);
    const [removed] = await sql(
      `update @.dining_tables set active=false, removed_at=now(), token=gen_random_uuid()
       where restaurant_id=$1 and id=$2 and removed_at is null returning id`,
      [r.id, input.id],
    );
    check(removed, "Table unavailable.", 404);
    res.json({ ok: true });
  });
  function can(u: Row, section: string) {
    return (
      u.role === "owner" ||
      (u.role === "admin" &&
        ["orders", "reservations", "tables"].includes(section)) ||
      (u.role === "chef"
        ? section === "orders"
        : u.permissions.includes(section))
    );
  }
  router.get("/manage/qr/:id", async (req, res) => {
    const { r, user } = res.locals;
    check(isManager(user), "Managers only.", 403);
    const [t] = await sql(
      "select token from @.dining_tables where id=$1 and restaurant_id=$2 and active",
      [id.parse(req.params.id), r.id],
    );
    check(t, "Table unavailable.", 404);
    res.type("png").send(
      await QRCode.toBuffer(sharing.tableUrl(r.slug, t.token), {
        width: 512,
      }),
    );
  });
  router.post("/manage/availability", async (req, res) => {
    const { user, r } = res.locals;
    check(
      ["chef", "admin", "owner"].includes(user.role) && !user.platform,
      "Access denied.",
      403,
    );
    const input = z
      .object({ id, available: z.boolean() })
      .strict()
      .parse(req.body);
    const [item] = await sql(
      "update @.menu_items set available=$1 where id=$2 and restaurant_id=$3 returning id,available",
      [input.available, input.id, r.id],
    );
    check(item, "Dish unavailable.", 404);
    res.json(item);
  });
  router.post(
    "/manage/item",
    (req, res, next) => {
      const { user } = res.locals;
      check(user.role === "owner" && !user.platform, "Access denied.", 403);
      next();
    },
    express.json({ limit: "2mb" }),
  );
  router.post("/manage/:task", async (req, res) => {
    const { user, r } = res.locals,
      task = req.params.task,
      b = req.body;
    const scope =
      task === "status" || task === "order"
        ? "orders"
        : task === "booking"
          ? "reservations"
          : ["item", "category"].includes(task)
            ? "menu"
            : ["table", "rotate"].includes(task)
              ? "tables"
              : "owner";
    check(
      can(user, scope) &&
        !(scope === "menu" && user.platform) &&
        !(task === "order" && user.role === "chef"),
      "Access denied.",
      403,
    );
    const image =
      task === "item" && b?.photoUpload !== undefined
        ? await encodePhoto(b.photoUpload)
        : undefined;
    const result = await db.tx(async (q) => {
      if (user.platform)
        await q(
          "insert into platform_activity(restaurant_id,action) values($1,$2)",
          [r.id, "manage." + task],
        );
      if (task === "order") return createOrder(q, r, b, "staff");
      if (task === "status") {
        const [o] = await q(
          "select status from orders where restaurant_id=$1 and id=$2 for update",
          [r.id, id.parse(b.id)],
        );
        check(o, "Order unavailable.", 404);
        const next = stages[stages.indexOf(o.status) + 1];
        check(
          !["served", "cancelled"].includes(o.status) &&
            typeof b.status === "string" &&
            ((b.status === next &&
              (next !== "served" || user.role !== "chef")) ||
              (b.status === "cancelled" && user.role !== "chef")),
          "Invalid order transition.",
          409,
        );
        await q(
          "update orders set status=$1 where restaurant_id=$2 and id=$3",
          [b.status, r.id, b.id],
        );
        await q(
          "insert into order_history(restaurant_id,order_id,changed_by,previous,status,platform_change) values($1,$2,$3,$4,$5,$6)",
          [r.id, b.id, user.id, o.status, b.status, !!user.platform],
        );
        return;
      }
      if (task === "booking") {
        const status = z
          .enum(["confirmed", "cancelled", "seated", "no_show"])
          .parse(b.status);
        const [updated] = await q(
          `update reservations set status=$1 where id=$2 and restaurant_id=$3 and ((status='requested' and $1 in ('confirmed','cancelled')) or (status='confirmed' and $1 in ('seated','cancelled','no_show'))) returning id`,
          [status, id.parse(b.id), r.id],
        );
        check(updated, "Reservation already changed.", 409);
        return;
      }
      if (task === "member") {
        const m = member.parse(b);
        check(
          m.role !== "staff" || m.permissions.length,
          "Select a staff task.",
        );
        await q(
          "insert into members(restaurant_id,name,email,password_hash,role,permissions) values($1,$2,$3,$4,$5,$6)",
          [
            r.id,
            m.name,
            m.email,
            await hash(m.password),
            m.role,
            m.role === "staff" ? m.permissions : [],
          ],
        );
        return;
      }
      if (task === "permissions") {
        const input = member
          .pick({ role: true, permissions: true })
          .extend({ id })
          .parse(b);
        check(
          input.role !== "staff" || input.permissions.length,
          "Select a staff task.",
        );
        const [m] = await q(
          "update members set role=$1,permissions=$2,reset_digest=null,reset_expires=null where id=$3 and restaurant_id=$4 and role<>'owner' returning id",
          [
            input.role,
            input.role === "staff" ? input.permissions : [],
            input.id,
            r.id,
          ],
        );
        check(m, "Staff member unavailable.", 404);
        await q("delete from sessions where member_id=$1", [m.id]);
        return;
      }
      if (task === "access") {
        const [m] = await q(
          "update members set active=$1,reset_digest=null,reset_expires=null where id=$2 and restaurant_id=$3 and (role<>'owner' or $4::boolean) returning id",
          [z.boolean().parse(b.active), id.parse(b.id), r.id, !!user.platform],
        );
        check(m, "Staff member unavailable.", 404);
        await q("delete from sessions where member_id=$1", [m.id]);
        return;
      }
      if (task === "resolve" || task === "rotate") {
        const sql =
          task === "resolve"
            ? "update handoffs set resolved=true"
            : "update dining_tables set token=gen_random_uuid()";
        const [row] = await q(
          sql +
            " where restaurant_id=$1 and id=$2" +
            (task === "rotate" ? " and removed_at is null" : "") +
            " returning id",
          [r.id, id.parse(b.id)],
        );
        check(row, "Record unavailable.", 404);
        return;
      }
      // Only validated schema fields and fixed table names enter SQL identifiers.
      if (task === "settings") {
        const s = settings.parse(b);
        check(
          s.opens < s.closes && s.capacity >= s.max_party,
          "Check opening hours and capacity.",
        );
        return save(q, "restaurants", s, r.id, r.id);
      }
      if (task === "agent") {
        const s = settings
          .pick({ opens: true, closes: true, capacity: true, max_party: true })
          .parse(b);
        check(
          s.opens < s.closes && s.capacity >= s.max_party,
          "Check opening hours and capacity.",
        );
        await save(q, "restaurants", s, r.id, r.id);
        return save(q, "agent_configurations", agent.parse(b), r.id, r.id);
      }
      if (task === "item") {
        const dish = item.parse(b);
        const key = id.optional().parse(b.id);
        if (image) dish.photo = randomUUID();
        const itemId = await save(q, "menu_items", dish, r.id, key);
        if (key || image || dish.photo.length === 36)
          await savePhoto(q, itemId, dish.photo, image);
        return;
      }
      const schema =
        task === "category" ? category : task === "table" ? table : null;
      check(schema, "Unknown action.", 404);
      return save(
        q,
        task === "category" ? "categories" : "dining_tables",
        schema.parse(b),
        r.id,
        id.optional().parse(b.id),
      );
    });
    res.json(result ?? { ok: true });
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "API route not found." }),
  );
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const invalid = err instanceof z.ZodError;
    const status = invalid
      ? 400
      : err instanceof Problem
        ? err.status
        : err.code === "23505"
          ? 409
          : ["23503", "22007", "22008", "23514"].includes(err.code) ||
              [400, 413].includes(err.status)
            ? 400
            : 500;
    if (status === 500)
      console.error({
        event: "server_error",
        code: err.code,
        message: err.message,
      });
    res.status(status).json({
      error: invalid
        ? err.issues[0].path.join(".") + " " + err.issues[0].message
        : err instanceof Problem
          ? err.message
          : status === 409
            ? "Already in use."
            : status === 400
              ? "Check the details and try again."
              : "Unable to complete this request.",
    });
  });
  return app;
}
async function save(
  q: Query,
  table: string,
  data: Row,
  rid: string,
  key?: string,
) {
  const fields = Object.keys(data),
    params = Object.values(data);
  const tokens = fields.map((_, i) => "$" + (i + 1));
  const scope = table === "restaurants" ? "id" : "restaurant_id";
  const sql = key
    ? "update " +
      table +
      " set " +
      fields.map((f, i) => f + "=" + tokens[i]).join(",") +
      " where " +
      scope +
      "=$" +
      (params.length + 1) +
      " and " +
      (table === "agent_configurations" ? "restaurant_id" : "id") +
      "=$" +
      (params.length + 2) +
      (table === "dining_tables" ? " and removed_at is null" : "")
    : "insert into " +
      table +
      " (" +
      fields.join(",") +
      ",restaurant_id) values (" +
      tokens.join(",") +
      ",$" +
      (params.length + 1) +
      ")";
  const [row] = await q(
    sql + (table === "menu_items" ? " returning id" : " returning 1"),
    [...params, rid, ...(key ? [key] : [])],
  );
  check(row, "Record unavailable.", 404);
  return row.id;
}
