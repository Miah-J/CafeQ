"use client";

import { useEffect, useState } from "react";
import CollectionCode from "@/components/CollectionCode";
import DishPhoto from "@/components/DishPhoto";
import Loading from "@/components/Loading";
import Sheet from "@/components/Sheet";
import SignOutButton from "@/components/SignOutButton";
import { useLoad } from "@/lib/api";
import type { DishUpdate, Menu } from "@/lib/menu";
import { useUser, type Role } from "@/lib/session";
import { useSocket } from "@/lib/socket";
import { createStore } from "@/lib/store";
import PortionsSheet, { type KitchenDish } from "./PortionsSheet";
import styles from "./kitchen.module.css";

interface Ticket {
  orderId: string;
  referenceCode: string;
  createdAt: string;
  items: Array<{ itemId: string; dishId: string; dishName: string; quantity: number }>;
}

const ALLOWED: Role[] = ["KitchenStaff", "Admin", "ServingStaff"];

/** Orders carry no collection time, so a long wait is what stands out. */
const LONG_WAIT_MINUTES = 15;

/** What this screen has ticked off. The API only knows paid and collected. */
const progress = createStore<{ done: string[]; ticked: string[] }>("cafeq-kitchen", {
  done: [],
  ticked: [],
});

const toggled = (list: string[], id: string) =>
  list.includes(id) ? list.filter((other) => other !== id) : [...list, id];

