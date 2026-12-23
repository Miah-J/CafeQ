"use client";

import { useState } from "react";
import BarList, { type Slice } from "@/components/admin/BarList";
import BusyHours, { type HourCount } from "@/components/admin/BusyHours";
import ChartBox from "@/components/admin/ChartBox";
import Columns from "@/components/admin/Columns";
import Messages from "@/components/admin/Messages";
import Stat from "@/components/admin/Stat";
import Field from "@/components/Field";
import Loading from "@/components/Loading";
import { useAction } from "@/lib/action";
import { download, useLoad } from "@/lib/api";
import { dayOf, daysAgo, endOf, shortDay, startOf, today } from "@/lib/dates";
import { money } from "@/lib/money";
import styles from "../admin.module.css";
import CalendarEvents, { EVENT_COLORS, type CalendarEvent } from "./CalendarEvents";

interface DishSales {
  name: string;
  quantitySold: number;
}

interface Dashboard {
  kpi: {
    todayRevenue: number;
    todayOrders: number;
    activeUsers24h: number;
    mpesaSuccessRate: number;
  };
  overview: Array<{ period: string; orderCount: number; revenue: number }>;
  hourly: HourCount[];
  menu: { topDishes: DishSales[]; bottomDishes: DishSales[]; categoryShare: Slice[] };
  payment: { mpesaSplit: Slice[]; failureReasons: Slice[]; avgConfirmationTimeSeconds: number };
  fulfillment: {
    pickupRate: Slice[];
    waitTimeTrend: Array<{ date: string; avgWaitTime: number }>;
  };
  behavior: { userSplit: Slice[]; funnel: Array<{ stage: string; value: number }> };
  inventory: Array<{ date: string; prepared: number; sold: number }>;
}

const RANGES = { "0": "Today", "6": "Last 7 days", "29": "Last 30 days" };
const STEPS = { daily: "By day", weekly: "By week", monthly: "By month" };

/** What the API calls these groups, in plainer words. */
const PLAIN: Record<string, string> = {
  COMPLETED: "Paid",
  FAILED: "Failed",
  PENDING: "Waiting",
  "Picked Up": "Collected",
  "Pending Pickup": "Not collected yet",
  "No-Show": "Refunded, not collected",
  "New Users": "New",
  "Returning Users": "Came back",
};

const plain = (slices: Slice[]) =>
  slices.map((slice) => ({ ...slice, name: PLAIN[slice.name] ?? slice.name }));

const sales = (dishes: DishSales[]) =>
  dishes.map(({ name, quantitySold }) => ({ name, value: quantitySold }));

const periodDay = (period: string) => shortDay(dayOf(period));

