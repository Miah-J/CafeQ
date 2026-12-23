import { calculateRefund } from './refund-calculator';

describe('calculateRefund', () => {
  const base = { paid: 210, pointsRedeemed: 90, alreadyRefunded: 0 };

  it('refunds cash paid, not list price', () =>
    expect(
      calculateRefund({ ...base, items: [{ listValue: 300, refund: true }] }),
    ).toEqual({ amount: 210, points: 90 }));

  it('splits a part-collected order', () =>
    expect(
      calculateRefund({
        ...base,
        items: [
          { listValue: 100, refund: true },
          { listValue: 200, refund: false },
        ],
      }),
    ).toEqual({ amount: 70, points: 30 }));

  it.each([
    // One third: 33.33 shillings and 16.67 points.
    { refunded: 100, kept: 200, amount: 33, points: 16 },
    // Two thirds: 66.67 shillings and 33.33 points.
    { refunded: 200, kept: 100, amount: 66, points: 33 },
  ])(
    'rounds down when $refunded of 300 is refunded',
    ({ refunded, kept, amount, points }) =>
      expect(
        calculateRefund({
          paid: 100,
          pointsRedeemed: 50,
          alreadyRefunded: 0,
          items: [
            { listValue: refunded, refund: true },
            { listValue: kept, refund: false },
          ],
        }),
      ).toEqual({ amount, points }),
  );

  it('pays nothing for an unpaid order', () =>
    expect(
      calculateRefund({
        paid: 0,
        pointsRedeemed: 0,
        alreadyRefunded: 0,
        items: [{ listValue: 250, refund: true }],
      }).amount,
    ).toBe(0));

  it('never pays out more than is left', () =>
    expect(
      calculateRefund({
        ...base,
        alreadyRefunded: 200,
        items: [
          { listValue: 100, refund: true },
          { listValue: 200, refund: false },
        ],
      }).amount,
    ).toBe(10));

  it('returns the whole remainder when every item is refunded', () =>
    expect(
      calculateRefund({
        paid: 100,
        pointsRedeemed: 0,
        alreadyRefunded: 33,
        items: [
          { listValue: 50, refund: true },
          { listValue: 50, refund: true },
        ],
      }).amount,
    ).toBe(67));

  it('refunds nothing for an order without value', () =>
    expect(
      calculateRefund({ ...base, paid: 0, pointsRedeemed: 0, items: [] }),
    ).toEqual({ amount: 0, points: 0 }));
});
