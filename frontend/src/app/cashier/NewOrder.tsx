"use client";

import { useState } from "react";
import Field from "@/components/Field";
import Quantity from "@/components/Quantity";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import type { Dish } from "@/lib/menu";
import { money } from "@/lib/money";
import type { PlacedOrder } from "./OrderResult";
import styles from "./cashier.module.css";

type Method = PlacedOrder["method"];

type Student = { found: false } | { found: true; fullName: string; studentNumber: string };

export default function NewOrder({
  dishes,
  chosen,
  onChange,
  onPlaced,
}: {
  dishes: Dish[];
  chosen: Record<string, number>;
  onChange: (dishId: string, quantity: number) => void;
  onPlaced: (placed: PlacedOrder) => void;
}) {
  const lookup = useAction();
  const { busy, error, run } = useAction();
  const [number, setNumber] = useState("");
  const [student, setStudent] = useState<Student | null>(null);
  const [method, setMethod] = useState<Method>("CASH");

  const lines = dishes.filter((dish) => chosen[dish.id]);
  const total = lines.reduce((sum, dish) => sum + Number(dish.price) * chosen[dish.id], 0);
  const needsStudent = method === "MPESA" && !student?.found;

  const check = (event: React.FormEvent) => {
    event.preventDefault();
    void lookup.run(async () =>
      setStudent(await api<Student>(`/orders/student/${encodeURIComponent(number.trim())}`)),
    );
  };

  const place = () =>
    void run(async () => {
      const result = await api<Omit<PlacedOrder, "method">>("/orders/cashier", "POST", {
        paymentMethod: method,
        items: lines.map(({ id }) => ({ dishId: id, quantity: chosen[id] })),
        ...(student?.found && { studentNumber: student.studentNumber }),
      });
      onPlaced({ ...result, method });
    });

  return (
    <>
      <h2>Order</h2>
      {lines.length === 0 ? (
        <p>Tap a dish to add it.</p>
      ) : (
        <ul className={styles.lines}>
          {lines.map((dish) => (
            <li key={dish.id}>
              <span>
                <b className="block">{dish.name}</b>
                {money(Number(dish.price) * chosen[dish.id])}
              </span>
              <Quantity
                name={dish.name}
                value={chosen[dish.id]}
                max={dish.liveQuantity}
                onChange={(quantity) => onChange(dish.id, quantity)}
              />
            </li>
          ))}
        </ul>
      )}

      <form className="grid gap-3" onSubmit={check}>
        <div className="flex items-end gap-2">
          <Field
            className="min-w-0 flex-1"
            label="Student number, if they have one"
            autoComplete="off"
            required
            value={number}
            onChange={(value) => {
              setNumber(value);
              setStudent(null);
            }}
          />
          <button type="submit" className="go alt small min-h-[52px]!" disabled={lookup.busy}>
            Check
          </button>
        </div>
        {lookup.error && (
          <p className="notice bad" role="alert">
            {lookup.error}
          </p>
        )}
        {student && (
          <p className={student.found ? "notice good" : "notice bad"} role="status">
            {student.found
              ? `${student.fullName}, ${student.studentNumber}`
              : "No student has that number. You can still sell for cash."}
          </p>
        )}
      </form>

      <div>
        <p className="label mb-2" id="method">
          Payment
        </p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="method">
          {(["CASH", "MPESA"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="chip min-h-[56px]!"
              aria-pressed={method === option}
              onClick={() => setMethod(option)}
            >
              {option === "CASH" ? "Cash" : "M-Pesa"}
            </button>
          ))}
        </div>
        {needsStudent && (
          <p className="hint mt-2">
            Check a student number first. The M-Pesa request goes to that student&apos;s phone.
          </p>
        )}
      </div>

      {error && (
        <p className="notice bad" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="go wide justify-between!"
        disabled={busy || lines.length === 0 || needsStudent}
        onClick={place}
      >
        <span>
          {busy ? "Placing the order" : method === "CASH" ? "Cash received" : "Ask for M-Pesa"}
        </span>
        <span>{money(total)}</span>
      </button>
    </>
  );
}
