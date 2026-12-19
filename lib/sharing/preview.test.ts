import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/collection/types";
import type { Trip, TripCard } from "@/lib/trips/model";
import { previewShared, previewSharedTrips, shapeTripDates } from "./preview";
import type { LibrarySharing, ShareableField, TripScope, TripSharing } from "./store";

const field = (f: string, key: string, locked = false): ShareableField => ({ field: f, key, locked, defaultFriends: true, defaultPublic: false });
const fields = [field("title", "title", true), field("score", "score"), field("hours", "hours"), field("release_date", "releaseDate")];
const sharing: LibrarySharing = { defaultVisibility: "private", rules: { friends: ["score", "hours", "release_date"], public: ["score"] } };
const full = { title: "T", score: 8, hours: 10, releaseDate: "2020-01-01", review: "secret", status: "played" };
const items: Item[] = [
  { id: "a", visibility: "private", ...full },
  { id: "b", visibility: "friends", ...full },
  { id: "c", visibility: "public", ...full },
  { id: "d", ...full },
];
const keysOf = (r: { item: Item }) => Object.keys(r.item).sort();

describe("previewShared", () => {
  it("shows friends the friends and public items with the friends fields", () => {
    const r = previewShared(items, fields, sharing, "friends", false);
    expect(r.map((x) => x.item.id)).toEqual(["b", "c"]);
    expect(r.every((x) => x.audience === "friends")).toBe(true);
    for (const x of r) expect(keysOf(x)).toEqual(["hours", "id", "releaseDate", "score", "title"]);
  });

  it("shows the public only public items with the public fields", () => {
    const r = previewShared(items, fields, sharing, "public", true);
    expect(r.map((x) => x.item.id)).toEqual(["c"]);
    expect(keysOf(r[0])).toEqual(["id", "score", "title"]);
  });

  it("shows the public nothing while the profile is private", () => {
    expect(previewShared(items, fields, sharing, "public", false)).toEqual([]);
  });

  it("skips a rule field that has no entry in fields", () => {
    const r = previewShared(items, fields, { ...sharing, rules: { friends: ["score", "nope"], public: [] } }, "friends", true);
    expect(keysOf(r[0])).toEqual(["id", "score", "title"]);
  });
});

const tf = (f: string, key: string, locked = false): ShareableField => ({ field: f, key, locked, defaultFriends: true, defaultPublic: false });
const tripFields: Record<TripScope, ShareableField[]> = {
  trips: [tf("name", "name", true), tf("subtitle", "subtitle"), tf("cover", "cover")],
  trip_cards: [
    tf("title", "title", true), tf("type", "type", true), tf("sort_order", "order", true),
    tf("status", "status"), tf("tags", "tags"), tf("lat", "loc"), tf("notes", "notes"), tf("day", "day"),
  ],
};
const mkTrip = (id: string, visibility: Trip["visibility"], extra: Partial<Trip> = {}): Trip => ({
  id, name: "Trip " + id, subtitle: "Sub", cover: "c.jpg", budget: 500, currency: "USD", companions: [], start: "2027-05-03", end: "2027-05-12", visibility, ...extra,
});
const mkCard = (id: string, trip: string, type: string, order: number): TripCard => ({
  id, trip, title: "Card " + id, type, status: "idea", tags: ["x"], price: 9, notes: "n", day: 1, loc: { lat: 1, lng: 2 }, order,
});
const trips = [mkTrip("a", "private"), mkTrip("b", "friends"), mkTrip("c", "public")];
const tcards = [mkCard("1", "b", "place", 1), mkCard("0", "b", "lodging", 0), mkCard("2", "c", "place", 0)];
const settings = (dateMode: TripSharing["settings"]["friends"]["dateMode"], hiddenCardTypes: string[]): TripSharing["settings"] => ({
  friends: { dateMode, hiddenCardTypes },
  public: { dateMode, hiddenCardTypes },
});
const saved = (dateMode: Parameters<typeof settings>[0], hidden: string[] = ["lodging"]): TripSharing => ({
  saved: true,
  rules: { friends: { trips: ["subtitle"], trip_cards: ["status", "lat"] }, public: { trips: ["cover"], trip_cards: ["tags"] } },
  settings: settings(dateMode, hidden),
});
const tripKeys = (r: { trip: Trip }) => Object.keys(r.trip).sort();

