import { SHOP_UTC_OFFSET_MS } from './dates';

/*
 * Monitor-only helpers for the shop clock (Manila time). Kept apart from dates.ts, which is a
 * copy of the POS's and should stay identical to it.
 */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function shopHour(ms: number): number {
  return new Date(ms + SHOP_UTC_OFFSET_MS).getUTCHours();
}

/** "Mon" for any time on a shop Monday. */
export function shopWeekday(ms: number): string {
  return WEEKDAYS[new Date(ms + SHOP_UTC_OFFSET_MS).getUTCDay()];
}

/** The Filipino greeting for the time of day at the shop. */
export function shopGreeting(ms: number): string {
  const hour = shopHour(ms);
  if (hour < 12) return 'Magandang umaga';
  if (hour < 18) return 'Magandang hapon';
  return 'Magandang gabi';
}
