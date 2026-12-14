import type { Request, Response } from "express";
import { z } from "zod";
import {
  digest,
  statements,
  type Database,
  type Row,
} from "../../packages/database/db.ts";
import { id } from "../../packages/shared/model.ts";
import { check, readOrders, tableCode } from "./service.ts";
import { isManager, type GuestSharing } from "./sharing.ts";

// Only simultaneous public reads are shared. Nothing is retained after completion.
function concurrentReads() {
  const pending = new Map<string, Promise<Row[]>>();
  return (key: string, load: () => Promise<Row[]>) => {
    const promise = pending.get(key);
    if (promise) return promise;
    const next = load().finally(() => pending.delete(key));
    pending.set(key, next);
    return next;
  };
}

const items =
  "select * from @.menu_items where restaurant_id=r.id order by position,name";
const categories =
  "select * from @.categories where restaurant_id=r.id order by position,name";
const agent = "select * from @.agent_configurations where restaurant_id=r.id";
const today = "to_char(now() at time zone r.timezone,'YYYY-MM-DD')";
const list = (sql: string) =>
  "(select coalesce(json_agg(entries),'[]'::json) from (" + sql + ") entries)";
const entry = (sql: string) =>
  "(select row_to_json(entry) from (" + sql + ") entry)";
const menuSql = `select r.name,r.slug,r.address,r.phone,r.opens,r.closes,r.timezone,r.max_party,${today} today,
 ${list(items)} items,${list(categories)} categories,
 ${entry("select chat,voice,greeting,topics from @.agent_configurations where restaurant_id=r.id")} agent,
 ${list("select id,label from @.dining_tables where restaurant_id=r.id and active order by label")} tables,
 ${entry("select id,label,token from @.dining_tables where restaurant_id=r.id and active and (token=$2::uuid or $3::boolean) order by (label='Table 4') desc,label limit 1")} as selected
 from @.restaurants r where slug=$1 and active`;

export function guestPages(db: Database, demo: boolean) {
  const sql = statements(db),
    shared = concurrentReads();
  return {
    async menu(req: Request, res: Response) {
      const slug = String(req.params.slug);
      const input = id.optional().parse(req.query.table);
      const guestOnly = !!res.locals.guestOnly;
      const sample = !!(
        !input &&
        !guestOnly &&
        demo &&
        slug === "saffron" &&
        req.query.demo === "1"
      );
      const load = () => sql(menuSql, [slug, input ?? null, sample]);
      const [row] = await (input || sample
        ? load()
        : shared("menu:" + slug, load));
      check(row, "Restaurant unavailable.", 404);
      const { items, categories, agent, tables, selected, ...restaurant } = row;
      if (input)
        check(
          selected,
          "This table QR code has expired. Ask staff for a new one.",
          404,
        );
      const table = selected
        ? { ...selected, token: input ?? selected.token }
        : undefined;
      res.json({
        restaurant,
        items,
        categories,
        agent: {
          ...agent,
          chat: agent.chat && !guestOnly,
          voice: agent.voice && !guestOnly,
        },
        tables: [...tables].sort((a, b) =>
          a.label.localeCompare(b.label, "en", { numeric: true }),
        ),
        table,
        guestOnly,
      });
    },
    async availability(req: Request, res: Response) {
      const slug = String(req.params.slug);
      const [row] = await shared("availability:" + slug, () =>
        sql(
          "select array(select id from @.menu_items where restaurant_id=r.id and available) ids from @.restaurants r where r.slug=$1 and r.active",
          [slug],
        ),
      );
      check(row, "Restaurant unavailable.", 404);
      res.json(row.ids);
    },
    async orders(req: Request, res: Response) {
      const single = req.params.id !== undefined;
      const ids = single
        ? [id.parse(req.params.id)]
        : z
            .array(id)
            .min(1)
            .max(10)
            .parse(z.string().max(370).parse(req.query.ids).split(","));
      const rows = await sql(
        readOrders +
          " from @.orders o join @.restaurants r on r.id=o.restaurant_id where r.slug=$1 and r.active and o.id=any($2::uuid[]) order by array_position($2::uuid[],o.id)",
        [req.params.slug, ids],
      );
      if (single) check(rows[0], "Order not found.", 404);
      res.json(single ? rows[0] : rows);
    },
  };
}

const orders =
  "u.role in ('owner','admin','chef') or 'orders'=any(u.permissions)";
const bookings =
  "u.role in ('owner','admin') or 'reservations'=any(u.permissions)";
const owner = "u.role='owner'";
const manager = "u.role in ('owner','admin')";
const start = "date_trunc('day',now() at time zone r.timezone)";
const stats = `select count(*)::text orders,coalesce(sum(total) filter(where status='served'),0)::text revenue,
  (select count(*)::text from @.conversations where restaurant_id=r.id and updated_at>=${start} at time zone r.timezone and updated_at<(${start}+interval '1 day') at time zone r.timezone) chats
  from @.orders where restaurant_id=r.id and created_at>=${start} at time zone r.timezone and created_at<(${start}+interval '1 day') at time zone r.timezone`;

