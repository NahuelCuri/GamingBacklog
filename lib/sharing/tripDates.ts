// The date line of a shared trip on a profile: how much of the dates its owner shows (the
// `dateMode`), already shaped by `trips_shared` (or `shapeTripDates` in the owner's preview).
// See docs/SHARING_PLAN.md, S7d.
import { dateFormat } from "@/lib/intl";
import { tripSpan, type Trip } from "@/lib/trips/model";
import type { DateMode } from "./store";

const day = (s: string) => new Date(s + "T00:00");
/** Newer ICU puts thin and no-break spaces around the dash. */
const plain = (s: string) => s.replace(/[\u2009\u202f\u00a0]/g, " ");
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "May 3 – 12, 2027 · 10 days", "May 2027 · 10 days", "10 days", or "" when the mode or the data shows nothing. `locale` is the browser's unless a test pins it. */
export function sharedTripDates(trip: Trip, mode: DateMode, locale?: string): string {
  if (mode === "hidden") return "";
  const n = trip.dayCount ?? tripSpan(trip);
  const count = n ? days(n) : "";
  if (mode === "duration") return count;
  if (!trip.start || !trip.end) return "";
  const a = day(trip.start);
  const b = day(trip.end);
  if (isNaN(+a) || isNaN(+b)) return "";
  const opts: Intl.DateTimeFormatOptions = mode === "exact" ? { year: "numeric", month: "short", day: "numeric" } : { year: "numeric", month: "long" };
  const range = plain(dateFormat(locale, opts).formatRange(a, b));
  return count ? `${range} · ${count}` : range;
}
