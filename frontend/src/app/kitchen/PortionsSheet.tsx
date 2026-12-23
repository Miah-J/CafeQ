"use client";

import Sheet from "@/components/Sheet";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import styles from "./kitchen.module.css";

export interface KitchenDish {
  dishId: string;
  name: string;
  description: string | null;
  preparedQuantity: number;
  confirmedOrderCount: number;
  remaining: number;
  isSoldOut: boolean;
}

/** Portions are cooked in batches of this many. */
const BATCH = 5;

export default function PortionsSheet({
  dishes,
  onChanged,
  onClose,
}: {
  dishes: KitchenDish[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();

  const save = (dish: KitchenDish, change: { preparedQuantity: number } | { isSoldOut: boolean }) =>
    void run(async () => {
      await api(`/menus/dishes/${dish.dishId}`, "PATCH", change);
      onChanged();
    });

  return (
    <Sheet title="Portions" onClose={onClose}>
      {error && (
        <p className="notice bad mx-3 mb-3" role="alert">
          {error}
        </p>
      )}
      {dishes.length === 0 && <p className="px-[18px]">There is no open menu.</p>}
      <ul>
        {dishes.map((dish) => (
          <li key={dish.dishId} className={`box ${styles.dish}`}>
            <div>
              <h3 className="text-xl">{dish.name}</h3>
              <p>
                {dish.confirmedOrderCount} paid for,{" "}
                {dish.isSoldOut ? "sold out" : `${dish.remaining} left`}
              </p>
            </div>
            <div className={styles.stepper}>
              <button
                type="button"
                className="go alt small"
                aria-label={`${BATCH} fewer portions of ${dish.name}`}
                disabled={busy || dish.preparedQuantity === 0}
                onClick={() =>
                  save(dish, { preparedQuantity: Math.max(0, dish.preparedQuantity - BATCH) })
                }
              >
                -{BATCH}
              </button>
              <output>{dish.preparedQuantity} portions</output>
              <button
                type="button"
                className="go alt small"
                aria-label={`${BATCH} more portions of ${dish.name}`}
                disabled={busy}
                onClick={() => save(dish, { preparedQuantity: dish.preparedQuantity + BATCH })}
              >
                +{BATCH}
              </button>
            </div>
            <button
              type="button"
              className="go alt small"
              disabled={busy}
              onClick={() => save(dish, { isSoldOut: !dish.isSoldOut })}
            >
              {dish.isSoldOut ? "Put back on sale" : "Mark as sold out"}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
