"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import CollectionCode from "@/components/CollectionCode";
import DishPhoto from "@/components/DishPhoto";
import Loading from "@/components/Loading";
import TopBar from "@/components/TopBar";
import { useLoad } from "@/lib/api";
import { cart, emptyCart } from "@/lib/cart";
import type { Menu } from "@/lib/menu";
import { DEMO } from "@/lib/demo";
import { dateTime, money } from "@/lib/money";
import {
  PAID,
  PATIENCE,
  type Order,
  type OrderStatus,
  type PaymentRecord,
  type PaymentStatus,
} from "@/lib/payments";
import { useUser } from "@/lib/session";
import styles from "./ticket.module.css";

/** How often to ask again, by order status. Any other status is final. */
const EVERY: Partial<Record<OrderStatus, number>> = {
  PENDING: 2000,
  CONFIRMED: 5000,
  PARTIALLY_COLLECTED: 5000,
};

const ITEM_TEXT = { PENDING: "", COLLECTED: "Collected", REFUNDED: "Refunded" };

interface Message {
  title: string;
  text: string;
  bad?: boolean;
}

function messageFor(order: Order, payment: PaymentStatus | undefined, slow: boolean): Message {
  const { status, items } = order;
  switch (status) {
    case "PENDING":
      if (!payment) {
        return {
          title: "Not paid yet",
          text: "The kitchen starts when it's paid. An unpaid order is dropped after a few minutes.",
        };
      }
      return slow
        ? {
            title: "Still waiting",
            text: "M-Pesa hasn't answered yet. This page keeps checking, so there's no need to pay again.",
          }
        : DEMO
          ? { title: "Paying", text: "The demo approves the payment for you in a few seconds." }
          : { title: "Approve it on your phone", text: "Enter your M-Pesa PIN when it asks." };
    case "CONFIRMED":
      return { title: "Paid", text: "The kitchen has your order." };
    case "PARTIALLY_COLLECTED": {
      const left = items.filter((item) => item.status === "PENDING").length;
      return {
        title: "Partly collected",
        text: `Show the same code for the other ${left === 1 ? "dish" : `${left} dishes`}.`,
      };
    }
    case "COLLECTED":
      return { title: "Collected", text: "Enjoy your lunch." };
    case "FAILED":
      return {
        title: "Payment didn't go through",
        text: "It was cancelled or declined, so the order was dropped. Anything taken from your wallet is back there.",
        bad: true,
      };
    case "EXPIRED":
      return {
        title: "This order expired",
        text:
          payment?.status === "COMPLETED"
            ? "The payment arrived too late. The money is in your wallet."
            : "It wasn't paid in time. If you did pay, the money goes to your wallet.",
        bad: true,
      };
    case "REFUNDED":
      return { title: "Refunded", text: "It wasn't collected, so the money is in your wallet." };
    case "PARTIALLY_REFUNDED":
      return {
        title: "Partly refunded",
        text: "The money for what you didn't collect is in your wallet.",
      };
  }
}

export default function TicketScreen() {
  const user = useUser();
  const chosen = useSearchParams().get("order");
  // Without an order in the address, this is the ticket of the latest one.
  const history = useLoad<PaymentRecord[]>(user && !chosen ? "/payments/history" : null);
  const id = chosen ?? history.data?.find((payment) => payment.orderId)?.orderId ?? null;

  if (!user || (!id && history.loading)) return <Loading label="Opening your ticket" />;
  if (id) return <Ticket key={id} id={id} />;
  return (
    <Problem
      title={history.error ? "Your ticket didn't load" : "No ticket yet"}
      text={history.error ?? "Order something and your collection code will be here."}
    />
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.page}>
      <TopBar />
      <main className="empty">
        <h1>{title}</h1>
        <p>{text}</p>
        <Link className="go" href="/menu">
          See the menu
        </Link>
      </main>
    </div>
  );
}