export default function Analytics() {
  const [choice, setChoice] = useState("6");
  const [range, setRange] = useState(() => ({ from: daysAgo(6), to: today() }));
  const [step, setStep] = useState("daily");
  const [done, setDone] = useState("");
  const { busy, error, run } = useAction();

  const valid = Boolean(range.from && range.to && range.from <= range.to);
  const query = valid ? `startDate=${startOf(range.from)}&endDate=${endOf(range.to)}` : "";
  const { data, error: loadError, reload } = useLoad<Dashboard>(
    valid ? `/analytics/dashboard?${query}&granularity=${step}` : null,
  );
  const events = useLoad<CalendarEvent[]>("/analytics/academic-events");

  const spans = (events.data ?? []).flatMap((event) => {
    const inside = (data?.overview ?? []).filter(({ period }) => {
      const day = dayOf(period);
      return day >= event.startDate && day <= event.endDate;
    });
    if (inside.length === 0) return [];
    return [
      {
        from: inside[0].period,
        to: inside[inside.length - 1].period,
        color: EVENT_COLORS[event.eventType],
      },
    ];
  });

  return (
    <>
      <div className={styles.bar}>
        <h1>Analytics</h1>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="go quiet small"
            disabled={busy}
            onClick={() => void run(reload)}
          >
            Refresh
          </button>
          <button
            type="button"
            className="go quiet small"
            disabled={busy || !valid}
            onClick={() =>
              void run(async () => {
                await download(
                  `/analytics/export-csv?${query}`,
                  `cafeq-orders-${range.from}-to-${range.to}.csv`,
                );
                setDone("The CSV file is downloaded.");
              })
            }
          >
            Download CSV
          </button>
        </div>
      </div>

      <ul className={styles.stats}>
        <Stat
          label="Revenue today"
          value={data && money(data.kpi.todayRevenue)}
          note="Paid, less refunds"
        />
        <Stat label="Orders today" value={data?.kpi.todayOrders} note="Every order placed" />
        <Stat
          label="Customers"
          value={data?.kpi.activeUsers24h}
          note="Ordered in the last 24 hours"
        />
        <Stat
          label="M-Pesa success today"
          value={data && `${data.kpi.mpesaSuccessRate}%`}
          note="Of payments that finished"
        />
      </ul>

      <div className={styles.bar}>
        <div className="chips" role="group" aria-label="Period">
          {Object.entries(RANGES).map(([days, name]) => (
            <button
              key={days}
              type="button"
              className="chip"
              aria-pressed={choice === days}
              onClick={() => {
                setChoice(days);
                setRange({ from: daysAgo(Number(days)), to: today() });
              }}
            >
              {name}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            aria-pressed={choice === "custom"}
            onClick={() => setChoice("custom")}
          >
            Other dates
          </button>
        </div>
        <div className="chips" role="group" aria-label="Group by">
          {Object.entries(STEPS).map(([value, name]) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={step === value}
              onClick={() => setStep(value)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {choice === "custom" && (
        <div className="pair max-w-[520px]">
          <Field
            label="From"
            type="date"
            value={range.from}
            onChange={(from) => setRange({ ...range, from })}
          />
          <Field
            label="To"
            type="date"
            value={range.to}
            onChange={(to) => setRange({ ...range, to })}
          />
        </div>
      )}
      <Messages
        done={done}
        errors={[
          error,
          loadError,
          events.error,
          valid ? undefined : "Pick a first day that comes before the last day.",
        ]}
      />
      {!data && !loadError && valid && <Loading label="Adding up the numbers" />}

      {data && (
        <>
          <div className={styles.two}>
            <ChartBox title="Revenue" note="In KES, less refunds" empty={!data.overview.length}>
              <Columns
                rows={data.overview}
                x="period"
                label={periodDay}
                series={[{ key: "revenue", name: "Revenue" }]}
                format={money}
              />
            </ChartBox>
            <ChartBox
              title="Orders"
              note="Exam weeks are shaded yellow and semester breaks grey"
              empty={!data.overview.length}
            >
              <Columns
                rows={data.overview}
                x="period"
                label={periodDay}
                series={[{ key: "orderCount", name: "Orders" }]}
                spans={spans}
              />
            </ChartBox>
            <ChartBox title="Best sellers" note="Portions sold" empty={!data.menu.topDishes.length}>
              <BarList rows={sales(data.menu.topDishes)} />
            </ChartBox>
            <ChartBox
              title="Slowest sellers"
              note="Portions sold"
              empty={!data.menu.bottomDishes.length}
            >
              <BarList rows={sales(data.menu.bottomDishes)} />
            </ChartBox>
            <ChartBox title="Busy hours" note="Orders by weekday and hour" empty={!data.hourly.length}>
              <BusyHours counts={data.hourly} />
            </ChartBox>
            <div className="grid content-start gap-[14px]">
              <ChartBox
                title="Revenue by category"
                note="Dishes sold, without refunded ones"
                empty={!data.menu.categoryShare.length}
              >
                <BarList rows={data.menu.categoryShare} share format={money} />
              </ChartBox>
              <ChartBox
                title="From order to collection"
                note="Orders that reached each step"
                empty={data.behavior.funnel.every((step) => step.value === 0)}
              >
                <BarList
                  rows={data.behavior.funnel.map(({ stage, value }) => ({ name: stage, value }))}
                />
              </ChartBox>
            </div>
            <ChartBox
              title="M-Pesa payments"
              note={`From order to payment takes ${data.payment.avgConfirmationTimeSeconds} seconds on average, all ways of paying`}
              empty={!data.payment.mpesaSplit.length}
            >
              <BarList rows={plain(data.payment.mpesaSplit)} share />
            </ChartBox>
            <ChartBox
              title="Why M-Pesa payments failed"
              note="Reasons given by M-Pesa"
              empty={!data.payment.failureReasons.length}
            >
              <BarList rows={data.payment.failureReasons} />
            </ChartBox>
            <ChartBox
              title="Collection"
              note="What happened to paid orders"
              empty={!data.fulfillment.pickupRate.length}
            >
              <BarList rows={plain(data.fulfillment.pickupRate)} share />
            </ChartBox>
            <ChartBox
              title="Customers"
              note="New means their first order was in this period"
              empty={data.behavior.userSplit.every((group) => group.value === 0)}
            >
              <BarList rows={plain(data.behavior.userSplit)} share />
            </ChartBox>
            <ChartBox
              title="Time to collection"
              note="Average minutes from order to handover"
              empty={!data.fulfillment.waitTimeTrend.length}
            >
              <Columns
                rows={data.fulfillment.waitTimeTrend}
                x="date"
                label={shortDay}
                series={[{ key: "avgWaitTime", name: "Minutes" }]}
              />
            </ChartBox>
            <ChartBox
              title="Made and sold"
              note="Portions on each menu day, to spot waste"
              empty={!data.inventory.length}
            >
              <Columns
                rows={data.inventory}
                x="date"
                label={shortDay}
                series={[
                  { key: "prepared", name: "Made" },
                  { key: "sold", name: "Sold" },
                ]}
              />
            </ChartBox>
          </div>
        </>
      )}
      <CalendarEvents events={events.data} onChange={events.reload} />
    </>
  );
}