// A single authenticated statement loads the permitted sections. Background
// refreshes include the order queue and just the currently visible section.
function dashboardSql(platform: boolean, tab: number) {
  const fields = [
    "r.id",
    "r.name",
    "r.notifications",
    "row_to_json(u) as account",
  ];
  const field = (name: string, rule: string, expr: string, tabs: number[]) => {
    if (tab === -1 || tabs.includes(tab))
      fields.push("case when (" + rule + ") then " + expr + " end as " + name);
  };
  const queue =
    readOrders +
    ",case when u.role<>'chef' then o.guest end as guest,case when u.role<>'chef' then o.phone end as phone from @.orders o where o.restaurant_id=r.id and (o.status not in ('served','cancelled') or o.created_at>now()-interval '24 hours') order by o.created_at desc";
  fields.push(
    "case when (" + orders + ") then " + list(queue) + " end as orders",
  );
  field(
    "reservations",
    bookings,
    list(
      "select *,to_char(slot,'YYYY-MM-DD HH24:MI') slot_text from @.reservations where restaurant_id=r.id order by slot desc",
    ),
    [0, 4],
  );
  field(
    "restaurant",
    owner,
    entry("select r.*, " + today + " as today"),
    [0, 5, 6],
  );
  field("stats", owner, entry(stats), [0]);
  field(
    "members",
    owner,
    list(
      "select id,name,email,role,active,permissions from @.members where restaurant_id=r.id order by name",
    ),
    [6],
  );
  field(
    "conversations",
    owner,
    list(
      "select id,channel,summary,updated_at from @.conversations where restaurant_id=r.id order by updated_at desc limit 50",
    ),
    [5],
  );
  field(
    "handoffs",
    owner,
    list(
      "select * from @.handoffs where restaurant_id=r.id order by resolved,created_at desc limit 100",
    ),
    [0, 5],
  );
  field("categories", owner, list(categories), [2]);
  field("agent", owner, entry(agent), [5]);
  field("items", "(" + orders + ") and u.role<>'chef'", list(items), [1, 2]);
  field(
    "availability",
    "u.role='chef'",
    list(
      "select id,name,photo,available from @.menu_items where restaurant_id=r.id order by position,name",
    ),
    [1, 2],
  );
  field(
    "tables",
    manager + " or (u.role='staff' and 'orders'=any(u.permissions))",
    list(
      "select * from @.dining_tables where restaurant_id=r.id and removed_at is null order by label",
    ),
    [1, 3],
  );
  const identity = platform
    ? "select null::uuid id,'Platform owner'::text name,'owner'::text role,'{}'::text[] permissions,true platform from @.platform_sessions where digest=$2 and expires>now()"
    : "select m.id,m.name,m.role,m.permissions from @.sessions s join @.members m on s.member_id=m.id where s.digest=$2 and s.expires>now() and m.active and m.restaurant_id=r.id";
  return (
    "select " +
    fields.join(",") +
    " from @.restaurants r cross join lateral (" +
    identity +
    ") u where r.slug=$1 and r.active"
  );
}

export function dashboard(db: Database, sharing: GuestSharing) {
  const sql = statements(db);
  return async (req: Request, res: Response) => {
    const platform = !!res.locals.platformDigest;
    const token = req.headers.cookie?.match(
      /(?:^|; *)restaurant_session=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    check(platform || token, "Please sign in.", 401);
    const tab =
      req.query.section === undefined
        ? -1
        : z.coerce.number().int().min(0).max(6).parse(req.query.section);
    const params = [
      req.params.slug,
      platform ? res.locals.platformDigest : digest(token!),
    ];
    const [row] = await sql(dashboardSql(platform, tab), params);
    if (!row && platform) {
      const [session] = await sql(
        "select 1 from @.platform_sessions where digest=$1 and expires>now()",
        [res.locals.platformDigest],
      );
      check(session, "Sign in again to continue.", 401);
    }
    check(
      row,
      platform ? "Restaurant unavailable." : "Please sign in.",
      platform ? 404 : 401,
    );
    const { id: rid, account: user, ...data } = row;
    for (const name in data) if (data[name] === null) delete data[name];
    if (user.role === "chef")
      for (const ticket of data.orders) {
        delete ticket.guest;
        delete ticket.phone;
      }
    data.tables?.sort((a: Row, b: Row) =>
      a.label.localeCompare(b.label, "en", { numeric: true }),
    );
    if (data.tables && isManager(user)) {
      const slug = String(req.params.slug);
      data.menuUrl = sharing.menuUrl(slug);
      data.qrMode = sharing.mode;
      data.tables = data.tables.map((t: Row) => ({
        ...t,
        code: tableCode(t.token),
        qrUrl: t.active ? sharing.tableUrl(slug, t.token) : undefined,
      }));
    }
    res.json({ user, ...data });
  };
}