function ageText(minutes: number): string {
  if (minutes < 1) return "Just in";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export default function KitchenScreen() {
  const user = useUser(ALLOWED);
  return user ? <Kitchen role={user.role} /> : <Loading label="Opening the kitchen screen" />;
}

function Kitchen({ role }: { role: Role }) {
  const now = useNow();
  const tickets = useLoad<Ticket[]>("/kitchen/tickets", 15_000);
  const dishes = useLoad<KitchenDish[]>("/kitchen/dishes", 15_000);
  // The kitchen's own list of dishes comes without photos.
  const menu = useLoad<Menu | null>("/menus/active");
  const { done, ticked } = progress.use();
  const [sheet, setSheet] = useState<"portions" | "done" | null>(null);

  const kitchenLive = useSocket<"dish:updated">("/kitchen", true, (event, data) => {
    if (event === "dish:updated") {
      const change = data as DishUpdate;
      dishes.update((old) =>
        old.map((dish) =>
          dish.dishId === change.dishId
            ? {
                ...dish,
                preparedQuantity: change.prepared,
                confirmedOrderCount: change.confirmed,
                remaining: change.remaining,
                isSoldOut: change.soldOut,
              }
            : dish,
        ),
      );
    }
    // A paid order changes the stock, so this is also how new orders arrive.
    void tickets.reload();
  });
  const counterLive = useSocket<"order:item_collected" | "order:completed">(
    "/server-lookup",
    true,
    () => void tickets.reload(),
  );

  // The API returns dishes in no fixed order, and a button must not move away.
  const portions = [...(dishes.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const photoOf = (dishId: string) =>
    menu.data?.dishes.find((dish) => dish.id === dishId)?.imageUrl;
  const error = tickets.error ?? dishes.error;

  if (tickets.data === undefined) {
    if (!error) return <Loading label="Getting the orders" />;
    return (
      <main className="empty" role="alert">
        <h1>The orders didn&apos;t load</h1>
        <p>{error}</p>
        <button type="button" className="go" onClick={() => void tickets.reload()}>
          Try again
        </button>
      </main>
    );
  }

  const all = tickets.data.map((ticket) => ({
    ...ticket,
    items: [...ticket.items].sort((a, b) => a.dishName.localeCompare(b.dishName)),
  }));
  const open = all.filter((ticket) => !done.includes(ticket.orderId));
  const finished = all.filter((ticket) => done.includes(ticket.orderId));

  const setDone = (orderId: string) => {
    // Collected orders are forgotten here, so the list never grows for long.
    const known = all.flatMap(({ orderId: id, items }) => [
      id,
      ...items.map((item) => item.itemId),
    ]);
    progress.set({
      done: toggled(done, orderId).filter((id) => known.includes(id)),
      ticked: ticked.filter((id) => known.includes(id)),
    });
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 aria-live="polite">{open.length} to cook</h1>
        <ul className={styles.left} aria-label="Portions left">
          {portions.map((dish) => (
            <li key={dish.dishId} title={dish.name}>
              <DishPhoto
                name={dish.name}
                imageUrl={photoOf(dish.dishId)}
                sizes="58px"
                className={`${styles.thumb} ${dish.isSoldOut ? styles.none : ""}`}
              />
              <span className="sr-only">{dish.name}: </span>
              {dish.isSoldOut ? 0 : dish.remaining}
            </li>
          ))}
        </ul>
        <div className={styles.tools}>
          {!(kitchenLive && counterLive) && <span className="tag warn">Reconnecting</span>}
          {finished.length > 0 && (
            <button type="button" className="go alt small" onClick={() => setSheet("done")}>
              Done, {finished.length}
            </button>
          )}
          {role !== "ServingStaff" && (
            <button type="button" className="go alt small" onClick={() => setSheet("portions")}>
              Portions
            </button>
          )}
          <SignOutButton className="go alt small" />
        </div>
      </header>

      {error && (
        <p className="notice bad mx-[14px] mb-3" role="alert">
          {error} New orders may be missing.
        </p>
      )}

      <main className="flex flex-1 flex-col">
        {open.length === 0 && (
          <div className="empty">
            <h2>Nothing to cook</h2>
            <p>
              {dishes.data?.length === 0
                ? "There is no open menu. An admin can publish one."
                : "New orders will appear here."}
            </p>
          </div>
        )}
        <ul className={styles.jobs}>
          {open.map((ticket) => {
            const minutes = Math.floor((now - Date.parse(ticket.createdAt)) / 60_000);
            const late = minutes >= LONG_WAIT_MINUTES;
            const main = ticket.items[0];
            return (
              <li key={ticket.orderId} className={late ? `${styles.job} ${styles.late}` : styles.job}>
                <DishPhoto
                  name={main.dishName}
                  imageUrl={photoOf(main.dishId)}
                  sizes="200px"
                  eager
                  cropped
                  className={styles.photo}
                />
                <p className={styles.age}>
                  {ageText(minutes)}
                  {late && (
                    <>
                      ,<br />
                      long wait
                    </>
                  )}
                </p>
                <CollectionCode code={ticket.referenceCode} max="124px" />
                <ul className={styles.items}>
                  {ticket.items.map((item) => (
                    <li key={item.itemId}>
                      <button
                        type="button"
                        aria-pressed={ticked.includes(item.itemId)}
                        onClick={() =>
                          progress.set({ done, ticked: toggled(ticked, item.itemId) })
                        }
                      >
                        {item.quantity} {item.dishName}
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="go"
                  aria-label={`Done, order ${ticket.referenceCode}`}
                  onClick={() => setDone(ticket.orderId)}
                >
                  Done
                </button>
              </li>
            );
          })}
        </ul>
      </main>
      <p className={styles.footnote}>
        Done clears an order from this screen only. It stays open until the counter hands it over.
      </p>

      {sheet === "portions" && (
        <PortionsSheet
          dishes={portions}
          onChanged={() => void dishes.reload()}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "done" && (
        <Sheet title="Done" onClose={() => setSheet(null)}>
          <p className="px-[18px] pb-3">Cooked, and waiting to be collected.</p>
          <ul>
            {finished.map((ticket) => (
              <li key={ticket.orderId} className="box flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <b className="text-2xl">{ticket.referenceCode}</b>
                  <p>{ticket.items.map((i) => `${i.quantity} ${i.dishName}`).join(", ")}</p>
                </div>
                <button
                  type="button"
                  className="go alt small flex-none"
                  aria-label={`Bring back order ${ticket.referenceCode}`}
                  onClick={() => setDone(ticket.orderId)}
                >
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
