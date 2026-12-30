"use client";

import { useEffect, useEffectEvent, useState } from "react";
import Field from "@/components/Field";
import { useAction } from "@/lib/action";
import { api, useLoad } from "@/lib/api";
import { DEMO } from "@/lib/demo";
import { money } from "@/lib/money";
import { PATIENCE, type PaymentStatus } from "@/lib/payments";

/** Adds money to the wallet with M-Pesa. */
export default function TopUp({ onDone }: { onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [amount, setAmount] = useState("");
  const [payment, setPayment] = useState<{ id: string; amount: number } | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { id } = await api<{ id: string }>("/payments/wallet/topup", "POST", {
        amount: Number(amount),
      });
      setPayment({ id, amount: Number(amount) });
    });
  };

  if (payment) {
    return (
      <Progress
        key={payment.id}
        {...payment}
        onDone={onDone}
        onClose={() => {
          setPayment(null);
          setAmount("");
        }}
      />
    );
  }

  return (
    <form className="form" onSubmit={submit}>
      {error && (
        <p className="notice bad" role="alert">
          {error}
        </p>
      )}
      <Field
        label="Top up with M-Pesa, in KES"
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        required
        value={amount}
        onChange={setAmount}
      />
      <button type="submit" className="go wide" disabled={busy}>
        {busy ? "Sending the request" : "Top up"}
      </button>
    </form>
  );
}

function Progress({
  id,
  amount,
  onDone,
  onClose,
}: {
  id: string;
  amount: number;
  onDone: () => void;
  onClose: () => void;
}) {
  const [settled, setSettled] = useState(false);
  const [slow, setSlow] = useState(false);
  const { data } = useLoad<PaymentStatus>(
    `/payments/status/payment/${id}`,
    settled ? undefined : 2000,
  );
  const status = data?.status ?? "PENDING";
  if (status !== "PENDING" && !settled) setSettled(true);

  const done = useEffectEvent(onDone);
  useEffect(() => {
    if (settled) done();
  }, [settled]);
  useEffect(() => {
    const timer = setTimeout(setSlow, PATIENCE, true);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="grid gap-3">
      {status === "COMPLETED" && (
        <p className="notice good" role="status">
          {money(amount)} is in your wallet. Reference {data?.transactionReference}.
        </p>
      )}
      {status === "FAILED" && (
        <p className="notice bad" role="alert">
          The top-up was cancelled or declined. Nothing was added.
        </p>
      )}
      {status === "PENDING" && (
        <p className="notice bg-white" role="status">
          {slow
            ? "Still no answer from M-Pesa. You can close this. If you approve it, the money is added to your wallet."
            : DEMO
              ? `The demo approves ${money(amount)} for you in a few seconds.`
              : `Approve ${money(amount)} on your phone with your M-Pesa PIN.`}
        </p>
      )}
      <button type="button" className="go wide" onClick={onClose}>
        {status === "FAILED" ? "Try again" : status === "PENDING" ? "Close" : "Done"}
      </button>
    </div>
  );
}
