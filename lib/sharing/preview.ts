// What the owner would show an audience, built in the browser from their own items and rules
// the way the `*_shared` views build it (the views never show the owner their own friends view).
// See docs/SHARING_PLAN.md, S6.
import type { Item } from "@/lib/collection/types";
import { tripSpan, type Trip, type TripCard } from "@/lib/trips/model";
import { DEFAULT_TRIP_SHARE_SETTINGS, type Audience, type DateMode, type LibrarySharing, type ShareableField, type SharedItem, type SharedTrip, type TripScope, type TripSharing } from "./store";

/** What `audience` would see of the owner's own items, built like the `*_shared` views. */
export function previewShared(items: Item[], fields: ShareableField[], sharing: LibrarySharing, audience: Audience, profilePublic: boolean): SharedItem[] {
  if (audience === "public" && !profilePublic) return [];
  const byField = new Map(fields.map((f) => [f.field, f]));
  const keys = new Set<string>();
  for (const f of fields) if (f.locked) keys.add(f.key);
  for (const name of sharing.rules[audience]) {
    const f = byField.get(name);
    if (f) keys.add(f.key);
  }
  const out: SharedItem[] = [];
  for (const it of items) {
    const v = it.visibility;
    const seen = audience === "friends" ? v === "friends" || v === "public" : v === "public";
    if (!seen) continue;
    const shown: Item = { id: it.id };
    for (const k of keys) if (it[k] != null) shown[k] = it[k];
    out.push({ audience, item: shown });
  }
  return out;
}

/** `trips_shared`'s dates for a mode: `exact` keeps them, `month` rounds both to the first of their month, `duration` keeps only the day count, `hidden` nothing. */
export function shapeTripDates(trip: Trip, mode: DateMode): Trip {
  const { start, end, dayCount, ...rest } = trip;
  const out: Trip = { ...rest };
  if (mode === "hidden") return out;
  const n = dayCount ?? tripSpan(trip);
  if (n != null) out.dayCount = n;
  // Each date on its own, as the view's CASEs do.
  const shape = (d: string | undefined) => (!d || mode === "duration" ? undefined : mode === "month" ? d.slice(0, 7) + "-01" : d);
  const s = shape(start);
  const e = shape(end);
  if (s) out.start = s;
  if (e) out.end = e;
  return out;
}

/** The copy of `row` with only the `keep` keys. */
function only<T extends { [k: string]: unknown }>(row: T, keep: Set<string>): T {
  const out: T = { ...row };
  for (const k of Object.keys(out)) if (!keep.has(k)) delete out[k];
  return out;
}

const NOT_SAVED: TripSharing = {
  saved: false,
  rules: { friends: { trips: [], trip_cards: [] }, public: { trips: [], trip_cards: [] } },
  settings: { friends: DEFAULT_TRIP_SHARE_SETTINGS, public: DEFAULT_TRIP_SHARE_SETTINGS },
};

/** What `audience` would see of the owner's own trips, built like `trips_shared` and `trip_cards_shared`. */
export function previewSharedTrips(
  trips: Trip[],
  cards: TripCard[],
  fields: Record<TripScope, ShareableField[]>,
  sharing: Record<string, TripSharing>,
  audience: Audience,
  profilePublic: boolean,
): SharedTrip[] {
  if (audience === "public" && !profilePublic) return [];
  const keysOf = (scope: TripScope, rules: string[], base: string[]) => {
    const keys = new Set(base);
    const byField = new Map(fields[scope].map((f) => [f.field, f]));
    for (const f of fields[scope]) if (f.locked) keys.add(f.key);
    for (const name of rules) {
      const f = byField.get(name);
      if (f) keys.add(f.key);
    }
    return keys;
  };
  const out: SharedTrip[] = [];
  for (const trip of trips) {
    const v = trip.visibility;
    const seen = audience === "friends" ? v === "friends" || v === "public" : v === "public";
    if (!seen) continue;
    const s = sharing[trip.id] ?? NOT_SAVED;
    const { dateMode, hiddenCardTypes } = s.settings[audience];
    const tripKeys = keysOf("trips", s.rules[audience].trips, ["id", "name", "start", "end", "dayCount"]);
    const cardKeys = keysOf("trip_cards", s.rules[audience].trip_cards, ["id", "trip", "title", "type", "order"]);
    const shown = cards
      .filter((c) => c.trip === trip.id && !hiddenCardTypes.includes(c.type))
      .map((c) => only(c, cardKeys))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title));
    out.push({ audience, dateMode, trip: only(shapeTripDates(trip, dateMode), tripKeys), cards: shown });
  }
  return out.sort((a, b) => a.trip.name.localeCompare(b.trip.name));
}