describe("previewSharedTrips", () => {
  it("shows a friend the friends and public trips, never a private one", () => {
    const r = previewSharedTrips(trips, tcards, tripFields, { b: saved("exact"), c: saved("exact") }, "friends", true);
    expect(r.map((x) => x.trip.id)).toEqual(["b", "c"]);
    expect(previewSharedTrips(trips, tcards, tripFields, { c: saved("exact") }, "public", true).map((x) => x.trip.id)).toEqual(["c"]);
  });

  it("treats a trip with no settings as not saved: no dates, lodging hidden, only the locked fields", () => {
    const [b] = previewSharedTrips(trips, tcards, tripFields, {}, "friends", true);
    expect(tripKeys(b)).toEqual(["id", "name"]);
    expect(b.dateMode).toBe("hidden");
    expect(b.cards.map((c) => c.id)).toEqual(["1"]);
    expect(Object.keys(b.cards[0]).sort()).toEqual(["id", "order", "title", "trip", "type"]);
  });

  it("shows only the friends fields to friends and the public fields to the public", () => {
    const s = { b: saved("exact"), c: saved("exact") };
    const [b] = previewSharedTrips(trips, tcards, tripFields, s, "friends", true);
    expect(tripKeys(b)).toEqual(["dayCount", "end", "id", "name", "start", "subtitle"]);
    expect(Object.keys(b.cards[0]).sort()).toEqual(["id", "loc", "order", "status", "title", "trip", "type"]);
    const [c] = previewSharedTrips(trips, tcards, tripFields, s, "public", true);
    expect(tripKeys(c)).toEqual(["cover", "dayCount", "end", "id", "name", "start"]);
    expect(Object.keys(c.cards[0]).sort()).toEqual(["id", "order", "tags", "title", "trip", "type"]);
  });

  it("applies the four date modes to 2027-05-03 to 2027-05-12", () => {
    const one = (m: Parameters<typeof saved>[0]) => previewSharedTrips([mkTrip("b", "friends")], [], tripFields, { b: saved(m) }, "friends", true)[0].trip;
    expect(one("exact")).toMatchObject({ start: "2027-05-03", end: "2027-05-12", dayCount: 10 });
    expect(one("month")).toMatchObject({ start: "2027-05-01", end: "2027-05-01", dayCount: 10 });
    const d = one("duration");
    expect(d.start).toBeUndefined();
    expect(d.end).toBeUndefined();
    expect(d.dayCount).toBe(10);
    const h = one("hidden");
    expect([h.start, h.end, h.dayCount]).toEqual([undefined, undefined, undefined]);
  });

  it("keeps a stored day count", () => {
    expect(shapeTripDates(mkTrip("b", "friends", { dayCount: 14 }), "month").dayCount).toBe(14);
  });

  it("shapes each date on its own, like the view", () => {
    const t = shapeTripDates({ id: "x", name: "X", start: "2027-05-03" }, "month");
    expect([t.start, t.end]).toEqual(["2027-05-01", undefined]);
  });

  it("shows lodging when it isn't hidden, and orders cards by order", () => {
    const [b] = previewSharedTrips(trips, tcards, tripFields, { b: saved("exact", []) }, "friends", true);
    expect(b.cards.map((c) => c.id)).toEqual(["0", "1"]);
  });

  it("shows the public nothing while the profile is private", () => {
    expect(previewSharedTrips(trips, tcards, tripFields, { c: saved("exact") }, "public", false)).toEqual([]);
  });
});
