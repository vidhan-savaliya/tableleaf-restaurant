import { z } from "zod";
export const stages = ["received", "accepted", "preparing", "ready", "served"];
export const money = (price: number) =>
  "₹" + (price / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const id = z.uuid();
export const maxNumberedTables = 200;
export const title = z.string().trim().min(1).max(80);
export const phone = z
  .string()
  .trim()
  .regex(
    /^\+?\d{7,15}$/,
    "Enter 7 to 15 digits, including the country code if needed.",
  );
export const short = z.string().trim().max(300).default("");
export const category = z.object({
  name: title,
  position: z.int().min(0).max(999),
});
export const item = z.object({
  name: title,
  description: short,
  photo: z.union([z.string().regex(/^(?:[0-9]|1[01])?$/), id]),
  category_id: id,
  price: z.int().min(0).max(10000000),
  veg: z.boolean(),
  available: z.boolean(),
  featured: z.boolean(),
  options: z.array(title).max(10),
  allergens: short,
});
export const line = z.object({
  id,
  qty: z.int().min(1).max(30),
  choice: z.string().max(80).default(""),
  note: short,
  price: z.int(),
});
export const orderInput = z.object({
  request_id: id,
  items: z.array(line).min(1).max(40),
  notes: short,
  table: id.optional(),
  tableId: id.optional(),
  tableCode: z
    .string()
    .regex(/^\d{6}$/, "Enter the six-digit table code.")
    .optional(),
  guest: title.optional(),
  phone: phone.optional(),
});
export const booking = z.object({
  request_id: id,
  guest: title,
  phone,
  party: z.int().min(1).max(500),
  slot: z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT\d\d:(00|30)$/, "Use a half-hour slot."),
});
export const agent = z.object({
  greeting: title.or(z.string().trim().min(1).max(300)),
  contact: short,
  info: z.string().trim().max(1500),
  chat: z.boolean(),
  voice: z.boolean(),
  topics: z.array(z.enum(["info", "menu", "orders", "reservations"])),
});
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const settings = z.object({
  name: title,
  phone: short,
  address: short,
  opens: time,
  closes: time,
  capacity: z.int().positive().max(500),
  max_party: z.int().positive().max(500),
  notifications: z.boolean(),
});
export type Item = z.infer<typeof item> & { id: string };
export type Line = z.infer<typeof line>;
export type Order = {
  id: string;
  number: string;
  created_at: string;
  table_label: string;
  source: string;
  status: string;
  guest: string;
  phone: string;
  notes: string;
  total: number;
  items: (Line & { name: string })[];
};
export type Menu = {
  restaurant: z.infer<typeof settings> & {
    slug: string;
    timezone: string;
    today: string;
  };
  categories: { id: string; name: string; position: number }[];
  items: Item[];
  table?: { id: string; label: string; token: string };
  tables: { id: string; label: string }[];
  guestOnly: boolean;
  agent: Pick<z.infer<typeof agent>, "chat" | "voice" | "greeting" | "topics">;
};
