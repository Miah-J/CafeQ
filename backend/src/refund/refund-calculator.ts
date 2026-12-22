export interface RefundInput {
  /** What was actually paid, from any source. */
  paid: number;
  pointsRedeemed: number;
  alreadyRefunded: number;
  items: Array<{ listValue: number; refund: boolean }>;
}

/**
 * Shares the money paid and the points used over the items by list value, and
 * returns the share of the refunded ones, rounded down to whole shillings.
 */
export function calculateRefund(input: RefundInput): {
  amount: number;
  points: number;
} {
  const { paid, pointsRedeemed, alreadyRefunded, items } = input;
  const valueOf = (list: typeof items) =>
    list.reduce((sum, item) => sum + item.listValue, 0);

  const total = valueOf(items);
  if (total <= 0) return { amount: 0, points: 0 };

  const left = Math.max(0, paid - alreadyRefunded);
  if (items.every((item) => item.refund)) {
    return { amount: left, points: pointsRedeemed };
  }
  const refunded = valueOf(items.filter((item) => item.refund));
  return {
    amount: Math.min(Math.floor((paid * refunded) / total), left),
    points: Math.floor((pointsRedeemed * refunded) / total),
  };
}
