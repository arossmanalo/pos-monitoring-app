import { shopMidnight } from '../dates';
import { shopGreeting, shopWeekday } from '../shopClock';

const DEC7 = shopMidnight(2026, 11, 7);
const hour = (h: number) => DEC7 + h * 3_600_000;

describe('shop clock', () => {
  it('names the weekday in Manila time, not UTC', () => {
    expect(shopWeekday(hour(0))).toBe('Mon');
    expect(shopWeekday(hour(23))).toBe('Mon');
  });

  it('greets by the hour at the shop', () => {
    expect(shopGreeting(hour(7))).toBe('Magandang umaga');
    expect(shopGreeting(hour(12))).toBe('Magandang hapon');
    expect(shopGreeting(hour(17))).toBe('Magandang hapon');
    expect(shopGreeting(hour(18))).toBe('Magandang gabi');
  });
});
