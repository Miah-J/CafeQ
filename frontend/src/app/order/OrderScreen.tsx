"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import DishPhoto from "@/components/DishPhoto";
import Field from "@/components/Field";
import Loading from "@/components/Loading";
import Quantity from "@/components/Quantity";
import TopBar from "@/components/TopBar";
import { useAction } from "@/lib/action";
import { api, ApiError, useLoad } from "@/lib/api";
import { cart, setQuantity, totalOf, type Cart, type CartItem } from "@/lib/cart";
import { soldOut, type Menu } from "@/lib/menu";
import { money } from "@/lib/money";
import { PAID, type Loyalty, type Order } from "@/lib/payments";
import { useUser } from "@/lib/session";
import styles from "./order.module.css";

/** The part of an order that points may pay for. */
const POINTS_SHARE = 0.3;

function pointsProblem(points: number, total: number, loyalty: Loyalty): string {
  const most = Math.min(loyalty.pointsBalance, Math.floor(total * POINTS_SHARE));
  if (points === 0) return "";
  if (!Number.isInteger(points) || points < 0) return "Enter a whole number of points.";
  if (points < loyalty.redemptionThreshold) {
    return `Use at least ${loyalty.redemptionThreshold} points.`;
  }
  return points > most ? `You can use up to ${most} points on this order.` : "";
}

/** Finds the order already made from this cart, or makes one. */
async function orderFor({ items, orderId }: Cart, pointsToRedeem: number): Promise<Order> {
  if (orderId) {
    const old = await api<Order>(`/orders/${orderId}`);
    // Its payment may have come through since. It must not be bought twice.
    if (old.status === "PENDING" || PAID.includes(old.status)) return old;
  }
  const order = await api<Order>("/orders", "POST", {
    items: items.map(({ id, quantity }) => ({ dishId: id, quantity })),
    pointsToRedeem,
  });
  cart.set({ ...cart.get(), orderId: order.id });
  return order;
}

