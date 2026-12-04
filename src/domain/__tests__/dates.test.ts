import {
  formatReceiptDateTime,
  formatShopDateTime,
  shopDayRange,
  shopMonthRange,
  startOfShopDay,
  toShopDate,
} from '../dates';

describe('shop dates use Philippine time regardless of device zone', () => {
  // 2026-11-17 23:30 in Manila is 15:30 UTC the same day.
  const lateEvening = Date.UTC(2026, 10, 17, 15, 30);
  // 2026-11-18 00:30 in Manila is 16:30 UTC on the 17th.
  const afterMidnight = Date.UTC(2026, 10, 17, 16, 30);

  it('splits days at Manila midnight', () => {
    expect(toShopDate(lateEvening)).toEqual({ year: 2026, month: 10, day: 17 });
    expect(toShopDate(afterMidnight)).toEqual({ year: 2026, month: 10, day: 18 });
    expect(startOfShopDay(afterMidnight)).toBe(Date.UTC(2026, 10, 17, 16, 0));
  });

  it('builds half-open day and month ranges', () => {
    const day = shopDayRange(lateEvening);
    expect(day.end - day.start).toBe(24 * 60 * 60 * 1000);
    expect(lateEvening >= day.start && lateEvening < day.end).toBe(true);
    const december = shopMonthRange(2026, 11);
    expect(december.end).toBe(Date.UTC(2026, 11, 31, 16, 0));
  });

  it('formats times', () => {
    expect(formatShopDateTime(lateEvening)).toBe('Nov 17, 2026 · 11:30 PM');
    expect(formatReceiptDateTime(afterMidnight)).toBe('11/18/2026 00:30');
  });
});
