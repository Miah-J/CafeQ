"use client";

import Link from "next/link";
import { useState } from "react";
import DishPhoto, { hasPhoto } from "@/components/DishPhoto";
import Loading from "@/components/Loading";
import Quantity from "@/components/Quantity";
import TopBar from "@/components/TopBar";
import { useLoad } from "@/lib/api";
import { cart, countOf, setQuantity, totalOf } from "@/lib/cart";
import { DEMO } from "@/lib/demo";
import {
  dayText,
  DIETARY_TAGS,
  inOrder,
  LOW_STOCK,
  soldOut,
  stockText,
  withUpdate,
  type Dish,
  type DishUpdate,
  type Menu,
} from "@/lib/menu";
import { money, plural } from "@/lib/money";
import { homeOf, useSession } from "@/lib/session";
import { useSocket } from "@/lib/socket";
import AccountSheet from "./AccountSheet";
import FilterSheet, { NO_FILTER, type Filter } from "./FilterSheet";
import styles from "./menu.module.css";

function matching(dishes: Dish[], tags: string[], { sort, min, max }: Filter): Dish[] {
  const list = dishes.filter((dish) => {
    const price = Number(dish.price);
    return (
      (tags.length === 0 || dish.dietaryTags?.some((tag) => tags.includes(tag))) &&
      (min === "" || price >= Number(min)) &&
      (max === "" || price <= Number(max))
    );
  });
  if (sort === "cheapest") return list.sort((a, b) => Number(a.price) - Number(b.price));
  if (sort === "dearest") return list.sort((a, b) => Number(b.price) - Number(a.price));
  if (sort === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

export default function MenuScreen() {
  const user = useSession()?.user;
  const { data: menu, error, loading, reload, update } = useLoad<Menu | null>("/menus/active", 5000);
  const { items } = cart.use();
  const [tags, setTags] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [sheet, setSheet] = useState<"account" | "filter" | null>(null);

  useSocket<"dish:updated">("/kitchen", user !== undefined, (event, data) => {
    if (event === "dish:updated") update((old) => withUpdate(old, data as DishUpdate));
  });

  // The large dish is picked once, so it doesn't jump when something sells out.
  const [feature, setFeature] = useState<{ menuId: string; dishId?: string } | null>(null);
  if (menu && feature?.menuId !== menu.id) {
    const available = inOrder(menu.dishes).filter((dish) => !soldOut(dish));
    setFeature({ menuId: menu.id, dishId: (available.find(hasPhoto) ?? available[0])?.id });
  }

  const dishes = menu ? matching(inOrder(menu.dishes), tags, filter) : [];
  const big = filter.sort === "menu" && dishes.find((dish) => dish.id === feature?.dishId);
  const rows = big ? [big, ...dishes.filter((dish) => dish !== big)] : dishes;
  const known = DIETARY_TAGS.filter((tag) => menu?.dishes.some((d) => d.dietaryTags?.includes(tag)));
  const filtered = filter !== NO_FILTER;
  const count = countOf(items);

  return (
    <>
      <TopBar>
        {!user && <Link href="/login">{DEMO ? "Try the demo" : "Sign in"}</Link>}
        {user && user.role !== "Student" && <Link href={homeOf(user.role)}>Your screen</Link>}
        {user && <Link href="/ticket">Your ticket</Link>}
        {user && (
          <button type="button" onClick={() => setSheet("account")}>
            Account
          </button>
        )}
      </TopBar>

      <main className="wrap">
        {loading && <Loading label="Getting today's menu" />}

        {menu === undefined && error && (
          <div className="empty" role="alert">
            <h1>The menu didn&apos;t load</h1>
            <p>{error}</p>
            <button type="button" className="go" onClick={() => void reload()}>
              Try again
            </button>
          </div>
        )}

        {menu === null && (
          <div className="empty">
            <h1>No menu yet</h1>
            <p>The kitchen hasn&apos;t opened a menu for ordering. It will show up here by itself.</p>
          </div>
        )}

        {menu && (
          <>
            <div className="head">
              <h1>{dayText(menu.publishDate, { weekday: "long" })} lunch</h1>
              <p>{dayText(menu.publishDate, { day: "numeric", month: "long" })}, live portions</p>
            </div>
            {error && (
              <p className="notice bad mx-3 mb-3" role="alert">
                {error} The portions below may be out of date.
              </p>
            )}
            <div className={`chips ${styles.tools}`} role="group" aria-label="Show only">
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
              <button
                type="button"
                className="chip"
                aria-pressed={filtered}
                onClick={() => setSheet("filter")}
              >
                Sort and price
              </button>
            </div>

            {rows.length === 0 && (
              <div className="empty">
                <h2>{menu.dishes.length ? "Nothing matches" : "No dishes yet"}</h2>
                {menu.dishes.length > 0 && (
                  <button
                    type="button"
                    className="go"
                    onClick={() => {
                      setTags([]);
                      setFilter(NO_FILTER);
                    }}
                  >
                    Show every dish
                  </button>
                )}
              </div>
            )}

            <ul className={styles.menu}>
              {rows.map((dish) => {
                const isBig = dish === big;
                const gone = soldOut(dish);
                const low = !gone && dish.liveQuantity <= LOW_STOCK;
                const chosen = items.find((item) => item.id === dish.id)?.quantity ?? 0;
                return (
                  <li
                    key={dish.id}
                    className={`${styles.dish} ${isBig ? styles.big : ""} ${gone ? styles.gone : ""}`}
                  >
                    <DishPhoto
                      name={dish.name}
                      imageUrl={dish.imageUrl}
                      sizes={isBig ? "(max-width: 899px) 330px, 570px" : "134px"}
                      eager={isBig}
                      className={styles.photo}
                    />
                    <div className={styles.text}>
                      <h2>{dish.name}</h2>
                      <p className={styles.price}>{money(dish.price)}</p>
                      <p className={low ? `${styles.note} ${styles.low}` : styles.note}>
                        {stockText(dish)}
                      </p>
                      {dish.dietaryTags && dish.dietaryTags.length > 0 && (
                        <p className={styles.note}>{dish.dietaryTags.join(", ")}</p>
                      )}
                    </div>
                    {(!gone || chosen > 0) && (
                      <div className={styles.add}>
                        <Quantity
                          name={dish.name}
                          value={chosen}
                          max={gone ? 0 : dish.liveQuantity}
                          onChange={(quantity) => setQuantity(dish, quantity)}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </main>

      {count > 0 && (
        <div className="dock" role="region" aria-label="Your order">
          <Link className="go" href="/order">
            <span>{plural(count, "dish", "dishes")}</span>
            <span>{money(totalOf(items))}</span>
          </Link>
        </div>
      )}

      {sheet === "account" && user && <AccountSheet user={user} onClose={() => setSheet(null)} />}
      {sheet === "filter" && (
        <FilterSheet filter={filter} onChange={setFilter} onClose={() => setSheet(null)} />
      )}
    </>
  );
}
