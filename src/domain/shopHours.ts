import { type TimeRange, shopWeekday, startOfShopDay, WEEKDAY_NAMES } from './dates';

const MINUTE = 60 * 1000;
export const DAY_MINUTES = 24 * 60;

/** Minutes after midnight, shop time. `close` may be 1440 (midnight at the end of the day). */
export interface DayHours {
  open: number;
  close: number;
}

/** One entry per weekday, Sunday first; null means closed that day. */
export type OpeningHours = readonly (DayHours | null)[];

const DEFAULT_DAY: DayHours = { open: 8 * 60, close: 20 * 60 };
export const DEFAULT_OPENING_HOURS: OpeningHours = WEEKDAY_NAMES.map(() => DEFAULT_DAY);

/** How long a machine may sit unused during opening hours before the report points it out. */
export const DEFAULT_IDLE_ALERT_MINUTES = 60;

export function isValidOpeningHours(hours: OpeningHours): boolean {
  return (
    hours.length === WEEKDAY_NAMES.length &&
    hours.every(
      (day) =>
        day === null ||
        (Number.isInteger(day.open) && Number.isInteger(day.close) && day.open >= 0 && day.close <= DAY_MINUTES && day.open < day.close),
    )
  );
}

/** When the shop is open on the day that `ms` falls in, or null if it is closed all day. */
export function openRange(hours: OpeningHours, ms: number): TimeRange | null {
  const day = hours[shopWeekday(ms)];
  if (!day) return null;
  const midnight = startOfShopDay(ms);
  return { start: midnight + day.open * MINUTE, end: midnight + day.close * MINUTE };
}

/** "8:00 AM", or "12:00 AM" for both ends of a full day. */
export function formatMinuteOfDay(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}
