import { describe, expect, it } from "vitest";
import { seedTrips } from "@/lib/trips/model";
import { fromObj, languageCode, languageName, platformName, SEEDED_PLATFORMS, selectList, toObj, type Obj, type Table } from "@/supabase/functions/_shared/rows";
import { KEYS, seed } from "./seeds";

const ctx = { platforms: SEEDED_PLATFORMS };
const trip = (t: Table, o: Obj) => toObj(t, fromObj(t, o, ctx), ctx);
const isBlank = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);

describe("row mapping", () => {
  it.each(KEYS)("%s seed: reads back what was written, and is stable", (key) => {
    for (const item of seed(key)) {
      const once = trip(key, item);
      expect(trip(key, once)).toEqual(once);
      // Nothing is lost: every filled field is still there (in a column or in extra).
      for (const [k, v] of Object.entries(item)) {
        if (isBlank(v) || (key === "books" && ["notes", "tags", "rereads"].includes(k)) || (key === "games" && ["gamepass", "pirated"].includes(k))) continue;
        // Pirated / GamePass were platforms; they're "how I got it" now.
        if (key === "games" && k === "platform" && (v === "Pirated" || v === "GamePass")) continue;
        expect(once, `${key} ${item.id} ${k}`).toHaveProperty(k);
      }
    }
  });

  it("the sample trip reads back the same, currency as a code", () => {
    const { trips, cards } = seedTrips();
    for (const t of trips) expect(trip("trips", t)).toEqual({ ...t, currency: "USD" });
    for (const c of cards) {
      const { addedBy: _, ...rest } = c;
      const back = trip("trip_cards", c);
      for (const [k, v] of Object.entries(rest)) if (!isBlank(v)) expect(back[k], `${c.id} ${k}`).toEqual(v);
    }
  });

  it("games: legacy platforms and flags", () => {
    expect(fromObj("games", { id: "a", title: "A", platform: "Epic" }, ctx)).toMatchObject({ platform_id: 2, extra: {} });
    expect(fromObj("games", { id: "a", title: "A", platform: "Pirated" }, ctx)).toMatchObject({ platform_id: null, source: "Pirated" });
    expect(fromObj("games", { id: "a", title: "A", platform: "GamePass" }, ctx)).toMatchObject({ source: "Game Pass" });
    expect(fromObj("games", { id: "a", title: "A", price: "20" }, ctx)).toMatchObject({ price: 20, source: "Bought" });
    expect(fromObj("games", { id: "a", title: "A", platform: "Stadia" }, ctx)).toMatchObject({ platform_id: null, extra: { platform: "Stadia" } });
    expect(trip("games", { id: "a", title: "A", platform: "Stadia" }).platform).toBe("Stadia");
    expect(platformName("ps5")).toBe("PlayStation 5");
    expect(() => fromObj("games", { id: "a", platform: "Steam" })).toThrow(/Platforms/);
  });

  it("bad values go to extra instead of failing", () => {
    const row = fromObj("games", { id: "a", title: "A", score: 42, releaseDate: "2024-02-30", status: "nope", hours: "12.5" }, ctx);
    expect(row).toMatchObject({ score: null, release_date: null, status: "backlog", hours: 12.5, extra: { score: 42, releaseDate: "2024-02-30" } });
    expect(toObj("games", row, ctx)).toMatchObject({ score: 42, releaseDate: "2024-02-30", status: "backlog" });
  });

  it("books: language codes, ISBN, notes join the review", () => {
    expect(languageCode("Inglés")).toBe("en");
    expect(languageCode("japanese")).toBe("ja");
    expect(languageCode("Klingon")).toBeNull();
    expect(languageName("ja")).toBe("Japanese");
    const row = fromObj("books", { id: "b", title: "B", language: "Español", isbn: "978-0-306-40615-7", notes: "n", review: "r", tags: ["x"] });
    expect(row).toMatchObject({ language: "es", isbn: "9780306406157", review: "r\n\nn", extra: {} });
    expect(toObj("books", row).language).toBe("Spanish");
    expect(fromObj("books", { id: "b", isbn: "123" })).toMatchObject({ isbn: null, extra: { isbn: "123" } });
  });

  it("trips: an end before the start is kept aside", () => {
    expect(fromObj("trips", { id: "t", name: "T", start: "2026-05-02", end: "2026-05-01", currency: "€" })).toMatchObject({ end_date: null, currency: "EUR", extra: { end: "2026-05-01" } });
  });

  it("cards: time, place and order", () => {
    const row = fromObj("trip_cards", { id: "c", trip: "t", title: "C", type: "food", status: "idea", startTime: "9:05", loc: { lat: 35, lng: 139 }, country: "JP", order: 3, addedBy: "Me" });
    expect(row).toMatchObject({ trip_id: "t", start_time: "09:05", lat: 35, lng: 139, country: "jp", sort_order: 3, extra: {} });
    expect(toObj("trip_cards", { ...row, start_time: "09:05:00" })).toMatchObject({ startTime: "09:05", loc: { lat: 35, lng: 139 }, order: 3 });
  });

  it("select lists quote reserved names", () => {
    expect(selectList("movies")).toContain('"cast"');
    expect(selectList("games")).toBe("id,title,status,score,hours,hltb,platform_id,source,owned,price,purchase_date,release_date,year_completed,review,tags,extra");
  });
});