function Ticket({ id }: { id: string }) {
  const [every, setEvery] = useState<number | undefined>(2000);
  const [slow, setSlow] = useState(false);
  const loaded = useLoad<Order>(`/orders/${id}`, every);
  const payment = useLoad<PaymentStatus>(`/payments/status/${id}`, every);
  const menu = useLoad<Menu | null>("/menus/active");
  const { items: chosen, orderId } = cart.use();

  // Asking about the payment can settle the order, so its answer may be newer.
  const newest =
    loaded.data?.status === "PENDING" ? payment.data?.orderStatus : loaded.data?.status;
  const status = newest ?? loaded.data?.status;
  const next = status ? EVERY[status] : 2000;
  if (next !== every) setEvery(next);

  useEffect(() => {
    const timer = setTimeout(setSlow, PATIENCE, true);
    return () => clearTimeout(timer);
  }, []);

  const paid = status !== undefined && PAID.includes(status);
  useEffect(() => {
    if (paid && cart.get().orderId === id) cart.set(emptyCart);
  }, [paid, id]);

  if (!loaded.data || !status || (payment.loading && !payment.missing)) {
    if (loaded.error) {
      return (
        <Problem
          title={loaded.missing ? "We can't find that order" : "Your ticket didn't load"}
          text={loaded.missing ? "It may belong to another account." : loaded.error}
        />
      );
    }
    return <Loading label="Opening your ticket" />;
  }

  // The API returns items in no fixed order, and rows must not jump about.
  const items = [...loaded.data.items].sort((a, b) => a.id.localeCompare(b.id));
  const order = { ...loaded.data, status, items };
  const dishOf = (dishId: string) =>
    menu.data?.dishes.find((dish) => dish.id === dishId) ??
    chosen.find((item) => item.id === dishId);
  const nameOf = (dishId: string) =>
    dishOf(dishId)?.name ?? (menu.loading ? "..." : "Dish from an earlier menu");
  const main = order.items[0];
  const code = payment.data?.referenceCode;
  const message = messageFor(order, payment.data, slow);
  const pending = status === "PENDING";
  const inCart = orderId === id && chosen.length > 0;
  const lost = loaded.error ?? (payment.missing ? undefined : payment.error);

  return (
    <div className={status === "COLLECTED" ? `${styles.page} ${styles.collected}` : styles.page}>
      <div className={styles.wrap}>
        <TopBar>
          <Link href="/menu">Menu</Link>
        </TopBar>
        <main>
          <div className={styles.photo}>
            <DishPhoto
              name={main ? nameOf(main.dishId) : "CafeQ"}
              imageUrl={main && dishOf(main.dishId)?.imageUrl}
              sizes="460px"
              eager
              cropped
            />
          </div>

          {code && paid && (
            <div className={styles.code}>
              Your code
              <CollectionCode code={code} />
              {status === "COLLECTED" ? "Used" : "Show it at the counter"}
            </div>
          )}

          <div className={styles.now} role="status">
            {pending && payment.data && <span className="spinner" />}
            <h1>{message.title}</h1>
            <p>{message.text}</p>
          </div>

          {(paid || pending) && (
            <ol className={styles.steps} aria-label="Progress">
              <li aria-current={pending ? "step" : undefined}>Ordered</li>
              <li aria-current={paid && status !== "COLLECTED" ? "step" : undefined}>Paid</li>
              <li aria-current={status === "COLLECTED" ? "step" : undefined}>Collected</li>
            </ol>
          )}
          {!paid && !pending && <div className="h-5" />}

          {lost && (
            <p className="notice bad mx-3 mb-3" role="alert">
              {lost} We&apos;ll keep trying.
            </p>
          )}

          <div className="box">
            <ul className="sum">
              {order.items.map((item) => (
                <li key={item.id}>
                  <span>
                    {item.quantity} {nameOf(item.dishId)}
                    {ITEM_TEXT[item.status] && status !== "COLLECTED" && (
                      <span className="tag ml-2">{ITEM_TEXT[item.status]}</span>
                    )}
                  </span>
                  <span>{money(Number(item.unitPrice) * item.quantity)}</span>
                </li>
              ))}
              {order.pointsRedeemed > 0 && (
                <li>
                  <span>Points</span>
                  <span>-{money(order.pointsRedeemed)}</span>
                </li>
              )}
              <li className="total">
                <span>{paid ? "Paid" : "Total"}</span>
                <span>{money(order.totalAmount)}</span>
              </li>
            </ul>
            <p className="hint mt-2">
              {dateTime(order.createdAt)}
              {paid && payment.data?.transactionReference && (
                <>
                  , payment{" "}
                  <span className="whitespace-nowrap">{payment.data.transactionReference}</span>
                </>
              )}
            </p>
          </div>

          <div className={styles.actions}>
            {pending && !payment.data && inCart && (
              <Link className="go wide" href="/order">
                Pay now
              </Link>
            )}
            {message.bad && (
              <Link
                className="go wide"
                href={inCart ? "/order" : "/menu"}
                // The dropped order holds no portions, so stock counts again.
                onClick={() => inCart && cart.set({ ...cart.get(), orderId: null })}
              >
                {inCart ? "Try again" : "See the menu"}
              </Link>
            )}
            {(status === "COLLECTED" || status.endsWith("REFUNDED")) && (
              <Link className="go wide" href="/menu">
                Order again
              </Link>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
