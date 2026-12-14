import { useState, useEffect, useRef } from "react";
import {
  Armchair,
  ShieldCheck,
  Utensils,
  ReceiptText,
  CalendarDays,
  ShoppingBag,
  Trash2,
  Search,
  ChefHat,
  Plus,
  MessageCircle,
  LayoutGrid,
  Salad,
  CookingPot,
  Soup,
  Wheat,
  CakeSlice,
  GlassWater,
  Check,
  ArrowRight,
} from "lucide-react";
import {
  api,
  Brand,
  Photo,
  Modal,
  Quantity,
  errorText,
  key,
  root,
  slug,
} from "../ui.tsx";
import {
  type Item,
  type Menu,
  type Line,
  line,
  type Order,
  money,
  stages,
} from "../../packages/shared/model.ts";
import Chat from "./Chat.tsx";

const icons = [
  LayoutGrid,
  Salad,
  CookingPot,
  Soup,
  Wheat,
  CakeSlice,
  GlassWater,
];
const table = new URLSearchParams(location.search).get("table");
const orderKey = "orders:" + slug;
const basketKey = "basket:" + slug + ":" + (table || location.pathname);
function loadBasket() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(basketKey) || "null");
    if (stored?.request && typeof stored.request === "string")
      return {
        items: line.array().max(40).parse(stored.items),
        request: stored.request as string,
      };
  } catch {}
  return { items: [], request: key() };
}
function Diet({ veg }: { veg: boolean }) {
  return (
    <span
      title={veg ? "Vegetarian" : "Non-vegetarian"}
      aria-label={veg ? "Vegetarian" : "Non-vegetarian"}
      className={"diet " + (veg ? "" : "meat")}
    />
  );
}
export default function Customer() {
  const [menu, setMenu] = useState<Menu>(),
    [slowStart, setSlowStart] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [category, select] = useState(""),
    [search, find] = useState(""),
    [veg, filter] = useState(false);
  const [view, open] = useState(""),
    [selectedDish, choose] = useState<Item>(),
    [qty, amount] = useState(1),
    [choice, pick] = useState(""),
    [note, annotate] = useState("");
  const [initial] = useState(loadBasket);
  const [basketNotice, notice] = useState("");
  const [cart, update] = useState<Line[]>(initial.items),
    [notes, write] = useState("");
  const [guest, setGuest] = useState(""),
    [phone, setPhone] = useState("");
  const [destination, chooseTable] = useState("");
  const [code, setCode] = useState("");
  const [ids, remember] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem(orderKey) || "[]"),
  );
  const [orders, show] = useState<Order[]>([]);
  const request = useRef(initial.request);
  const bookingKey = useRef(key());
  useEffect(() => {
    if (cart.length)
      sessionStorage.setItem(
        basketKey,
        JSON.stringify({ items: cart, request: request.current }),
      );
    else sessionStorage.removeItem(basketKey);
  }, [cart]);
  useEffect(() => {
    const path =
      "/menu" + (table !== null ? "?table=" + encodeURIComponent(table) : "");
    let active = true;
    let retry: number | undefined;
    const slow = window.setTimeout(() => setSlowStart(true), 4000);
    const deadline = Date.now() + 75000;
    // Retry only the initial menu read when the free host is waking up.
    const load = () =>
      api<Menu>(path)
        .then((m) => {
          if (!active) return;
          window.clearTimeout(slow);
          setMenu(m);
          chooseTable(
            m.table?.id ?? (m.tables.length || m.guestOnly ? "" : "pickup"),
          );
          const valid = initial.items.flatMap((l) => {
            const dish = m.items.find((i) => i.id === l.id);
            if (
              !dish?.available ||
              (dish.options.length
                ? !dish.options.includes(l.choice)
                : !!l.choice)
            )
              return [];
            return [{ ...l, price: dish.price }];
          });
          if (JSON.stringify(valid) !== JSON.stringify(initial.items)) {
            change(valid);
            notice(
              "The menu changed. We updated prices and removed unavailable choices. Please review the cart.",
            );
            go("cart");
          }
          document.title = m.restaurant.name + " · Menu";
        })
        .catch((e) => {
          if (!active) return;
          if ([502, 503, 504].includes(e.status) && Date.now() < deadline) {
            setSlowStart(true);
            retry = window.setTimeout(load, 4000);
          } else {
            window.clearTimeout(slow);
            fail(errorText(e));
          }
        });
    void load();
    return () => {
      active = false;
      window.clearTimeout(retry);
      window.clearTimeout(slow);
    };
  }, []);
  useEffect(() => {
    if (!menu) return;
    let active = true,
      loading = false;
    async function refreshAvailability() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const ids = new Set(await api<string[]>("/availability"));
        if (active)
          setMenu(
            (previous) =>
              previous && {
                ...previous,
                items: previous.items.map((item) => ({
                  ...item,
                  available: ids.has(item.id),
                })),
              },
          );
      } catch {
        // Keep the last known state during a connection interruption. Checkout checks each item again.
      } finally {
        loading = false;
      }
    }
    const timer = setInterval(refreshAvailability, 10000);
    window.addEventListener("focus", refreshAvailability);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refreshAvailability);
    };
  }, [!!menu]);
  useEffect(() => {
    if (view !== "orders" || !ids.length) return;
    let active = true,
      loading = false,
      done = false;
    async function refresh() {
      if (document.hidden || loading || done) return;
      loading = true;
      try {
        const tickets = await api<Order[]>(
          "/orders?ids=" + encodeURIComponent(ids.join(",")),
        );
        if (!active) return;
        show(tickets);
        done = tickets.every(
          (o) => o.status === "served" || o.status === "cancelled",
        );
        fail(tickets.length ? "" : "No matching orders found.");
      } catch (e) {
        if (active) fail(errorText(e));
      } finally {
        loading = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 4000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [view, ids]);
  function track(id: string) {
    const list = [id, ...ids.filter((i) => i !== id)].slice(0, 10);
    localStorage.setItem(orderKey, JSON.stringify(list));
    remember(list);
  }
  function go(v = "") {
    fail("");
    open(v);
  }
  function edit(d: Item) {
    choose(d);
    amount(1);
    annotate("");
    pick(d.options[0] || "");
    go("dish");
  }
  function change(lines: Line[]) {
    if (busy) return;
    update(lines.filter((l) => l.qty > 0));
    request.current = key();
  }
  async function submit(path: string, data: object) {
    wait(true);
    fail("");
    try {
      const res = await api("/" + path, {
        ...data,
        request_id: path === "orders" ? request.current : bookingKey.current,
      });
      if (path === "orders") {
        request.current = key();
        track(res.id);
        show([]);
        update([]);
        notice("");
        write("");
        setGuest("");
        setPhone("");
        go("orders");
      } else {
        bookingKey.current = key();
        go("booked");
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  if (!menu)
    return (
      <main className="center">
        <span role="status">
          {error ||
            (slowStart
              ? "Connecting to the restaurant. This can take a minute. Your menu will open automatically."
              : "Loading the menu…")}
        </span>
        {error && <button onClick={() => location.reload()}>Try again</button>}
      </main>
    );
  const { items, categories, restaurant: r, agent } = menu;
  const dish = items.find((item) => item.id === selectedDish?.id);
  const soldOut = cart.some(
    (line) => !items.find((item) => item.id === line.id)?.available,
  );
  const pickup = destination === "pickup";
  const chosen = menu.tables.find((t) => t.id === destination);
  const scanned = !!menu.table && menu.table.id === destination;
  const ready = pickup
    ? !!guest.trim() && /^\+?\d{7,15}$/.test(phone.replace(/[\s()-]/g, ""))
    : !!chosen && (scanned || /^\d{6}$/.test(code));
  const hero = items.find((i) => i.featured && i.available);
  const visible = items
    .filter(
      (i) =>
        (!category || category === i.category_id) &&
        (!veg || i.veg) &&
        (i.name + " " + i.description)
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => Number(a === hero) - Number(b === hero));
  const total = cart.reduce((n, l) => n + l.qty * l.price, 0),
    count = cart.reduce((n, l) => n + l.qty, 0);
  const warning = error && (
    <div role="alert" className="error">
      {error}
    </div>
  );
  const close = () => {
    if (!busy) go();
  };
  return (
    <>
      <header className="top">
        <div className="shell row">
          <div className="flex">
            <Brand name={r.name} />
            {chosen && (
              <span className="table">
                <Armchair />
                {chosen.label}
              </span>
            )}
          </div>
          <nav>
            <button
              className="current"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              <Utensils />
              Menu
            </button>
            <button onClick={() => go("orders")}>
              <ReceiptText />
              My orders
            </button>
            {!menu.guestOnly && (
              <button onClick={() => go("reserve")}>
                <CalendarDays />
                Reserve a table
              </button>
            )}
          </nav>
          <button
            className="primary bag"
            onClick={() => go("cart")}
            aria-label={"Your cart, " + count + " items"}
          >
            <ShoppingBag />
            <span>Cart</span>
            <b>{count}</b>
          </button>
        </div>
      </header>
      <main className="shell menu">
        {hero && !category && !search && !veg && (
          <section
            className={"hero " + (hero.photo === "0" ? "" : "alternate")}
          >
            {hero.photo !== "0" && <Photo photo={hero.photo} />}
            <div className="eyebrow">
              <ChefHat /> Chef’s special
            </div>
            <h1>{hero.name}</h1>
            <p>{hero.description}</p>
            <div className="flex">
              <strong>{money(hero.price)}</strong>
              <button onClick={() => edit(hero)}>
                Add to cart <Plus />
              </button>
            </div>
          </section>
        )}
        <div className="row controls">
          <h2>Our menu</h2>
          <div className="flex">
            <label className="search">
              <Search />
              <input
                placeholder="Search dishes…"
                type="search"
                aria-label="Search dishes"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            <button
              role="switch"
              aria-checked={veg}
              className="switch"
              onClick={() => filter(!veg)}
            >
              <Diet veg />
              Veg only
              <i />
            </button>
          </div>
        </div>
        <div className="categories">
          {[{ id: "", name: "All items" }, ...categories].map((cat, i) => {
            const Icon = icons[i] || Utensils;
            return (
              <button
                key={cat.id}
                aria-pressed={category === cat.id}
                onClick={() => select(cat.id)}
              >
                <Icon />
                {cat.name}
              </button>
            );
          })}
        </div>
        <section className="grid dishes">
          {visible.map((d) => (
            <article key={d.id} className="card">
              <button className="showDish" onClick={() => edit(d)}>
                <Photo photo={d.photo} />
                <div className="dishBody">
                  <h3>
                    <Diet veg={d.veg} />
                    {d.name}
                  </h3>
                  {d.featured && d !== hero && (
                    <small className="special">Chef’s special</small>
                  )}
                  <p>{d.description}</p>
                </div>
              </button>
              <div className="row dishFoot">
                <strong>{money(d.price)}</strong>
                <button
                  className="add"
                  disabled={!d.available}
                  aria-label={"Add " + d.name}
                  onClick={() => edit(d)}
                >
                  {d.available ? (
                    <>
                      Add <Plus />
                    </>
                  ) : (
                    "Sold out"
                  )}
                </button>
              </div>
            </article>
          ))}
        </section>
        {!visible.length && (
          <div className="center">
            No matching dishes.
            <button
              onClick={() => {
                find("");
                filter(false);
                select("");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <footer className="row wrap">
          <span>
            {r.address} · {r.opens.slice(0, 5)} – {r.closes.slice(0, 5)}{" "}
            {r.phone}
          </span>
          {!menu.guestOnly && (
            <a href={root + "/staff"}>Admin &amp; staff sign in</a>
          )}
        </footer>
      </main>
      {agent.chat && (
        <button
          aria-label="Chat with restaurant"
          className="assistant primary"
          onClick={() => go("chat")}
        >
          <MessageCircle />
          <span>Ask us</span>
        </button>
      )}
      {!!count && !view && (
        <button className="primary checkoutDock" onClick={() => go("cart")}>
          <ShoppingBag />
          View cart · {count}
          <b>{money(total)}</b>
          <ArrowRight />
        </button>
      )}
      {view === "chat" && (
        <Chat
          agent={agent}
          cart={cart}
          change={change}
          review={() => go("cart")}
          close={close}
        />
      )}
      {view === "dish" && dish && (
        <Modal title={dish.name} close={close}>
          <Photo photo={dish.photo} />
          <p>{dish.description}</p>
          <small>
            <Diet veg={dish.veg} /> {dish.veg ? "Vegetarian" : "Non-vegetarian"}{" "}
            ·{" "}
            {dish.allergens
              ? "Contains " + dish.allergens
              : "Ask staff about allergens"}
          </small>
          {!!dish.options.length && (
            <label>
              Choose an option
              <select value={choice} onChange={(e) => pick(e.target.value)}>
                {dish.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Special instructions
            <input
              placeholder="E.g. no onions"
              value={note}
              maxLength={300}
              onChange={(e) => annotate(e.target.value)}
            />
          </label>
          <div className="row">
            <Quantity value={qty} change={(n) => amount(Math.max(1, n))} />
            <button
              className="primary"
              disabled={!dish.available || cart.length >= 40}
              onClick={() => {
                change([
                  ...cart,
                  { id: dish.id, qty, choice, note, price: dish.price },
                ]);
                go();
              }}
            >
              {!dish.available
                ? "Sold out"
                : cart.length >= 40
                  ? "Cart full"
                  : "Add · " + money(qty * dish.price)}
            </button>
          </div>
        </Modal>
      )}
      {view === "cart" && (
        <Modal title="Your cart" close={close}>
          {basketNotice && <small role="status">{basketNotice}</small>}
          <section className="destination">
            <div className="pair">
              <button
                disabled={busy || !menu.tables.length}
                aria-pressed={!pickup}
                onClick={() => {
                  if (pickup) {
                    chooseTable(menu.table?.id ?? "");
                    setCode("");
                    fail("");
                  }
                }}
              >
                <Armchair />
                Dine in
              </button>
              {!menu.guestOnly && (
                <button
                  disabled={busy}
                  aria-pressed={pickup}
                  onClick={() => {
                    chooseTable("pickup");
                    setCode("");
                    fail("");
                  }}
                >
                  <ShoppingBag />
                  Pickup
                </button>
              )}
            </div>
            {!pickup && (
              <>
                {!menu.tables.length && (
                  <small>No tables available. Please ask a staff member.</small>
                )}
                <label>
                  Table
                  <select
                    aria-label="Dining table"
                    disabled={busy}
                    value={destination}
                    onChange={(e) => {
                      chooseTable(e.target.value);
                      setCode("");
                      fail("");
                    }}
                  >
                    <option value="">Choose your table</option>
                    {menu.tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                {scanned ? (
                  <small className="flex">
                    <ShieldCheck />
                    Verified by table QR
                  </small>
                ) : (
                  chosen && (
                    <>
                      <label>
                        Table code
                        <input
                          disabled={busy}
                          className="tableCode"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="off"
                          placeholder="6 digits"
                          value={code}
                          onChange={(e) =>
                            setCode(e.target.value.replace(/\D/g, ""))
                          }
                        />
                      </label>
                      <small>
                        Use the code at {chosen.label} or ask staff. Scanning
                        the table QR fills this in automatically.
                      </small>
                    </>
                  )
                )}
              </>
            )}
          </section>
          {!cart.length ? (
            <>
              <p>Your cart is empty.</p>
              <button className="primary" onClick={close}>
                Browse menu
              </button>
            </>
          ) : (
            <>
              {cart.map((l, i) => (
                <div key={i} className="row line">
                  <div>
                    <strong>
                      {items.find((d) => d.id === l.id)?.name ||
                        "Unavailable item"}
                    </strong>
                    {!items.find((d) => d.id === l.id)?.available && (
                      <small role="alert" className="error">
                        Sold out. Remove this dish to continue.
                      </small>
                    )}
                    <small>
                      {[l.note, money(l.price * l.qty)]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    {l.choice && (
                      <select
                        className="cartChoice"
                        disabled={busy}
                        aria-label={
                          "Option for " + items.find((d) => d.id === l.id)?.name
                        }
                        value={l.choice}
                        onChange={(e) =>
                          change(
                            cart.map((v, j) =>
                              j === i ? { ...v, choice: e.target.value } : v,
                            ),
                          )
                        }
                      >
                        {items
                          .find((d) => d.id === l.id)
                          ?.options.map((o) => (
                            <option key={o}>{o}</option>
                          ))}
                      </select>
                    )}
                  </div>
                  <div className="flex">
                    <Quantity
                      value={l.qty}
                      change={(qty) =>
                        change(
                          cart.map((v, j) => (i === j ? { ...l, qty } : v)),
                        )
                      }
                    />
                    <button
                      className="icon removeLine"
                      disabled={busy}
                      aria-label={
                        "Remove " + items.find((d) => d.id === l.id)?.name
                      }
                      onClick={() => change(cart.filter((_, j) => j !== i))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              ))}
              {pickup && (
                <>
                  <strong>Pickup at {r.name}</strong>
                  <div className="pair">
                    <label>
                      Pickup name
                      <input
                        value={guest}
                        autoComplete="name"
                        maxLength={80}
                        onChange={(e) => setGuest(e.target.value)}
                      />
                    </label>
                    <label>
                      Phone number
                      <input
                        type="tel"
                        autoComplete="tel"
                        value={phone}
                        placeholder="7–15 digits"
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </label>
                  </div>
                </>
              )}
              <label>
                Order notes
                <input
                  maxLength={300}
                  placeholder="Anything else for the kitchen?"
                  value={notes}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <h3 className="row">
                Total <span>{money(total)}</span>
              </h3>
              {warning}
              <button
                className="primary"
                disabled={busy || soldOut || !ready}
                onClick={() =>
                  submit("orders", {
                    ...(scanned
                      ? { table: menu.table!.token }
                      : !pickup
                        ? { tableId: destination, tableCode: code }
                        : {
                            fulfillment: "pickup",
                            guest,
                            phone: phone.replace(/[\s()-]/g, ""),
                          }),
                    items: cart,
                    notes,
                  })
                }
              >
                {busy
                  ? "Submitting…"
                  : "Place order · " +
                    (pickup ? "Pickup" : chosen?.label || "Select table")}
                <ArrowRight />
              </button>
              <button disabled={busy} onClick={close}>
                Add more dishes
              </button>
            </>
          )}
        </Modal>
      )}
      {view === "orders" && (
        <Modal title="My orders" close={close}>
          {warning}
          {!ids.length ? (
            <p>No orders yet on this device.</p>
          ) : !orders.length ? (
            "Checking status…"
          ) : (
            orders.map((o) => (
              <article key={o.id} className="stack line">
                <div className="row">
                  <strong>
                    #{o.number} · {o.table_label || "Pickup"}
                  </strong>
                  <span className="tag">{o.status}</span>
                </div>
                {o.status !== "cancelled" && (
                  <div className="steps">
                    {stages.map((s, i) => (
                      <span
                        className={i <= stages.indexOf(o.status) ? "done" : ""}
                        key={s}
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                )}
                {o.items.map((l, i) => (
                  <div className="row" key={i}>
                    {l.qty} × {l.name} {l.choice}
                    <span>{money(l.qty * l.price)}</span>
                  </div>
                ))}
                <strong className="row">
                  Total <span>{money(o.total)}</span>
                </strong>
              </article>
            ))
          )}
        </Modal>
      )}
      {view === "reserve" && (
        <Modal title="Reserve a table" close={close}>
          <small>
            Daily {r.opens.slice(0, 5)} – {r.closes.slice(0, 5)} · {r.timezone}{" "}
            · Half-hour slots
          </small>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const b = Object.fromEntries(new FormData(e.currentTarget));
              submit("reservations", {
                ...b,
                party: Number(b.party),
                slot: b.date + "T" + b.time,
              });
            }}
          >
            <label>
              Name
              <input required name="guest" maxLength={80} />
            </label>
            <label>
              Phone
              <input
                name="phone"
                type="tel"
                required
                placeholder="Phone with country code"
              />
            </label>
            <label>
              Guests
              <input
                type="number"
                name="party"
                min={1}
                max={r.max_party}
                required
                defaultValue={2}
              />
            </label>
            <div className="pair">
              <label>
                Date
                <input type="date" name="date" required min={r.today} />
              </label>
              <label>
                Time
                <input type="time" step={1800} name="time" required />
              </label>
            </div>
            {warning}
            <button className="primary" disabled={busy}>
              Request reservation
            </button>
          </form>
        </Modal>
      )}
      {view === "booked" && (
        <Modal title="Request received" close={close}>
          <p>
            The restaurant will review your reservation and contact you to
            confirm.
          </p>
          <button className="primary" onClick={close}>
            <Check />
            Done
          </button>
        </Modal>
      )}
    </>
  );
}
