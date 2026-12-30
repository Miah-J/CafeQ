"use client";

import { useEffect, useState } from "react";
import CollectionCode from "@/components/CollectionCode";
import { useLoad } from "@/lib/api";
import { DEMO } from "@/lib/demo";
import { money } from "@/lib/money";
import { PATIENCE, type PaymentStatus } from "@/lib/payments";
import styles from "./cashier.module.css";

export interface PlacedOrder {
  order: { id: string; totalAmount: number | string };
  referenceCode?: string;
  paymentStatus: "SUCCESS" | "PENDING";
  method: "CASH" | "MPESA";
}

export default function OrderResult({
  placed,
  onNew,
}: {
  placed: PlacedOrder;
  onNew: () => void;
}) {
  const { order, method, paymentStatus } = placed;
  const [settled, setSettled] = useState(paymentStatus === "SUCCESS");
  const [slow, setSlow] = useState(false);
  const [copied, setCopied] = useState(false);
  const { data: payment } = useLoad<PaymentStatus>(
    paymentStatus === "PENDING" ? `/payments/status/${order.id}` : null,
    settled ? undefined : 2000,
  );
  useEffect(() => {
    const timer = setTimeout(setSlow, PATIENCE, true);
    return () => clearTimeout(timer);
  }, []);

  const code = placed.referenceCode ?? payment?.referenceCode;
  const expired = payment?.orderStatus === "EXPIRED";
  const failed = payment?.status === "FAILED" || expired;
  if (!settled && (code || failed)) setSettled(true);

  const next = (
    <button type="button" className="go wide print:hidden" onClick={onNew}>
      New sale
    </button>
  );

  if (code && !failed) {
    return (
      <>
        <h2 role="status">Paid</h2>
        <div className={styles.code}>
          Collection code
          <CollectionCode code={code} max="110px" />
        </div>
        <ul className="sum">
          <li className="total">
            <span>{method === "CASH" ? "Cash" : "M-Pesa"}</span>
            <span>{money(order.totalAmount)}</span>
          </li>
        </ul>
        <div className="grid grid-cols-2 gap-2 print:hidden">
          <button
            type="button"
            className="go alt small"
            onClick={() => {
              void navigator.clipboard.writeText(code).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy the code"}
          </button>
          <button type="button" className="go alt small" onClick={() => window.print()}>
            Print
          </button>
        </div>
        {next}
      </>
    );
  }

  if (failed) {
    return (
      <>
        <h2 role="alert">{expired ? "The order expired" : "Payment didn't go through"}</h2>
        <p>
          {expired
            ? "It wasn't paid in time. Money that arrives late goes to the student's wallet."
            : "It was cancelled or declined, so the order was dropped. Nothing was charged."}
        </p>
        {next}
      </>
    );
  }

  return (
    <>
      <span className="spinner bg-transparent" />
      <h2 role="status">{slow ? "Still waiting" : "Waiting for M-Pesa"}</h2>
      <p>
        {slow
          ? "There is no answer yet. If you start a new sale, this order is dropped by itself unless it gets paid."
          : DEMO
            ? `The demo approves ${money(order.totalAmount)} for the student in a few seconds.`
            : `The student has to approve ${money(order.totalAmount)} on their phone.`}
      </p>
      {slow && next}
    </>
  );
}
