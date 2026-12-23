"use client";

import Messages from "@/components/admin/Messages";
import Stat from "@/components/admin/Stat";
import { useLoad } from "@/lib/api";
import { money } from "@/lib/money";
import styles from "./admin.module.css";

interface LowDish {
  dishId: string;
  name: string;
  preparedQuantity: number;
  remainingQuantity: number;
  isSoldOut: boolean;
}

const EVERY = 5000;

export default function Overview() {
  const revenue = useLoad<{ totalRevenue: number }>("/analytics/revenue", EVERY);
  const orders = useLoad<{
    totalPlaced: number;
    totalCollected: number;
    collectionRate: number;
  }>("/analytics/orders", EVERY);
  const low = useLoad<{ alerts: LowDish[] }>("/analytics/low-stock", EVERY);

  return (
    <>
      <h1>Overview</h1>
      <Messages errors={[revenue.error, orders.error, low.error]} />
      <ul className={styles.stats}>
        <Stat
          label="Revenue"
          value={revenue.data && money(revenue.data.totalRevenue)}
          note="Paid, less refunds"
        />
        <Stat label="Orders" value={orders.data?.totalPlaced} note="Every order placed" />
        <Stat label="Collected" value={orders.data?.totalCollected} note="Handed over in full" />
        <Stat
          label="Collection rate"
          value={orders.data && `${orders.data.collectionRate}%`}
          note="Collected out of all placed"
        />
      </ul>
      <section className="box">
        <h2>Running low today</h2>
        {low.data?.alerts.length === 0 && <p>Every dish on today&apos;s menu has enough left.</p>}
        <ul className={styles.rows}>
          {low.data?.alerts.map((dish) => (
            <li key={dish.dishId}>
              <b>{dish.name}</b>
              <span className="flex items-center gap-3">
                {dish.remainingQuantity} of {dish.preparedQuantity} left
                <span className={dish.isSoldOut ? "tag bad" : "tag warn"}>
                  {dish.isSoldOut ? "Sold out" : "Low"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