export default function OrderScreen() {
  const router = useRouter();
  const user = useUser();
  const current = cart.use();
  const { items, points, useWallet, orderId } = current;
  const { busy, error, run } = useAction();
  const menu = useLoad<Menu | null>("/menus/active", 5000);
  const wallet = useLoad<{ balance: number | string }>(user && "/payments/wallet/balance");
  const loyalty = useLoad<Loyalty>(user && "/loyalty/status");

  if (!user) return <Loading label="Opening your order" />;

  const top = (
    <TopBar>
      <Link href="/menu">Back to menu</Link>
    </TopBar>
  );

  if (items.length === 0) {
    return (
      <>
        {top}
        <main className="empty">
          <h1>Nothing here yet</h1>
          <p>Choose a dish and it will show up here.</p>
          <Link className="go" href="/menu">
            See the menu
          </Link>
        </main>
      </>
    );
  }

  const problemWith = (item: CartItem): string => {
    // Portions of an order that is already placed are being held for it.
    if (menu.data === undefined || orderId) return "";
    const dish = menu.data?.dishes.find(({ id }) => id === item.id);
    if (!dish) return "No longer on the menu";
    if (soldOut(dish)) return "Sold out";
    return item.quantity > dish.liveQuantity ? `Only ${dish.liveQuantity} left` : "";
  };
  const portionsOf = (item: CartItem) => {
    const dish = menu.data?.dishes.find(({ id }) => id === item.id);
    return dish && !soldOut(dish) ? dish.liveQuantity : 0;
  };

  const total = totalOf(items);
  const canUsePoints = loyalty.data?.isEligible ?? false;
  const wanted = canUsePoints ? Number(points || 0) : 0;
  const badPoints = loyalty.data ? pointsProblem(wanted, total, loyalty.data) : "";
  const discount = badPoints ? 0 : wanted;
  const due = total - discount;

  const balance = Number(wallet.data?.balance ?? 0);
  const walletOn = useWallet && balance > 0;
  // M-Pesa only takes whole shillings, so cents stay in the wallet.
  const fromWallet = !walletOn ? 0 : balance >= due ? due : Math.floor(balance);
  const rest = due - fromWallet;

  const blocked = items.some(problemWith);
  const waiting = wallet.loading || loyalty.loading;

  const pay = () =>
    run(async () => {
      const { id, status } = await orderFor(current, discount);
      if (PAID.includes(status)) {
        router.push(`/ticket?order=${id}`);
        return;
      }
      try {
        await api("/payments/pay", "POST", {
          orderId: id,
          method: rest === 0 ? "WALLET" : "MPESA",
          useWallet: walletOn,
        });
      } catch (reason) {
        // 409: a payment for it is already on its way. The ticket shows it.
        if (!(reason instanceof ApiError && reason.status === 409)) throw reason;
      }
      router.push(`/ticket?order=${id}`);
    });

  return (
    <>
      {top}
      <main className={`wrap ${styles.page}`}>
        <div className="head">
          <h1>Your order</h1>
        </div>
        {error && (
          <p className="notice bad mx-3 mb-3" role="alert">
            {error}
          </p>
        )}
        {blocked && (
          <p className="notice bad mx-3 mb-3" role="alert">
            The menu has changed. Take out what is no longer available to go on.
          </p>
        )}
        <div className={styles.columns}>
          <div>
            <section className="box">
              <h2>Dishes</h2>
              <ul className={styles.lines}>
                {items.map((item) => {
                  const problem = problemWith(item);
                  return (
                    <li key={item.id}>
                      <DishPhoto
                        name={item.name}
                        imageUrl={item.imageUrl}
                        sizes="64px"
                        className={styles.photo}
                      />
                      <div>
                        {item.name}
                        <small>{money(item.price)}</small>
                        {problem && <small className={styles.problem}>{problem}</small>}
                      </div>
                      <Quantity
                        name={item.name}
                        value={item.quantity}
                        max={portionsOf(item)}
                        onChange={(quantity) => setQuantity(item, quantity)}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>

            {canUsePoints && loyalty.data && (
              <section className="box">
                <h2>Use your points</h2>
                <Field
                  label={`You have ${loyalty.data.pointsBalance} points`}
                  hint={badPoints || "One point takes KES 1 off, up to 30% of the order."}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-invalid={badPoints !== ""}
                  placeholder={`${loyalty.data.redemptionThreshold} or more`}
                  value={points}
                  onChange={(value) => cart.set({ ...current, points: value, orderId: null })}
                />
              </section>
            )}
          </div>

          <div>
            <section className="box">
              <h2>Pay with</h2>
              {wallet.loading && <p>Checking your wallet</p>}
              {wallet.error && (
                <p>We couldn&apos;t read your wallet, so this will go to M-Pesa in full.</p>
              )}
              {balance > 0 && (
                <button
                  type="button"
                  className={styles.choice}
                  aria-pressed={useWallet}
                  onClick={() => cart.set({ ...current, useWallet: !useWallet })}
                >
                  <span>Wallet, {money(balance)}</span>
                  <span>{useWallet ? "On" : "Off"}</span>
                </button>
              )}
              {!waiting && rest > 0 && (
                <p className={balance > 0 ? "mt-3" : undefined}>
                  M-Pesa, {money(rest)}. We&apos;ll send a request to the phone number on your
                  account.
                </p>
              )}
            </section>
            <section className="box">
              <h2>Total</h2>
              <ul className="sum">
                <li>
                  <span>Dishes</span>
                  <span>{money(total)}</span>
                </li>
                {discount > 0 && (
                  <li>
                    <span>Points</span>
                    <span>-{money(discount)}</span>
                  </li>
                )}
                {fromWallet > 0 && rest > 0 && (
                  <li>
                    <span>From your wallet</span>
                    <span>{money(fromWallet)}</span>
                  </li>
                )}
                <li className="total">
                  <span>To pay</span>
                  <span>{money(due)}</span>
                </li>
              </ul>
              <p className="hint mt-2">
                If you can&apos;t collect it today, the money goes back to your wallet.
              </p>
            </section>
          </div>
        </div>
      </main>
      <div className="dock" role="region" aria-label="Payment">
        <button
          type="button"
          className="go"
          disabled={busy || waiting || blocked || badPoints !== ""}
          onClick={() => void pay()}
        >
          <span>{busy ? "Placing your order" : `Pay ${money(due)}`}</span>
          <span>{rest === 0 ? "Wallet" : fromWallet > 0 ? "Wallet and M-Pesa" : "M-Pesa"}</span>
        </button>
      </div>
    </>
  );
}
