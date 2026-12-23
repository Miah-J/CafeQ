"use client";

import { useState } from "react";
import CollectionCode from "@/components/CollectionCode";
import Loading from "@/components/Loading";
import SignOutButton from "@/components/SignOutButton";
import TopBar from "@/components/TopBar";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { STATUS_TEXT, type OrderStatus } from "@/lib/payments";
import { useUser, type Role } from "@/lib/session";
import { useSocket } from "@/lib/socket";
import styles from "./server.module.css";

type ItemStatus = "PENDING" | "COLLECTED" | "REFUNDED";

interface FoundOrder {
  orderId: string;
  referenceCode: string;
  status: OrderStatus;
  studentName: string;
  studentNumber: string;
  items: Array<{
    orderItemId: string;
    dishName: string;
    quantity: number;
    status: ItemStatus;
  }>;
}

const ALLOWED: Role[] = ["ServingStaff", "Admin"];
const CODE_LENGTH = 6;
const KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"];

/** Collecting is allowed only while an order is in one of these. */
const OPEN: OrderStatus[] = ["CONFIRMED", "PARTIALLY_COLLECTED"];

export default function ServerScreen() {
  const user = useUser(ALLOWED);
  return user ? <Counter role={user.role} /> : <Loading label="Opening the counter" />;
}

function Counter({ role }: { role: Role }) {
  const { busy, error, setError, run } = useAction();
  const [code, setCode] = useState("");
  const [order, setOrder] = useState<FoundOrder | null>(null);

  const markItem = (orderItemId: string, status: ItemStatus) =>
    setOrder((old) => {
      if (!old) return old;
      const items = old.items.map((item) =>
        item.orderItemId === orderItemId ? { ...item, status } : item,
      );
      const allDone = items.every((item) => item.status !== "PENDING");
      return { ...old, items, status: allDone ? "COLLECTED" : "PARTIALLY_COLLECTED" };
    });

  // Another counter may be handing over the same order.
  useSocket<"order:item_collected">("/server-lookup", true, (event, data) => {
    if (event !== "order:item_collected") return;
    const change = data as { orderId: string; orderItemId: string; status: ItemStatus };
    if (change.orderId === order?.orderId) markItem(change.orderItemId, change.status);
  });

  const type = (next: string) => {
    setError("");
    setCode(next.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, CODE_LENGTH));
  };

  const find = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => setOrder(await api<FoundOrder>(`/collection/lookup/${code}`)));
  };

  const collect = (orderItemId: string) =>
    void run(async () => {
      await api(`/collection/collect/${orderItemId}`, "POST");
      markItem(orderItemId, "COLLECTED");
    });

  const problem = error && (
    <p className="notice bad mb-3" role="alert">
      {error}
    </p>
  );

  return (
    <>
      <TopBar>
        <SignOutButton />
      </TopBar>
      <main className={styles.page}>
        {order ? (
          <>
            <h1 className="sr-only">Order {order.referenceCode}</h1>
            <div className={styles.found}>
              {order.studentName}
              {order.studentNumber !== "N/A" && `, ${order.studentNumber}`}
              <CollectionCode code={order.referenceCode} max="120px" />
              <span role="status">{STATUS_TEXT[order.status]}</span>
            </div>
            {problem}
            <ul>
              {order.items.map((item) => (
                <li key={item.orderItemId} className={`box ${styles.item}`}>
                  <b>
                    {item.quantity} {item.dishName}
                  </b>
                  {item.status !== "PENDING" ? (
                    <span className={item.status === "COLLECTED" ? "tag good" : "tag bg-white"}>
                      {item.status === "COLLECTED" ? "Handed over" : "Refunded"}
                    </span>
                  ) : (
                    role === "ServingStaff" &&
                    OPEN.includes(order.status) && (
                      <button
                        type="button"
                        className="go"
                        disabled={busy}
                        aria-label={`Hand over ${item.quantity} ${item.dishName}`}
                        onClick={() => collect(item.orderItemId)}
                      >
                        Hand over
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
            {role !== "ServingStaff" && OPEN.includes(order.status) && (
              <p className="mb-3 px-[6px]">Only serving staff can hand over dishes.</p>
            )}
            <button
              type="button"
              className="go quiet wide"
              onClick={() => {
                setOrder(null);
                type("");
              }}
            >
              Next order
            </button>
          </>
        ) : (
          <form className="grid gap-3" onSubmit={find}>
            <h1 className="px-[6px] text-4xl">
              <label htmlFor="code">Enter the code</label>
            </h1>
            {problem}
            <input
              id="code"
              className={`input ${styles.code}`}
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={CODE_LENGTH}
              value={code}
              onChange={(event) => type(event.target.value)}
            />
            <button
              type="submit"
              className="go wide"
              disabled={busy || code.length !== CODE_LENGTH}
            >
              {busy ? "Looking" : "Find the order"}
            </button>
            <div className={styles.keys} role="group" aria-label="Keypad">
              {KEYS.map((key) => (
                <button key={key} type="button" onClick={() => type(code + key)}>
                  {key}
                </button>
              ))}
              <button type="button" className={styles.wide} onClick={() => type("")}>
                Clear
              </button>
              <button type="button" className={styles.wide} onClick={() => type(code.slice(0, -1))}>
                Delete
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  );
}
