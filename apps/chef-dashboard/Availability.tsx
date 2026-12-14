import { useState } from "react";
import { Photo } from "../ui.tsx";
import type { Item } from "../../packages/shared/model.ts";

type Dish = Pick<Item, "id" | "name" | "available" | "photo">;

export default function Availability({
  items,
  busy,
  change,
}: {
  items: Dish[];
  busy: boolean;
  change: (id: string, available: boolean) => void;
}) {
  const [search, find] = useState(""),
    [onlySoldOut, filter] = useState(false);
  const visible = items.filter(
    (item) =>
      (!onlySoldOut || !item.available) &&
      item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <p>
        Mark a dish sold out to stop new orders for it. Current kitchen tickets
        stay in the queue.
      </p>
      <div className="row wrap stockFilters">
        <input
          type="search"
          aria-label="Search dishes"
          placeholder="Search dishes"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <button aria-pressed={onlySoldOut} onClick={() => filter(!onlySoldOut)}>
          Sold out only · {items.filter((item) => !item.available).length}
        </button>
      </div>
      {!visible.length && (
        <p>
          {items.length
            ? "No matching dishes."
            : "The restaurant owner hasn’t added any dishes yet."}
        </p>
      )}
      <div className="grid">
        {visible.map((item) => (
          <article key={item.id} className="panel stack">
            <div className="flex thumb">
              <Photo photo={item.photo} />
              <div>
                <h3>{item.name}</h3>
                <small>{item.available ? "Available" : "Sold out"}</small>
              </div>
            </div>
            <button
              disabled={busy}
              className={item.available ? "danger" : "primary"}
              aria-label={
                (item.available ? "Mark sold out" : "Make available") +
                " · " +
                item.name
              }
              onClick={() => change(item.id, !item.available)}
            >
              {item.available ? "Mark sold out" : "Make available"}
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
