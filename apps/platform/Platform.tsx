import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  LogOut,
  History,
  ReceiptText,
  Store,
  Clock3,
  Users,
  MapPin,
  CalendarDays,
  Search,
  Phone,
  UserRound,
  ArrowUpRight,
} from "lucide-react";
import { platformApi, errorText, Modal } from "../ui.tsx";
import { money, type Order } from "../../packages/shared/model.ts";
import { Header } from "./Portal.tsx";

const statusNames = {
  pending: "Pending",
  approved: "Live",
  suspended: "Suspended",
  rejected: "Rejected",
};
type Status = keyof typeof statusNames;
type Restaurant = {
  id: string;
  slug: string;
  name: string;
  address: string;
  phone: string;
  created_at: string | null;
  opens: string;
  closes: string;
  owner_email: string;
  owner_name: string;
  owner_active: boolean;
  review_status: Status;
  review_note: string;
  reviewed_at: string | null;
  team: number;
  orders: number;
  open_orders: number;
  sales: string;
};
type Directory = { email: string; restaurants: Restaurant[] };
type Activity = {
  orders: Order[];
  events: { created_at: string; action: string; note: string }[];
  more: boolean;
};
const decisions = {
  approve: [
    "Approve",
    "The menu will go live and the restaurant team will be able to sign in.",
  ],
  reject: [
    "Reject",
    "The restaurant will stay private. Its owner will see your reason when signing in.",
  ],
  suspend: [
    "Suspend",
    "This will hide the menu, disable table links and end staff sessions. Existing orders will be preserved.",
  ],
  restore: [
    "Restore",
    "The menu will go live again and active team members can sign in.",
  ],
  reconsider: [
    "Reopen review",
    "This registration will return to the pending queue for a new decision.",
  ],
};
type Decision = keyof typeof decisions;
const choices: Record<Status, Decision[]> = {
  pending: ["approve", "reject"],
  approved: ["suspend"],
  suspended: ["restore"],
  rejected: ["reconsider"],
};
const eventLabels: Record<string, string> = {
  submitted: "Registration submitted",
  pending: "Review reopened",
  approved: "Approved or restored",
  rejected: "Rejected",
  suspended: "Suspended",
  "manage.access": "Changed account access",
  "manage.permissions": "Changed staff role or permissions",
  "manage.member": "Added team member",
  "manage.status": "Updated order status",
  "manage.order": "Placed order",
  "manage.settings": "Edited restaurant details",
  "manage.sharing": "Changed guest sharing",
  "manage.agent": "Updated chatbot",
  "manage.item": "Saved dish",
  "manage.category": "Saved category",
  "manage.table": "Saved table",
  "manage.rotate": "Replaced QR code",
  "manage.booking": "Changed reservation",
  "manage.resolve": "Resolved callback",
};
const date = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function HistoryPanel({ r, close }: { r: Restaurant; close: () => void }) {
  const [page, set] = useState(0),
    [data, show] = useState<Activity>(),
    [error, fail] = useState("");
  useEffect(() => {
    let current = true;
    show(undefined);
    platformApi<Activity>(
      "/restaurants/" + r.id + "/history?offset=" + page * 20,
    )
      .then((result) => {
        if (current) show(result);
      })
      .catch((e) => {
        if (current) fail(errorText(e));
      });
    return () => {
      current = false;
    };
  }, [page, r.id]);
  return (
    <Modal title={r.name} close={close}>
      {error ? (
        <div role="alert" className="error">
          {error}
        </div>
      ) : !data ? (
        <p>Loading history…</p>
      ) : (
        <>
          <h3>Order history</h3>
          {!data.orders.length && <p>No orders yet.</p>}
          {data.orders.map((o) => (
            <article className="recordLine" key={o.id}>
              <div className="row wrap">
                <strong>
                  #{o.number} · {o.table_label || "Pickup"}
                </strong>
                <span className="tag">{o.status}</span>
                <strong>{money(o.total)}</strong>
              </div>
              <small>
                {date(o.created_at)} · {o.source}
              </small>
              {o.items?.map((item, i) => (
                <div key={i}>
                  {item.qty} × {item.name} {item.choice}{" "}
                  {item.note && "· " + item.note}
                </div>
              ))}
              {o.notes && <p>{o.notes}</p>}
            </article>
          ))}
          {(page > 0 || data.more) && (
            <div className="row">
              <button disabled={!page} onClick={() => set(page - 1)}>
                Newer
              </button>
              Page {page + 1}
              <button disabled={!data.more} onClick={() => set(page + 1)}>
                Older
              </button>
            </div>
          )}
          <h3>Recent platform activity</h3>
          {!data.events.length && <p>No platform changes recorded.</p>}
          {data.events.map((event, i) => (
            <div key={i}>
              <strong>{eventLabels[event.action] || event.action}</strong>
              <small>{date(event.created_at)}</small>
              {event.note && <p>{event.note}</p>}
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}

export default function Platform() {
  const [directory, show] = useState<Directory | null>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [search, find] = useState(""),
    [filter, select] = useState("all"),
    [history, inspect] = useState<Restaurant>(),
    [review, choose] = useState<{ r: Restaurant; action: Decision }>();
  const turn = useRef(0);
  async function refresh() {
    const id = ++turn.current;
    try {
      const result = await platformApi<Directory>("/restaurants");
      if (id === turn.current) show(result);
    } catch (e: any) {
      if (id !== turn.current) return;
      if (e.status === 401) {
        show(null);
        inspect(undefined);
        choose(undefined);
      } else fail(errorText(e));
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (!directory || review || history || busy) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    return () => clearInterval(timer);
  }, [!!directory, review, history, busy]);
  async function act(path: string, payload: object) {
    if (busy) return;
    wait(true);
    fail("");
    turn.current++;
    try {
      await platformApi(path, payload);
      choose(undefined);
      if (path === "/logout") {
        show(null);
        find("");
        select("all");
        return;
      }
      if (path.endsWith("/review")) select("all");
      await refresh();
    } catch (e: any) {
      if (e.status === 401) {
        show(null);
        choose(undefined);
      }
      if (e.status === 409) {
        choose(undefined);
        await refresh();
      }
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  const warning = error && (
    <div role="alert" className="error">
      {error}
    </div>
  );
  if (!directory)
    return (
      <>
        <Header>
          <a className="leafButton" href="/register">
            Register a restaurant <ArrowUpRight />
          </a>
        </Header>
        <main className="platformLogin">
          {directory === undefined ? (
            <div className="stack">
              {warning || "Connecting…"}
              {error && (
                <button
                  onClick={() => {
                    fail("");
                    refresh();
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <form
              className="panel stack"
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  "/login",
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
              }}
            >
              <span className="leafSeal">
                <ShieldCheck />
              </span>
              <h1>Platform owner</h1>
              <p>
                Review registrations and manage access across all restaurants.
              </p>
              <label>
                Email
                <input
                  type="email"
                  required
                  name="email"
                  autoComplete="username"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  name="password"
                  autoComplete="current-password"
                />
              </label>
              {warning}
              <button className="primary" disabled={busy}>
                Sign in <ArrowRight />
              </button>
              <a href="?forgot=1">Forgot password?</a>
              <a href="/staff">Restaurant staff sign in</a>
            </form>
          )}
        </main>
      </>
    );
  const all = directory.restaurants;
  const filtered = all.filter(
    (r) =>
      (filter === "all" || filter === r.review_status) &&
      [r.name, r.slug, r.owner_email, r.address, r.owner_name, r.phone]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const stats = [
    { label: "Restaurants", value: all.length, icon: Store },
    {
      label: "Pending review",
      value: all.filter((r) => r.review_status === "pending").length,
      icon: Clock3,
    },
    {
      label: "Open orders",
      value: all.reduce((n, r) => n + r.open_orders, 0),
      icon: ReceiptText,
    },
    {
      label: "Served sales",
      value: money(all.reduce((n, r) => n + Number(r.sales), 0)),
      icon: CalendarDays,
    },
  ];
  return (
    <>
      <Header>
        <span className="flex">
          <ShieldCheck />
          Platform owner
        </span>
        <button
          onClick={() => act("/logout", {})}
          disabled={busy}
          aria-label="Sign out"
        >
          <LogOut />
          Sign out
        </button>
      </Header>
      <main className="shell leafDashboard stack">
        <div className="row wrap">
          <h1>Restaurants</h1>
          <button
            disabled={busy}
            onClick={() => {
              fail("");
              refresh();
            }}
          >
            <RefreshCw />
            Refresh
          </button>
        </div>
        <section className="leafStats">
          {stats.map(({ label, value, icon: Icon }) => (
            <div key={label} className="panel">
              <div className="flex">
                <Icon />
                {label}
              </div>
              <h2>{value}</h2>
            </div>
          ))}
        </section>
        <div className="row leafSearch">
          <div className="flex">
            <Search />
            <input
              aria-label="Search restaurants"
              type="search"
              placeholder="Search restaurants, owners or addresses"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </div>
          <select
            aria-label="Review status"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="all">All statuses</option>
            {Object.entries(statusNames).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {!review && warning}
        {!filtered.length && (
          <p className="panel">
            {all.length
              ? "No restaurants match this search."
              : "Registrations will appear here for review."}
          </p>
        )}
        {filtered.map((r) => {
          const live = r.review_status === "approved",
            href = "/owner/" + r.slug;
          return (
            <article className="panel stack leafCard" key={r.id}>
              <div className="row wrap">
                <div className="flex wrap">
                  <h2>{r.name}</h2>
                  <span className={"leafStatus " + r.review_status}>
                    {statusNames[r.review_status]}
                  </span>
                </div>
                <small>
                  {r.created_at
                    ? "Registered " + date(r.created_at)
                    : "Existing restaurant"}
                  {r.reviewed_at && " · Reviewed " + date(r.reviewed_at)}
                </small>
              </div>
              <div className="leafDetails">
                <div>
                  <strong className="flex">
                    <MapPin />
                    {r.address || "Address not set"}
                  </strong>
                  <small className="flex">
                    <Phone />
                    {r.phone || "Phone not set"} · {r.opens.slice(0, 5)} –{" "}
                    {r.closes.slice(0, 5)}
                  </small>
                </div>
                <div>
                  <strong className="flex">
                    <UserRound />
                    {r.owner_name}
                    {!r.owner_active && " (disabled)"}
                  </strong>
                  <small>
                    {r.owner_email} · {r.team} active{" "}
                    {r.team === 1 ? "account" : "accounts"}
                  </small>
                </div>
                <div>
                  <strong>
                    {r.orders} orders · {r.open_orders} open
                  </strong>
                  <small>{money(Number(r.sales))} served sales</small>
                </div>
              </div>
              {r.review_note && <p className="leafInfo">{r.review_note}</p>}
              <div className="row wrap leafControls">
                <div className="flex wrap">
                  {live ? (
                    <>
                      <a className="leafButton primary" href={href}>
                        Dashboard <ArrowUpRight />
                      </a>
                      <a href={href + "?tab=orders"} className="leafButton">
                        <ReceiptText />
                        Orders
                      </a>
                      <a href={href + "?tab=settings"} className="leafButton">
                        <Users />
                        Details & access
                      </a>
                    </>
                  ) : null}
                  {choices[r.review_status].map((action) => (
                    <button
                      key={action}
                      className={
                        action === "reject" || action === "suspend"
                          ? "danger"
                          : "primary"
                      }
                      onClick={() => {
                        fail("");
                        choose({ r, action });
                      }}
                    >
                      {decisions[action][0]}
                    </button>
                  ))}
                  <button onClick={() => inspect(r)}>
                    <History />
                    History
                  </button>
                </div>
                {live ? (
                  <a className="flex" href={"/r/" + r.slug}>
                    /r/{r.slug} <ArrowUpRight />
                  </a>
                ) : (
                  <small>/r/{r.slug}</small>
                )}
              </div>
            </article>
          );
        })}
      </main>
      {history && <HistoryPanel r={history} close={() => inspect(undefined)} />}
      {review && (
        <Modal
          title={decisions[review.action][0] + " " + review.r.name + "?"}
          close={() => {
            if (!busy) {
              choose(undefined);
              fail("");
            }
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              act("/restaurants/" + review.r.id + "/review", {
                action: review.action,
                note: new FormData(e.currentTarget).get("note") || "",
              });
            }}
          >
            <p>{decisions[review.action][1]}</p>
            {["reject", "suspend"].includes(review.action) && (
              <label>
                Reason for the restaurant owner
                <textarea required name="note" maxLength={300} />
              </label>
            )}
            {warning}
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : review.action === "reconsider"
                  ? "Reopen review"
                  : decisions[review.action][0] + " restaurant"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
