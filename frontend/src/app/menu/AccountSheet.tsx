"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Sheet from "@/components/Sheet";
import { useLoad } from "@/lib/api";
import { dateTime, money } from "@/lib/money";
import type { Loyalty, PaymentRecord } from "@/lib/payments";
import { signOut, type User } from "@/lib/session";
import TopUp from "./TopUp";

interface PointsRecord {
  id: string;
  amount: number;
  transactionType: string;
  createdAt: string;
}

const POINTS_TEXT: Record<string, string> = {
  EARN: "Earned on an order",
  REDEEM: "Spent on an order",
  REFUND_DEDUCT: "Taken back after a refund",
  REFUND_RETURN: "Given back to you",
};

const KIND_TEXT: Record<PaymentRecord["kind"], string> = {
  ORDER: "Order",
  TOPUP: "Wallet top-up",
  REFUND: "Refund",
};

const METHOD_TEXT: Record<string, string> = { MPESA: "M-Pesa", WALLET: "Wallet", CASH: "Cash" };

const STATUS_TEXT: Record<string, string> = { 
  PENDING: "waiting",
  FAILED: "failed",
  REFUNDED: "returned to your wallet",
};

export default function AccountSheet({ user, onClose }: { user: User; onClose: () => void }) {
  const router = useRouter();
  const wallet = useLoad<{ balance: number | string }>("/payments/wallet/balance");
  const loyalty = useLoad<Loyalty>("/loyalty/status");
  const points = useLoad<PointsRecord[]>("/loyalty/history");
  const payments = useLoad<PaymentRecord[]>("/payments/history");
  const failed = wallet.error ?? loyalty.error ?? payments.error;

  return (
    <Sheet title="Account" onClose={onClose}>
      <p className="px-[18px] pb-4">
        <b className="block text-xl">{user.fullName}</b>
        <span className="break-all">{user.email}</span>
      </p>

      {failed && (
        <p className="notice bad mx-3 mb-3" role="alert">
          {failed}
        </p>
      )}

      <section className="box">
        <h3>Wallet</h3>
        <p className="mb-3 text-4xl font-bold">
          {wallet.data ? money(wallet.data.balance) : "..."}
        </p>
        <TopUp
          onDone={() => {
            void wallet.reload();
            void payments.reload();
          }}
        />
      </section>

      <section className="box">
        <h3>Points</h3>
        {!loyalty.data && !loyalty.error && <p>Loading</p>}
        {loyalty.data && (
          <>
            <p>
              <b className="text-4xl">{loyalty.data.pointsBalance}</b> {loyalty.data.tier} level
            </p>
            {loyalty.data.nextTier !== "N/A" && (
              <>
                <div className="mt-3 h-2 rounded-full bg-white" aria-hidden="true">
                  <div
                    className="h-2 rounded-full bg-[var(--navy)]"
                    style={{ width: `${loyalty.data.progressToNextTier * 100}%` }}
                  />
                </div>
                <p className="hint mt-1">
                  {Math.floor(loyalty.data.progressToNextTier * 100)}% of the way to{" "}
                  {loyalty.data.nextTier}
                </p>
              </>
            )}
            <p className="mt-2">
              {loyalty.data.status === "FROZEN"
                ? "Your points are frozen because the balance went below zero."
                : `One point is worth KES 1. You can spend points from ${loyalty.data.redemptionThreshold} up.`}
            </p>
          </>
        )}
        {points.data && points.data.length > 0 && (
          <details>
            <summary className="textlink">Points history</summary>
            <ul className="sum">
              {points.data.map((record) => (
                <li key={record.id}>
                  <span>
                    {POINTS_TEXT[record.transactionType] ?? record.transactionType}
                    <span className="hint block">{dateTime(record.createdAt)}</span>
                  </span>
                  <b>{record.amount > 0 ? `+${record.amount}` : record.amount}</b>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="box">
        <h3>Orders and payments</h3>
        {payments.loading && <p>Loading</p>}
        {payments.data?.length === 0 && <p>Nothing yet. Your orders will be listed here.</p>}
        <ul className="sum">
          {payments.data?.map((payment) => (
            <li key={payment.id}>
              <span className="min-w-0">
                {payment.orderId ? (
                  <Link className="textlink" href={`/ticket?order=${payment.orderId}`}>
                    {KIND_TEXT[payment.kind]} {payment.orderCode}
                  </Link>
                ) : (
                  KIND_TEXT[payment.kind]
                )}
                <span className="hint block">
                  {dateTime(payment.createdAt)}, {METHOD_TEXT[payment.method] ?? payment.method}
                  {STATUS_TEXT[payment.status] && `, ${STATUS_TEXT[payment.status]}`}
                </span>
                <span className="hint block break-all">{payment.transactionReference}</span>
              </span>
              <b>
                {payment.kind === "ORDER" ? "-" : "+"}
                {money(payment.amount)}
              </b>
            </li>
          ))}
        </ul>
      </section>

      <div className="px-3">
        <button
          type="button"
          className="go quiet wide"
          onClick={() => {
            signOut();
            router.push("/login");
          }}
        >
          Sign out
        </button>
      </div>
    </Sheet>
  );
}
