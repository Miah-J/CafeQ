"use client";

import { useState } from "react";
import ConfirmButton from "@/components/admin/ConfirmButton";
import Messages from "@/components/admin/Messages";
import Loading from "@/components/Loading";
import { useAction } from "@/lib/action";
import { api, download, useLoad } from "@/lib/api";
import { today } from "@/lib/dates";
import { dateTime, money, plural } from "@/lib/money";
import { STATUS_TEXT, type OrderStatus } from "@/lib/payments";
import styles from "../admin.module.css";

interface OrderRecord {
  orderId: string;
  totalAmount: number;
  status: OrderStatus;
  pointsRedeemed: number;
  paymentMethod: string;
  transactionReference: string;
  createdAt: string;
}

interface OrderPage {
  records: OrderRecord[];
  /** Orders on all pages. */
  total: number;
}

interface RefundResult {
  stats: { processedOrdersCount: number; refundedItemsCount: number; totalRefundedAmount: number };
}

const TONE: Partial<Record<OrderStatus, string>> = {
  CONFIRMED: "tag bg-white",
  PARTIALLY_COLLECTED: "tag bg-white",
  COLLECTED: "tag good",
  PENDING: "tag warn",
};

const METHODS: Record<string, string> = { CASH: "Cash", MPESA: "M-Pesa", WALLET: "Wallet" };

/** An order can be paid in two ways, and then the API joins them with a plus. */
const methodText = (methods: string) =>
  methods === "N/A"
    ? "Nothing yet"
    : methods
        .split(" + ")
        .map((method) => METHODS[method] ?? method)
        .join(" and ");

const PAGE_SIZE = 50;

const refundable = ({ status }: OrderRecord) =>
  status === "CONFIRMED" || status === "PARTIALLY_COLLECTED";

export default function Orders() {
  const [page, setPage] = useState(1);
  const { data, error: loadError, loading, reload } = useLoad<OrderPage>(
    `/analytics/records?page=${page}&pageSize=${PAGE_SIZE}`,
    5000,
  );
  const { busy, error, run } = useAction();
  const [done, setDone] = useState("");
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  const turnTo = (next: number) => {
    setPage(next);
    window.scrollTo(0, 0);
  };

  const act = (work: () => Promise<string>) => {
    setDone("");
    void run(async () => {
      setDone(await work());
      await reload();
    });
  };

  return (
    <>
      <div className={styles.bar}>
        <h1>Orders</h1>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="go quiet small"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await download("/analytics/export-csv", `cafeq-orders-${today()}.csv`);
                return "The CSV file is downloaded.";
              })
            }
          >
            Download CSV
          </button>
          <ConfirmButton
            quiet
            question="Yes, refund them all"
            disabled={busy}
            onConfirm={() =>
              act(async () => {
                const { stats } = await api<RefundResult>("/refund/trigger", "POST");
                return `${plural(stats.processedOrdersCount, "order")} refunded, ${plural(stats.refundedItemsCount, "item")}. ${money(stats.totalRefundedAmount)} went back to wallets.`;
              })
            }
          >
            Refund uncollected orders
          </ConfirmButton>
        </div>
      </div>
      <Messages done={done} errors={[error, loadError]} />
      {loading && <Loading label="Getting the orders" />}
      {data?.total === 0 && (
        <div className="empty">
          <h2>No orders yet</h2>
          <p>They show up here as soon as someone orders.</p>
        </div>
      )}
      {data && data.total > 0 && (
        <section className="box" aria-label="All orders">
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Placed</th>
                <th scope="col">Status</th>
                <th scope="col">Amount</th>
                <th scope="col">Points</th>
                <th scope="col">Paid with</th>
                <th scope="col">Reference</th>
                <th scope="col">Refund</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((order) => (
                <tr key={order.orderId}>
                  <td data-label="Order">{order.orderId.slice(0, 8)}</td>
                  <td data-label="Placed">{dateTime(order.createdAt)}</td>
                  <td data-label="Status">
                    <span className={TONE[order.status] ?? "tag bad"}>
                      {STATUS_TEXT[order.status]}
                    </span>
                  </td>
                  <td data-label="Amount">{money(order.totalAmount)}</td>
                  <td data-label="Points">{order.pointsRedeemed || "None"}</td>
                  <td data-label="Paid with">{methodText(order.paymentMethod)}</td>
                  <td data-label="Reference">
                    {order.transactionReference === "N/A" ? "None" : order.transactionReference}
                  </td>
                  <td data-label="Refund">
                    {refundable(order) ? (
                      <ConfirmButton
                        question="Yes, refund"
                        label={`order ${order.orderId.slice(0, 8)}`}
                        disabled={busy}
                        onConfirm={() =>
                          act(async () => {
                            const { stats } = await api<RefundResult>(
                              `/refund/order/${order.orderId}`,
                              "POST",
                            );
                            return `${plural(stats.refundedItemsCount, "item")} refunded. ${money(stats.totalRefundedAmount)} went back.`;
                          })
                        }
                      >
                        Refund
                      </ConfirmButton>
                    ) : (
                      "Not possible"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <nav
              className="mt-3 flex flex-wrap items-center justify-between gap-2"
              aria-label="Pages of orders"
            >
              <button
                type="button"
                className="go alt small"
                disabled={page <= 1}
                onClick={() => turnTo(page - 1)}
              >
                Newer
              </button>
              <span>
                Page {page} of {pages}, {plural(data.total, "order")}
              </span>
              <button
                type="button"
                className="go alt small"
                disabled={page >= pages}
                onClick={() => turnTo(page + 1)}
              >
                Older
              </button>
            </nav>
          )}
        </section>
      )}
    </>
  );
}
