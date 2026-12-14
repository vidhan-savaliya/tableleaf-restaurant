import type { Query, Row } from "../../packages/database/db.ts";
import { orderInput, booking } from "../../packages/shared/model.ts";
import { createHash, timingSafeEqual } from "node:crypto";

export function tableCode(token: string) {
  const bytes = createHash("sha256")
    .update("table-code-v1:" + token)
    .digest();
  return String(bytes.readUInt32BE(0) % 1000000).padStart(6, "0");
}
export class Problem extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(
  condition: unknown,
  message: string,
  status = 400,
): asserts condition {
  if (!condition) throw new Problem(message, status);
}
export async function restaurant(
  q: Query,
  slug: string,
  includeInactive = false,
) {
  const [r] = await q(
    "select *,to_char(now() at time zone timezone,'YYYY-MM-DD') today from @.restaurants where slug=$1 and (active or $2::boolean)",
    [slug, includeInactive],
  );
  check(r, "Restaurant unavailable.", 404);
  return r;
}
export async function menu(q: Query, r: Row) {
  const items = await q(
    "select * from menu_items where restaurant_id=$1 order by position,name",
    [r.id],
  );
  const categories = await q(
    "select * from categories where restaurant_id=$1 order by position,name",
    [r.id],
  );
  const [agent] = await q(
    "select * from agent_configurations where restaurant_id=$1",
    [r.id],
  );
  return { items, categories, agent };
}
export async function quote(q: Query, r: Row, raw: unknown) {
  const input = orderInput.parse(raw);
  const dishes = await q(
    "select * from menu_items where restaurant_id=$1 and id=any($2::uuid[]) for share",
    [r.id, input.items.map((i) => i.id)],
  );
  const lines = input.items.map((i) => {
    const d = dishes.find((x) => x.id === i.id);
    check(
      d?.available,
      "A dish is no longer available. Refresh the menu.",
      409,
    );
    check(
      i.price === d.price,
      "The menu price changed. Refresh and review your order.",
      409,
    );
    check(
      d.options.length ? d.options.includes(i.choice) : !i.choice,
      "Please review your dish options.",
      409,
    );
    return { ...i, price: d.price, name: d.name };
  });
  const total = lines.reduce((n, l) => n + l.qty * l.price, 0);
  check(total <= 2000000000, "Order too large.");
  return { input, lines, total };
}
export async function createOrder(
  q: Query,
  r: Row,
  raw: unknown,
  source: "qr" | "voice" | "staff" | "chat",
  pickup = false,
) {
  const data = orderInput.parse(raw);
  const [existing] = await q(
    "select id,number,total from orders where restaurant_id=$1 and request_id=$2",
    [r.id, data.request_id],
  );
  if (existing) return existing;
  let table;
  const manual = data.tableId !== undefined || data.tableCode !== undefined;
  check(!(pickup && (data.table || manual)), "Choose a table or pickup.");
  if (manual) {
    check(
      !data.table && data.tableId && data.tableCode,
      "Choose one table and enter its code.",
    );
    [table] = await q(
      "select id,label,token from dining_tables where restaurant_id=$1 and id=$2 and active for share",
      [r.id, data.tableId],
    );
    check(
      table &&
        timingSafeEqual(
          Buffer.from(tableCode(table.token)),
          Buffer.from(data.tableCode),
        ),
      "Table or code unavailable. Check the code at your table or scan its QR.",
      403,
    );
  } else if ((source === "qr" && !pickup) || data.table) {
    check(data.table, "Scan a valid table QR code.");
    [table] = await q(
      "select * from dining_tables where restaurant_id=$1 and token=$2 and active for share",
      [r.id, data.table],
    );
    check(table, "Table unavailable. Scan the current QR code.", 403);
  } else
    check(
      data.guest && data.phone,
      "A pickup name and phone number are required.",
    );
  const { input, lines, total } = await quote(q, r, data);
  const [order] = await q(
    `insert into orders(restaurant_id,request_id,table_id,table_label,guest,phone,notes,total,source)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(restaurant_id,request_id) do nothing returning id,number,total`,
    [
      r.id,
      input.request_id,
      table?.id ?? null,
      table?.label ?? null,
      input.guest ?? null,
      input.phone ?? null,
      input.notes,
      total,
      source,
    ],
  );
  if (!order)
    return (
      await q(
        "select id,number,total from orders where restaurant_id=$1 and request_id=$2",
        [r.id, input.request_id],
      )
    )[0];
  for (const l of lines)
    await q(
      "insert into order_items(restaurant_id,order_id,item_id,name,price,qty,choice,note) values($1,$2,$3,$4,$5,$6,$7,$8)",
      [r.id, order.id, l.id, l.name, l.price, l.qty, l.choice, l.note],
    );
  await q(
    "insert into order_history(restaurant_id,order_id,status) values($1,$2,'received')",
    [r.id, order.id],
  );
  return order;
}
export const readOrders = `select o.id,o.number::text as number,o.source,o.table_label,o.status,o.total,o.notes,o.created_at,
 (select json_agg(json_build_object('name',l.name,'qty',l.qty,'price',l.price,'choice',l.choice,'note',l.note)) from @.order_items l where l.restaurant_id=o.restaurant_id and l.order_id=o.id) items`;
export async function checkSlot(q: Query, r: Row, slot: string, party: number) {
  const [rules] = await q(
    `select capacity,max_party,opens,closes,($2::timestamp>now() at time zone timezone and ($2::timestamp)::time>=opens and ($2::timestamp)::time<closes) valid from restaurants where id=$1 for update`,
    [r.id, slot],
  );
  check(
    rules.valid,
    "Choose a future time between " +
      rules.opens.slice(0, 5) +
      " and " +
      rules.closes.slice(0, 5) +
      ".",
  );
  check(
    party <= rules.max_party,
    "Maximum party size is " + rules.max_party + ".",
  );
  const [used] = await q(
    "select coalesce(sum(party),0) seats from reservations where restaurant_id=$1 and slot=$2 and status in ('requested','confirmed','seated')",
    [r.id, slot],
  );
  check(
    +used.seats + party <= rules.capacity,
    "That time is full. Please choose a different slot.",
    409,
  );
}
export async function reserve(q: Query, r: Row, raw: unknown, source: string) {
  const b = booking.parse(raw);
  await q("select id from restaurants where id=$1 for update", [r.id]);
  const [prior] = await q(
    "select id,status from reservations where restaurant_id=$1 and request_id=$2",
    [r.id, b.request_id],
  );
  if (prior) return prior;
  await checkSlot(q, r, b.slot, b.party);
  return (
    await q(
      "insert into reservations(restaurant_id,request_id,guest,phone,slot,party,source) values($1,$2,$3,$4,$5,$6,$7) returning id,status",
      [r.id, b.request_id, b.guest, b.phone, b.slot, b.party, source],
    )
  )[0];
}
