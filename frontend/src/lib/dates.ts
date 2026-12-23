import { dayText } from "./menu";

/** The API counts days on the cafeteria's clock, so pages do the same. */
const ZONE = "Africa/Nairobi";
const OFFSET = "+03:00";
const DAY = 24 * 60 * 60 * 1000;

/** The day of a moment, as 2026-12-23. */
export const dayOf = (moment: Date | string) =>
  new Date(moment).toLocaleDateString("en-CA", { timeZone: ZONE });

export const today = () => dayOf(new Date());

export const daysAgo = (days: number) => dayOf(new Date(Date.now() - days * DAY));

export const startOf = (day: string) => new Date(`${day}T00:00:00${OFFSET}`).toISOString();
export const endOf = (day: string) => new Date(`${day}T23:59:59.999${OFFSET}`).toISOString();

export const shortDay = (day: string) => dayText(day, { day: "numeric", month: "short" });
