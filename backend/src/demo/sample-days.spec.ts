import { planDay, SAMPLE_MENU } from './sample-days';

describe('planDay', () => {
  const day = planDay('2026-03-04', 40);

  it('gives the same orders for the same date only', () => {
    expect(planDay('2026-03-04', 40)).toEqual(day);
    expect(planDay('2026-03-05', 40)[0].id).not.toBe(day[0].id);
  });

  it('is busier on a weekday than on a Sunday', () =>
    expect(day.length).toBeGreaterThan(planDay('2026-03-08', 40).length * 2));

  it('keeps every order inside its day, in the right order', () => {
    for (const { createdAt, paidAt, closedAt } of day) {
      expect(createdAt >= new Date('2026-03-04T08:00:00+03:00')).toBe(true);
      expect(closedAt < new Date('2026-03-05T00:00:00+03:00')).toBe(true);
      expect(paidAt >= createdAt && closedAt >= paidAt).toBe(true);
    }
  });

  it('charges what the dishes cost, less the points', () => {
    for (const { items, total, points } of day) {
      const value = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
      expect(total).toBe(value - points);
      for (const { dish } of items) {
        expect(SAMPLE_MENU.map(({ name }) => name)).toContain(dish);
      }
    }
  });
});
