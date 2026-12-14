import { useState } from "react";
import { Modal, key } from "../ui.tsx";
import DishPhoto from "./DishPhoto.tsx";
import type { Item } from "../../packages/shared/model.ts";
type Data = Record<string, any>;
export default function Editor({
  kind,
  data: d,
  record: r,
  close,
  save,
  error,
  busy,
}: {
  kind: string;
  data: Data;
  record: Data;
  close: () => void;
  save: (task: string, data: Data) => void;
  error: string;
  busy: boolean;
}) {
  const [dish, setDish] = useState<Item>(
    d.items?.find((i: Item) => i.available),
  );
  const [role, setRole] = useState(r.role ?? "chef");
  const [preparing, setPreparing] = useState(false);
  const text = (
    field: string,
    label: string,
    type = "text",
    value = r[field] ?? "",
    required = true,
  ) => (
    <label>
      {label}
      <input
        type={type}
        name={field}
        defaultValue={value}
        required={required}
        min={type === "number" ? 0 : undefined}
        step={field === "price" ? 0.01 : undefined}
        minLength={type === "password" ? 12 : undefined}
      />
    </label>
  );
  const toggle = (field: string, label: string, on = r[field]) => (
    <label className="tick">
      <input type="checkbox" name={field} defaultChecked={on} />
      {label}
    </label>
  );
  const choices = (field: string, opts: string[], values: unknown[] = []) => (
    <div className="flex wrap">
      {opts.map((t) => (
        <span key={t}>{toggle(t, t, values.includes(t))}</span>
      ))}
    </div>
  );
  const enabled = (b: Data, list: string[]) => list.filter((t) => b[t]);
  const titles: Data = {
    member: "Add team member",
    permissions: "Edit access",
    category: "Category",
    item: r.id ? "Edit dish" : "Add dish",
    table: "Dining table",
    settings: "Restaurant settings",
    agent: "Chatbot & voice",
    order: "New staff order",
  };
  return (
    <Modal title={titles[kind]} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (preparing || busy) return;
          const b: Data = Object.fromEntries(new FormData(e.currentTarget));
          for (const field of ["position", "capacity", "max_party"])
            if (field in b) b[field] = Number(b[field]);
          for (const field of [
            "veg",
            "available",
            "active",
            "featured",
            "notifications",
            "chat",
            "voice",
          ])
            b[field] = !!b[field];
          if (kind === "item") {
            b.price = Math.round(Number(b.price) * 100);
            b.options = b.options
              .split(",")
              .map((s: string) => s.trim())
              .filter(Boolean);
          }
          if (kind === "member" || kind === "permissions")
            b.permissions = enabled(b, ["orders", "reservations"]);
          if (kind === "agent")
            b.topics = enabled(b, ["menu", "orders", "reservations", "info"]);
          if (kind === "order") {
            b.request_id = key();
            b.items = [
              {
                id: dish.id,
                qty: Number(b.qty),
                price: dish.price,
                choice: b.choice || "",
              },
            ];
          }
          save(kind, { ...b, id: r.id });
        }}
      >
        {kind === "order" && (
          <>
            <label>
              Table
              <select required name="table">
                {d.tables
                  .filter((t: Data) => t.active)
                  .map((t: Data) => (
                    <option key={t.id} value={t.token}>
                      {t.label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Dish
              <select
                required
                onChange={(e) =>
                  setDish(d.items.find((i: Item) => i.id === e.target.value))
                }
              >
                {d.items
                  .filter((i: Item) => i.available)
                  .map((i: Item) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </select>
            </label>
            {!!dish?.options.length && (
              <label>
                Option
                <select name="choice">
                  {dish.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )}
            {text("qty", "Quantity", "number", 1)}
            {text("notes", "Order notes", "text", "", false)}
          </>
        )}
        {["category", "item", "settings", "member"].includes(kind) &&
          text("name", "Name")}
        {kind === "category" &&
          text(
            "position",
            "Display order",
            "number",
            r.position ?? d.categories.length,
          )}
        {kind === "item" && (
          <>
            <DishPhoto
              initial={r.photo ?? ""}
              disabled={busy}
              preparing={preparing}
              setPreparing={setPreparing}
            />
            <div className="pair">
              <label>
                Category
                <select
                  required
                  name="category_id"
                  defaultValue={r.category_id}
                >
                  {d.categories.map((c: Data) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {text(
                "price",
                "Price (₹)",
                "number",
                r.price == null ? "" : r.price / 100,
              )}
            </div>
            {text("description", "Description", "text", r.description, false)}
            {text("allergens", "Allergens", "text", r.allergens, false)}
            {text(
              "options",
              "Options, separated by commas",
              "text",
              r.options?.join(", "),
              false,
            )}
            <div className="flex wrap">
              {toggle("veg", "Vegetarian")}
              {toggle("available", "Available", r.available ?? true)}
              {toggle("featured", "Chef’s special")}
            </div>
          </>
        )}
        {kind === "table" && (
          <>
            {text("label", "Table label")}
            {toggle("active", "Active", r.active ?? true)}
          </>
        )}
        {(kind === "member" || kind === "permissions") && (
          <>
            {kind === "member" ? (
              <>
                {text("email", "Email", "email")}
                {text("password", "Password · 12+ characters", "password")}
              </>
            ) : (
              <div>
                <strong>{r.name}</strong>
                <small>{r.email} · Saving signs this member out.</small>
              </div>
            )}
            <label>
              Role
              <select
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="admin">Restaurant admin</option>
                <option value="chef">Chef</option>
                <option value="staff">Staff</option>
              </select>
            </label>
            {role === "admin" ? (
              <small>
                Manages dish availability, tables, QR codes, orders and
                reservations. Only the restaurant owner can edit dishes and
                prices.
              </small>
            ) : role === "staff" ? (
              <>
                <small>Select assigned tasks</small>
                {choices(
                  "permissions",
                  ["orders", "reservations"],
                  r.permissions,
                )}
              </>
            ) : (
              <small>Manages kitchen tickets and dish availability.</small>
            )}
          </>
        )}
        {["settings", "agent"].includes(kind) && (
          <>
            <div className="pair">
              {text("opens", "Opens", "time", d.restaurant.opens.slice(0, 5))}
              {text(
                "closes",
                "Closes",
                "time",
                d.restaurant.closes.slice(0, 5),
              )}
            </div>
            <div className="pair">
              {text(
                "capacity",
                "Seats per half hour",
                "number",
                d.restaurant.capacity,
              )}
              {text(
                "max_party",
                "Max party size",
                "number",
                d.restaurant.max_party,
              )}
            </div>
          </>
        )}
        {kind === "settings" && (
          <>
            {text("address", "Address", "text", r.address, false)}
            {text("phone", "Phone", "text", r.phone, false)}
            {toggle("notifications", "Notify on incoming orders")}
          </>
        )}
        {kind === "agent" && (
          <>
            <div className="flex">
              {toggle("chat", "Chatbot")}
              {toggle("voice", "Voice conversations")}
            </div>
            {text("greeting", "Greeting")}
            {text("contact", "Handoff contact", "text", r.contact, false)}
            <label>
              Approved information
              <textarea rows={4} name="info" defaultValue={r.info} />
            </label>
            <strong>Supported topics</strong>
            {choices(
              "topics",
              ["menu", "info", "orders", "reservations"],
              r.topics,
            )}
            <small>
              Opening hours and booking limits apply across the restaurant.
              Confirmations and restaurant-only responses are always required.
            </small>
          </>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <button className="primary" disabled={busy || preparing}>
          {busy ? "Saving…" : kind === "order" ? "Place order" : "Save"}
        </button>
      </form>
    </Modal>
  );
}
