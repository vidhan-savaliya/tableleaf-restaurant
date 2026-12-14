import { useState } from "react";
import { stages, money, type Order } from "../../packages/shared/model.ts";
export default function Queue({
  orders,
  chef,
  act,
}: {
  orders: Order[];
  chef: boolean;
  act: (task: string, data: unknown) => void;
}) {
  const [past, select] = useState(false);
  const list = orders
    .filter((o) => ["served", "cancelled"].includes(o.status) === past)
    .sort((a, b) =>
      past
        ? Number(b.number) - Number(a.number)
        : Number(a.number) - Number(b.number),
    );
  return (
    <>
      <div className="flex">
        {["Active", "History · 24h"].map((t, i) => (
          <button
            key={t}
            aria-pressed={past === !!i}
            onClick={() => select(!!i)}
          >
            {t}
          </button>
        ))}
      </div>
      {!list.length && (
        <p>
          {past
            ? "No completed orders in the last 24 hours."
            : "No active orders. New orders will appear here."}
        </p>
      )}
      <div className="grid">
        {list.map((o) => {
          const next = stages[stages.indexOf(o.status) + 1];
          return (
            <article key={o.id} className="panel stack">
              <div className="row">
                <h3>
                  #{o.number} · {o.table_label || "Pickup"}
                </h3>
                <span className="tag">{o.status}</span>
              </div>
              <small>
                {o.source === "qr" && !o.table_label
                  ? "WEB"
                  : o.source.toUpperCase()}{" "}
                · {new Date(o.created_at).toLocaleTimeString()} {o.guest}{" "}
                {o.phone}
              </small>
              {o.items.map((l, i) => (
                <div key={i} className="line">
                  <strong>
                    {l.qty} × {l.name}
                  </strong>
                  <small>
                    {[l.choice, l.note].filter(Boolean).join(" · ")}
                  </small>
                </div>
              ))}
              {o.notes && <strong>{o.notes}</strong>}
              {!chef && <b>{money(o.total)}</b>}
              {!past && (
                <div className="flex wrap">
                  {(!chef || next !== "served") && (
                    <button
                      className="primary"
                      onClick={() => act("status", { id: o.id, status: next })}
                    >
                      {
                        (
                          {
                            accepted: "Accept",
                            preparing: "Start preparing",
                            ready: "Mark ready",
                            served: "Mark served",
                          } as Record<string, string>
                        )[next]
                      }
                    </button>
                  )}
                  {!chef && (
                    <button
                      onClick={() => {
                        if (confirm("Cancel order #" + o.number + "?"))
                          act("status", { id: o.id, status: "cancelled" });
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
