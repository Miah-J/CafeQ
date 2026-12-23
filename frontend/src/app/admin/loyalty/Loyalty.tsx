"use client";

import Messages from "@/components/admin/Messages";
import Stat from "@/components/admin/Stat";
import { useLoad } from "@/lib/api";
import styles from "../admin.module.css";

export default function Loyalty() {
  const { data, error } = useLoad<{
    totalPointsIssued: number;
    totalPointsRedeemed: number;
    activeAccountsCount: number;
    frozenAccountsCount: number;
    eligibleAccountsCount: number;
  }>("/loyalty/admin/stats", 5000);

  return (
    <>
      <h1>Loyalty points</h1>
      <Messages errors={[error]} />
      <ul className={styles.stats}>
        <Stat label="Points earned" value={data?.totalPointsIssued} note="By all students" />
        <Stat label="Points spent" value={data?.totalPointsRedeemed} note="1 point is KES 1 off" />
        <Stat label="Active accounts" value={data?.activeAccountsCount} note="Can earn and spend" />
        <Stat label="Frozen accounts" value={data?.frozenAccountsCount} note="Balance below zero" />
        <Stat label="Can spend now" value={data?.eligibleAccountsCount} note="50 points or more" />
      </ul>
      <section className="box">
        <h2>How points work</h2>
        <ul className="grid list-disc gap-2 pl-5">
          <li>Students earn 1 point for every KES 10 spent on dishes they collect, rounded down.</li>
          <li>They can spend from 50 points, on up to 30% of an order, 3 times a day.</li>
          <li>Points spent on a dish that is refunded are given back.</li>
          <li>An account below zero is frozen until its balance recovers.</li>
        </ul>
      </section>
    </>
  );
}
