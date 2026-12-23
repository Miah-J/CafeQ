"use client";

import { useState } from "react";
import DishPhoto from "@/components/DishPhoto";
import Field from "@/components/Field";
import Loading from "@/components/Loading";
import SignOutButton from "@/components/SignOutButton";
import TopBar from "@/components/TopBar";
import { useLoad } from "@/lib/api";
import {
  DIETARY_TAGS,
  inOrder,
  LOW_STOCK,
  soldOut,
  stockText,
  withUpdate,
  type DishUpdate,
  type Menu,
} from "@/lib/menu";
import { money } from "@/lib/money";
import { useUser, type Role, type User } from "@/lib/session";
import { useSocket } from "@/lib/socket";
import NewOrder from "./NewOrder";
import OrderResult, { type PlacedOrder } from "./OrderResult";
import styles from "./cashier.module.css";

const ALLOWED: Role[] = ["Cashier"];

export default function CashierScreen() {
  const user = useUser(ALLOWED);
  return user ? <Till user={user} /> : <Loading label="Opening the till" />;
}

function Till({ user }: { user: User }) {
  const { data: menu, error, loading, update, reload } = useLoad<Menu | null>("/menus/active", 5000);
  const [search, setSearch] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  /** Portions by dish id. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);

  useSocket<"dish:updated">("/kitchen", true, (event, data) => {
    if (event === "dish:updated") update((old) => withUpdate(old, data as DishUpdate));
  });

  const all = menu ? inOrder(menu.dishes) : [];
  const shown = all.filter(
    (dish) =>
      dish.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (tags.length === 0 || dish.dietaryTags?.some((tag) => tags.includes(tag))),
  );
  const known = DIETARY_TAGS.filter((tag) => all.some((dish) => dish.dietaryTags?.includes(tag)));

  return (
    <>
      <TopBar full>
        <span className="no-underline! max-sm:hidden!">{user.fullName}</span>
        <SignOutButton />
      </TopBar>
      <main className={styles.page}>
        <section className="grid gap-3 print:hidden" aria-label="Dishes">
          <h1 className="text-4xl">New sale</h1>
          {error && (
            <p className="notice bad" role="alert">
              {error}
            </p>
          )}
          {loading && <Loading label="Getting today's menu" />}
          {menu === null && (
            <div className="empty">
              <h2>No menu yet</h2>
              <p>An admin has to publish one before you can sell.</p>
            </div>
          )}
          {menu && (
            <>
              <Field label="Find a dish" type="search" value={search} onChange={setSearch} />
              <div className="chips" role="group" aria-label="Show only">
                {known.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="chip"
                    aria-pressed={tags.includes(tag)}
                    onClick={() =>
                      setTags(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag])
                    }
                  >
                    {tag}
                  </button>
                ))}
              </div>
              {shown.length === 0 && <p>No dish matches.</p>}
              <ul className={styles.dishes}>
                {shown.map((dish) => {
                  const count = chosen[dish.id] ?? 0;
                  const low = !soldOut(dish) && dish.liveQuantity <= LOW_STOCK;
                  return (
                    <li key={dish.id}>
                      <button
                        type="button"
                        className={`${styles.dish} ${count ? styles.chosen : ""} ${soldOut(dish) ? styles.gone : ""}`}
                        disabled={placed !== null || soldOut(dish) || count >= dish.liveQuantity}
                        onClick={() => setChosen({ ...chosen, [dish.id]: count + 1 })}
                      >
                        <DishPhoto name={dish.name} imageUrl={dish.imageUrl} sizes="64px" />
                        <span>
                          <b>{dish.name}</b>
                          {money(dish.price)}
                          <span className={low ? `block ${styles.low}` : "block"}>
                            {stockText(dish)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <aside className={`box ${styles.order}`} aria-label="Order">
          {placed ? (
            <OrderResult
              placed={placed}
              onNew={() => {
                setPlaced(null);
                setChosen({});
              }}
            />
          ) : (
            <NewOrder
              dishes={all}
              chosen={chosen}
              onChange={(id, quantity) => setChosen({ ...chosen, [id]: quantity })}
              onPlaced={(result) => {
                setPlaced(result);
                void reload();
              }}
            />
          )}
        </aside>
      </main>
    </>
  );
}
