import { useState, useEffect, useRef } from "react";
import {
  LayoutDashboard,
  ReceiptText,
  BookOpen,
  QrCode,
  CalendarDays,
  MessagesSquare,
  Settings,
  LogOut,
  Plus,
} from "lucide-react";
import {
  api,
  base,
  Brand,
  errorText,
  Photo,
  slug,
  platformApi,
  workspace,
} from "../ui.tsx";
import {
  maxNumberedTables,
  money,
  type Item,
  type Order,
} from "../../packages/shared/model.ts";
import Queue from "../chef-dashboard/Queue.tsx";
import Availability from "../chef-dashboard/Availability.tsx";
import Editor from "./Editor.tsx";

type Data = Record<string, any>;
const tabs = [
  "Overview",
  "Orders",
  "Menu",
  "Tables & QR",
  "Reservations",
  "Chatbot & voice",
  "Staff & settings",
];
const icons = [
  LayoutDashboard,
  ReceiptText,
  BookOpen,
  QrCode,
  CalendarDays,
  MessagesSquare,
  Settings,
];
function TableSetup({
  tables,
  busy,
  create,
}: {
  tables: Data[];
  busy: boolean;
  create: (count: number) => void;
}) {
  const [value, setValue] = useState("");
  const count = Number(value);
  const valid =
    Number.isInteger(count) && count > 0 && count <= maxNumberedTables;
  const labels = new Set(tables.map((t) => t.label));
  const missing = valid
    ? Array.from({ length: count }, (_, i) => "Table " + (i + 1)).filter(
        (label) => !labels.has(label),
      ).length
    : 0;
  return (
    <form
      className="panel tableSetup"
      onSubmit={(event) => {
        event.preventDefault();
        if (missing && !busy) create(count);
      }}
    >
      <div className="row wrap">
        <h3>Set up numbered tables</h3>
        <span className="tag">
          {tables.filter((t) => t.active).length} active · {tables.length} total
        </span>
      </div>
      <p>
        Generate one QR code per table, starting at Table 1. Existing tables and
        codes stay unchanged.
      </p>
      <div className="flex wrap">
        <label>
          Number of tables
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={maxNumberedTables}
            required
            placeholder="e.g. 12"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
          />
        </label>
        <button className="primary" disabled={busy || !missing}>
          <QrCode /> Generate QR codes
        </button>
      </div>
      <small role="status">
        {!valid
          ? "Enter a number from 1 to " + maxNumberedTables + "."
          : missing
            ? `Will add ${missing} new ${missing === 1 ? "table" : "tables"} and keep ${count - missing} existing.`
            : `All ${count} numbered ${count === 1 ? "table is" : "tables are"} set up. Edit an inactive table to enable its QR code.`}
      </small>
    </form>
  );
}
function TableQr({ href, table }: { href: string; table: Data }) {
  const [src, set] = useState("");
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((qr) => qr.default.toDataURL(href, { width: 512 }))
      .then((url) => {
        if (active) set(url);
      })
      .catch(() => {
        if (active) set(base + "/manage/qr/" + table.id);
      });
    return () => {
      active = false;
    };
  }, [href, table.id]);
  return (
    <>
      <a href={href} target="_blank" rel="noreferrer">
        {src ? (
          <img className="qr" src={src} alt={"Open " + table.label} />
        ) : (
          <span>Creating QR…</span>
        )}
      </a>
      <div className="row">
        <small>Table code</small>
        <strong className="tableCode">{table.code}</strong>
      </div>
      <div className="row wrap qrActions">
        <a href={href} target="_blank" rel="noreferrer">
          Open menu
        </a>
        {src && (
          <a download={table.label + ".png"} href={src}>
            Download QR
          </a>
        )}
      </div>
    </>
  );
}
export default function Staff() {
  const [d, set] = useState<Data | null>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [tab, select] = useState(0);
  const [edit, open] = useState<{ kind: string; record: Data }>(),
    [notice, notify] = useState("");
  const last = useRef<string | undefined>(undefined);
  const refreshId = useRef(0);
  const refreshed = useRef<number[]>([]);
  async function refresh(initial = false, section?: number) {
    const turn = ++refreshId.current;
    try {
      const data = await api<Data>(
        section === undefined ? "/manage" : "/manage?section=" + section,
      );
      if (turn !== refreshId.current) return;
      if (section === undefined) {
        refreshed.current = tabs.map(() => Date.now());
        set(data);
      } else {
        if (
          !d ||
          data.user.id !== d.user.id ||
          data.user.role !== d.user.role
        ) {
          location.reload();
          return;
        }
        refreshed.current[section] = Date.now();
        set((prev) => (prev ? { ...prev, ...data } : prev));
      }
      if (initial) {
        const start = [
          "overview",
          "orders",
          "menu",
          "tables",
          "reservations",
          "chat",
          "settings",
        ].indexOf(new URLSearchParams(location.search).get("tab") || "");
        select(
          data.user.role === "owner"
            ? start === 2 && workspace
              ? 0
              : Math.max(0, start)
            : data.orders
              ? 1
              : 4,
        );
      }
      const newest = data.orders?.[0];
      if (
        newest &&
        last.current &&
        last.current !== newest.id &&
        newest.status === "received" &&
        data.notifications
      )
        notify("New order #" + newest.number);
      last.current = newest?.id ?? "empty";
      document.title =
        data.name +
        " · " +
        (data.user.role === "chef" ? "Kitchen" : "Dashboard");
    } catch (e: any) {
      if (turn !== refreshId.current) return;
      if (e.status === 401 || e.status === 404) {
        if (workspace || d) fail(errorText(e));
        set(null);
        open(undefined);
      } else fail(errorText(e));
    }
  }
  useEffect(() => {
    refresh(true);
  }, []);
  useEffect(() => {
    if (!d || busy) return;
    let loading = false;
    async function poll() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        await refresh(false, tab);
      } finally {
        loading = false;
      }
    }
    if (Date.now() - (refreshed.current[tab] || 0) > 5000) poll();
    const t = setInterval(poll, 5000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [!!d, busy, tab]);
  async function act(task: string, b: unknown) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      if (workspace && task === "logout") {
        await platformApi("/logout", {});
        location.replace("/owner");
        return;
      }
      await api(task === "login" ? "/login" : "/manage/" + task, b);
      open(undefined);
      if (task === "logout") {
        refreshId.current++;
        last.current = undefined;
        notify("");
        set(null);
        return;
      }
      await refresh(task === "login");
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  const warning = error && (
    <div className="error" role="alert">
      {error}
    </div>
  );
  if (d === undefined)
    return <div className="center">{error || "Connecting…"}</div>;
  if (!d && workspace)
    return (
      <div className="center">
        <section className="panel stack">
          {warning}
          <a href="/owner">Return to platform dashboard</a>
        </section>
      </div>
    );
  if (!d)
    return (
      <div className="center">
        <form
          className="panel stack login"
          onSubmit={(e) => {
            e.preventDefault();
            act("login", Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <Brand name={slug} />
          <h2>Restaurant sign in</h2>
          <small>Use the account your restaurant assigned to you.</small>
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {warning}
          <button className="primary" disabled={busy}>
            Sign in
          </button>
          <a href="?forgot=1">Forgot password?</a>
          <a href="/staff">Choose a different restaurant</a>
        </form>
      </div>
    );
  const owner = d.user.role === "owner",
    admin = d.user.role === "admin",
    chef = d.user.role === "chef";
  const editor = (kind: string, record: Data = {}) => {
    fail("");
    open({ kind, record });
  };
  const add = (kind: string, label: string) => (
    <button className="primary" onClick={() => editor(kind)}>
      <Plus />
      {label}
    </button>
  );
  const orders: Order[] = d.orders || [],
    bookings: Data[] = d.reservations || [];
  const active = orders.filter(
    (o) => !["served", "cancelled"].includes(o.status),
  );
  return (
    <>
      <header className="top">
        <div className="shell row">
          <Brand name={d.name} />
          <div className="flex">
            <span>
              {workspace ? (
                <a href="/owner">← All restaurants</a>
              ) : (
                d.user.name + " · " + d.user.role
              )}
            </span>
            <button
              className="icon"
              aria-label="Sign out"
              onClick={() => act("logout", {})}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main className={"shell dashboard " + (chef ? "kitchen" : "")}>
        {!chef && (
          <aside>
            {tabs.map((t, i) => {
              const Icon = icons[i];
              return (
                ((owner && (!workspace || i !== 2)) ||
                  (admin && [2, 3].includes(i)) ||
                  (i === 1 && d.orders) ||
                  (i === 4 && d.reservations)) && (
                  <button
                    key={t}
                    aria-pressed={tab === i}
                    onClick={() => {
                      select(i);
                      fail("");
                    }}
                  >
                    <Icon />
                    {admin && i === 2 ? "Dish availability" : t}
                  </button>
                )
              );
            })}
          </aside>
        )}
        <section className="stack workspace">
          <div className="row wrap">
            <h2>
              {(chef || admin) && tab === 2
                ? "Dish availability"
                : chef
                  ? "Kitchen queue"
                  : tabs[tab]}
            </h2>
            {chef && (
              <button onClick={() => select(tab === 1 ? 2 : 1)}>
                {tab === 1 ? (
                  <>
                    <BookOpen />
                    Dish availability
                  </>
                ) : (
                  <>
                    <ReceiptText />
                    Kitchen queue · {active.length}
                  </>
                )}
              </button>
            )}
            {tab === 1 &&
              !chef &&
              (d.items.some((item: Item) => item.available) ? (
                add("order", "New order")
              ) : (
                <small>No dishes available for new orders.</small>
              ))}
            {tab === 2 && owner && !workspace && (
              <div className="flex">
                {add("category", "Category")}
                {!!d.categories.length && add("item", "Dish")}
              </div>
            )}
            {tab === 3 && (
              <div className="flex wrap">
                {d.qrMode !== "local" &&
                  d.tables.some((t: Data) => t.active) && (
                    <button onClick={() => window.print()}>
                      Print table cards
                    </button>
                  )}
                <button onClick={() => editor("table")}>
                  <Plus />
                  Single table
                </button>
              </div>
            )}
            {tab === 5 && (
              <button
                className="primary"
                onClick={() => editor("agent", d.agent)}
              >
                Configure assistant
              </button>
            )}
            {tab === 6 && (
              <button
                className="primary"
                onClick={() => editor("settings", d.restaurant)}
              >
                Edit restaurant
              </button>
            )}
          </div>
          {!edit && warning}
          {notice && (
            <button
              className="notice"
              onClick={() => {
                notify("");
                select(1);
              }}
            >
              {notice} · View queue
            </button>
          )}
          {tab === 0 && (
            <>
              {!d.items.length && !workspace && (
                <div className="panel stack">
                  <h3>Set up your menu</h3>
                  <p>
                    Add a category and your first dish, then create tables for
                    dine-in orders.
                  </p>
                  <div className="flex wrap">
                    <button className="primary" onClick={() => select(2)}>
                      Set up menu
                    </button>
                    <button onClick={() => select(3)}>Set up tables</button>
                  </div>
                </div>
              )}
              <small>
                Today · {d.restaurant.today} · {d.restaurant.timezone}
              </small>
              <div className="stats">
                {[
                  ["Orders", d.stats.orders],
                  ["Served sales", money(+d.stats.revenue)],
                  [
                    "Reservations",
                    bookings.filter(
                      (b) =>
                        b.slot_text.startsWith(d.restaurant.today) &&
                        b.status !== "cancelled",
                    ).length,
                  ],
                  ["Conversations", d.stats.chats],
                ].map(([label, value], i) => (
                  <button
                    className="panel"
                    key={label}
                    onClick={() => select([1, 1, 4, 5][i])}
                  >
                    {label}
                    <h2>{value}</h2>
                  </button>
                ))}
              </div>
              <h3>Active orders</h3>
              {active.length === 0 && <p>No orders in progress.</p>}
              {active.map((o) => (
                <button
                  key={o.id}
                  className="row panel"
                  onClick={() => select(1)}
                >
                  #{o.number} · {o.table_label || "Pickup"}
                  <span className="tag">{o.status}</span>
                  {money(o.total)}
                </button>
              ))}
              <h3>Needs attention</h3>
              <button className="row panel" onClick={() => select(4)}>
                Pending reservations{" "}
                <b>{bookings.filter((b) => b.status === "requested").length}</b>
              </button>
              <button className="row panel" onClick={() => select(5)}>
                Callback requests{" "}
                <b>{d.handoffs.filter((h: Data) => !h.resolved).length}</b>
              </button>
            </>
          )}
          {tab === 1 && <Queue chef={chef} orders={orders} act={act} />}
          {tab === 2 && (chef || admin) && (
            <Availability
              items={chef ? d.availability : d.items}
              busy={busy}
              change={(id, available) => act("availability", { id, available })}
            />
          )}
          {tab === 2 && owner && !workspace && (
            <>
              <div className="flex wrap">
                {d.categories.map((c: Data) => (
                  <button key={c.id} onClick={() => editor("category", c)}>
                    {c.name}
                  </button>
                ))}
              </div>
              <small>Select a category to edit it. Prices are in rupees.</small>
              {d.items.map((i: Item) => (
                <article className="row wrap panel" key={i.id}>
                  <div className="flex thumb">
                    <Photo photo={i.photo} />
                    <div>
                      <strong>{i.name}</strong>
                      <small>{money(i.price)}</small>
                    </div>
                  </div>
                  <div className="flex">
                    <button
                      aria-pressed={i.available}
                      onClick={() =>
                        act("availability", {
                          id: i.id,
                          available: !i.available,
                        })
                      }
                    >
                      {i.available ? "Available" : "Sold out"}
                    </button>
                    <button onClick={() => editor("item", i)}>Edit</button>
                  </div>
                </article>
              ))}
            </>
          )}
          {tab === 3 && (
            <>
              {owner && !workspace && (
                <TableSetup
                  tables={d.tables}
                  busy={busy}
                  create={(count) => act("numbered-tables", { count })}
                />
              )}
              <article className="panel qrDestination">
                <div className="row wrap">
                  <h3>{d.name} menu</h3>
                  <span className="tag">
                    {d.qrMode === "public"
                      ? "Public HTTPS"
                      : d.qrMode === "wifi"
                        ? "Restaurant Wi-Fi"
                        : "This computer only"}
                  </span>
                </div>
                <a href={d.menuUrl} target="_blank" rel="noreferrer">
                  {d.menuUrl}
                </a>
                <p>
                  Each QR opens this menu with the table selected. Guests using
                  the menu link enter the code on their table card.
                </p>
                {d.qrMode === "wifi" ? (
                  <small>
                    These codes work on this Wi-Fi while the server is running.
                    Reserve this computer’s IP before printing. Changing the
                    address or switching to public HTTPS requires new cards.
                    This Wi-Fi link uses unencrypted HTTP.
                  </small>
                ) : d.qrMode === "public" ? (
                  <small>
                    These codes work on Wi-Fi and mobile data. Keep the same
                    website address after printing.
                  </small>
                ) : (
                  <small role="alert">
                    Phone access is offline. Check the server’s Wi-Fi address or
                    configure a public HTTPS address before printing.
                  </small>
                )}
              </article>
              <div className="grid">
                {d.tables.map((t: Data) => {
                  const href = t.qrUrl;
                  return (
                    <article
                      className={
                        "panel stack tableCard " +
                        (t.active && d.qrMode !== "local" ? "printTable" : "")
                      }
                      key={t.id}
                    >
                      <div className="cardHeading">
                        <strong>{d.name}</strong>
                        <h3>{t.label}</h3>
                        {t.active && d.qrMode !== "local" && (
                          <span>Scan to view the menu and order</span>
                        )}
                      </div>
                      {t.active && d.qrMode !== "local" ? (
                        <TableQr key={href} href={href} table={t} />
                      ) : t.active ? (
                        "QR offline"
                      ) : (
                        "Inactive"
                      )}
                      <div className="flex wrap tableActions">
                        <button onClick={() => editor("table", t)}>Edit</button>
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                "Replace the table code and invalidate all existing QR links for this table?",
                              )
                            )
                              act("rotate", { id: t.id });
                          }}
                        >
                          Replace QR
                        </button>
                        {owner && !workspace && (
                          <button
                            className="removeTable"
                            disabled={busy}
                            onClick={() => {
                              if (
                                confirm(
                                  "Remove " +
                                    t.label +
                                    "? Its QR link and table code will stop working. Existing orders will be kept.",
                                )
                              )
                                act("remove-table", { id: t.id });
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {tab === 4 && (
            <>
              {!bookings.length && <p>No reservations yet.</p>}
              {bookings.map((b) => (
                <article key={b.id} className="panel stack">
                  <div className="row wrap">
                    <strong>
                      {b.slot_text} · {b.party} guests
                    </strong>
                    <span className="tag">{b.status}</span>
                  </div>
                  <span>
                    {b.guest} · {b.phone} · {b.source}
                  </span>
                  <div className="flex wrap">
                    {(b.status === "requested"
                      ? ["confirmed", "cancelled"]
                      : b.status === "confirmed"
                        ? ["seated", "no_show", "cancelled"]
                        : []
                    ).map((status) => (
                      <button
                        key={status}
                        onClick={() => act("booking", { id: b.id, status })}
                      >
                        {
                          (
                            {
                              confirmed: "Confirm",
                              seated: "Seat guests",
                              cancelled: "Cancel",
                              no_show: "No show",
                            } as Data
                          )[status]
                        }
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </>
          )}
          {tab === 5 && (
            <>
              <article className="stack panel">
                <strong>{d.agent.greeting}</strong>
                <p>
                  Chat {d.agent.chat ? "on" : "off"} · Voice{" "}
                  {d.agent.voice ? "on" : "off"} · {d.agent.topics.join(", ")}
                </p>
              </article>
              <h3>Handoff requests</h3>
              {!d.handoffs.length && <p>No callback requests.</p>}
              {d.handoffs.map((h: Data) => (
                <div className="row panel wrap" key={h.id}>
                  {h.contact} · {new Date(h.created_at).toLocaleString()}{" "}
                  {h.resolved ? (
                    "Resolved"
                  ) : (
                    <button onClick={() => act("resolve", { id: h.id })}>
                      Resolve
                    </button>
                  )}
                </div>
              ))}
              <h3>Recent conversations</h3>
              {d.conversations.map((c: Data) => (
                <div className="panel row wrap" key={c.id}>
                  {c.summary}
                  <small>
                    {c.channel} · {new Date(c.updated_at).toLocaleString()}
                  </small>
                </div>
              ))}
            </>
          )}
          {tab === 6 && (
            <>
              <div className="panel stack">
                <h3>{d.name}</h3>
                {d.restaurant.address} {d.restaurant.phone}
                <small>
                  Daily {d.restaurant.opens} – {d.restaurant.closes} ·{" "}
                  {d.restaurant.timezone}
                </small>
              </div>
              <div className="row">
                <h3>Team access</h3>
                {add("member", "Member")}
              </div>
              {d.members.map((m: Data) => (
                <article className="row panel wrap" key={m.id}>
                  <div>
                    {m.name} · {m.role}
                    <small>
                      {m.email} {m.permissions.join(", ")}
                    </small>
                  </div>
                  <div className="flex wrap">
                    {m.role !== "owner" && (
                      <button onClick={() => editor("permissions", m)}>
                        Edit access
                      </button>
                    )}
                    {(m.role !== "owner" || workspace) && (
                      <button
                        onClick={() => {
                          if (
                            m.role === "owner" &&
                            m.active &&
                            !confirm(
                              "Disable this restaurant owner's sign-in and end their sessions?",
                            )
                          )
                            return;
                          act("access", { id: m.id, active: !m.active });
                        }}
                      >
                        {m.active ? "Disable" : "Enable"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </>
          )}
        </section>
      </main>
      {edit && (
        <Editor
          {...edit}
          data={d}
          busy={busy}
          save={act}
          error={error}
          close={() => {
            open(undefined);
            fail("");
          }}
        />
      )}
    </>
  );
}
