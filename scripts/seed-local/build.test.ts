import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { statKey } from "@/lib/sharing/cards";
import type { SharedCollection } from "@/lib/sharing/store";
import { seed } from "../../tests/seeds";
import { PEOPLE, buildSeed, rng, type PersonSpec, type SeedInput, type ShareableFieldRow } from "./build";

const COLS: SharedCollection[] = ["games", "books", "movies"];

// Shaped like the real `shareable_fields` rows (the builder reads them, never hard-codes them).
function f(scope: string, field: string, locked: boolean, df: boolean, dp: boolean): ShareableFieldRow {
  return { scope, field, locked, default_friends: df, default_public: dp };
}
const FIELDS: ShareableFieldRow[] = [
  f("games", "title", true, true, true), f("games", "igdb_id", true, true, true), f("games", "cover_id", true, true, true),
  f("games", "status", false, true, true), f("games", "score", false, true, true), f("games", "year_completed", false, true, true),
  f("games", "release_date", false, true, true), f("games", "platform_id", false, true, true), f("games", "hours", false, true, false),
  f("games", "hltb", false, true, false), f("games", "tags", false, true, false), f("games", "review", false, true, false),
  f("books", "title", true, true, true), f("books", "author", false, true, true), f("books", "status", false, true, true),
  f("books", "score", false, true, true), f("books", "pages", false, true, false), f("books", "review", false, true, false),
  f("movies", "title", true, true, true), f("movies", "type", true, true, true), f("movies", "status", false, true, true),
  f("movies", "rating", false, true, true), f("movies", "runtime", false, true, false), f("movies", "notes", false, true, false),
  f("trips", "name", true, true, true), f("trips", "subtitle", false, true, true), f("trips", "cover", false, true, true),
  f("trip_cards", "title", true, true, true), f("trip_cards", "type", true, true, true), f("trip_cards", "sort_order", true, true, true),
  f("trip_cards", "status", false, true, false), f("trip_cards", "region", false, true, true), f("trip_cards", "notes", false, false, false),
];

const pools: SeedInput["pools"] = { games: seed("games"), books: seed("books"), movies: seed("movies") };
const ids: Record<string, string> = Object.fromEntries(
  PEOPLE.map((p, i) => [p.handle, `00000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`]),
);
const input: SeedInput = { ids, fields: FIELDS, pools };
const plan = buildSeed(input);
const spec = (h: string): PersonSpec => {
  const p = PEOPLE.find((x) => x.handle === h);
  if (!p) throw new Error(h);
  return p;
};
const itemsOf = (h: string, c: SharedCollection): Item[] => plan[c].filter((x) => x.userId === ids[h]).map((x) => x.item);
const rulesOf = (h: string, c: SharedCollection, audience: string): string[] =>
  plan.libraryShareRules.filter((r) => r.user_id === ids[h] && r.collection === c && r.audience === audience).map((r) => r.field);

describe("people", () => {
  it("has valid, unique handles and short display names", () => {
    const handles = PEOPLE.map((p) => p.handle);
    expect(new Set(handles).size).toBe(handles.length);
    for (const h of handles) expect(h).toMatch(/^[a-z0-9_]{3,20}$/);
    for (const p of PEOPLE) expect((p.displayName ?? "").length).toBeLessThanOrEqual(50);
    expect(plan.profiles).toHaveLength(PEOPLE.length);
  });
});

describe("friendships", () => {
  it("orders the pair, names a party as requester and has no duplicates", () => {
    const seen = new Set<string>();
    for (const fr of plan.friendships) {
      expect(fr.user_a < fr.user_b).toBe(true);
      expect([fr.user_a, fr.user_b]).toContain(fr.requested_by);
      expect(["pending", "accepted"]).toContain(fr.status);
      const key = `${fr.user_a}|${fr.user_b}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it("gives demo 8 friends, 1 incoming and 1 outgoing request", () => {
    const demo = ids.demo;
    const mine = plan.friendships.filter((x) => x.user_a === demo || x.user_b === demo);
    expect(mine.filter((x) => x.status === "accepted")).toHaveLength(8);
    const pending = mine.filter((x) => x.status === "pending");
    expect(pending.filter((x) => x.requested_by === demo)).toHaveLength(1);
    expect(pending.filter((x) => x.requested_by !== demo)).toHaveLength(1);
  });
});

describe("items", () => {
  it("matches the counts, with unique ids and valid statuses and visibilities", () => {
    for (const p of PEOPLE) {
      for (const c of COLS) {
        const items = itemsOf(p.handle, c);
        expect(items).toHaveLength(p.counts[c]);
        expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
        const statuses = COLLECTIONS[c].statuses.map((s) => s.value);
        for (const it of items) {
          expect(statuses).toContain(it.status);
          expect(["private", "friends", "public"]).toContain(it.visibility);
        }
      }
    }
  });

  it("keeps eli_r private and gives gabi_x a private game", () => {
    for (const c of COLS) for (const it of itemsOf("eli_r", c)) expect(it.visibility).toBe("private");
    expect(itemsOf("gabi_x", "games").some((x) => x.visibility === "private")).toBe(true);
  });

  it("splits demo's visibility by its fractions", () => {
    const games = itemsOf("demo", "games");
    const n = (v: string) => games.filter((x) => x.visibility === v).length;
    expect([n("private"), n("friends"), n("public")]).toEqual([12, 24, 4]);
  });

  it("sets hours for played and playing games only", () => {
    for (const it of itemsOf("fede_rdlf", "games")) {
      expect(typeof it.hours === "number").toBe(it.status === "played" || it.status === "playing");
    }
  });
});

describe("rules", () => {
  it("drops hours for carla_m and status for dario", () => {
    expect(rulesOf("carla_m", "games", "friends")).not.toContain("hours");
    expect(rulesOf("carla_m", "games", "friends")).toContain("score");
    expect(rulesOf("dario", "games", "friends")).not.toContain("status");
  });

  it("gives ana_g every non-locked field and never a locked one", () => {
    for (const c of COLS) {
      const open = FIELDS.filter((x) => x.scope === c && !x.locked).map((x) => x.field).sort();
      expect(rulesOf("ana_g", c, "friends").sort()).toEqual(open);
    }
    for (const r of plan.libraryShareRules) expect(FIELDS.find((x) => x.scope === r.collection && x.field === r.field)?.locked).toBe(false);
  });

  it("uses the defaults, and lola_v shares everything publicly", () => {
    expect(rulesOf("ben", "games", "public").sort()).toEqual(["platform_id", "release_date", "score", "status", "year_completed"]);
    expect(rulesOf("lola_v", "games", "public")).toContain("hours");
  });
});

describe("cards", () => {
  it("features only the owner's items, within the stat limit and with real stat keys", () => {
    for (const card of plan.profileCards) {
      const owner = PEOPLE.find((p) => ids[p.handle] === card.user_id);
      expect(owner).toBeDefined();
      if (card.featured_id !== null) {
        expect(plan[card.collection].some((x) => x.userId === card.user_id && x.item.id === card.featured_id)).toBe(true);
      }
      expect(card.stats.length).toBeLessThanOrEqual(4);
      const valid = COLLECTIONS[card.collection].stats.summary.map(statKey);
      for (const k of card.stats) expect(valid).toContain(k);
    }
  });

  it("gives every card in the table, and none to people without one", () => {
    const expected = PEOPLE.reduce((n, p) => n + Object.keys(p.cards).length, 0);
    expect(plan.profileCards).toHaveLength(expected);
  });

  it("features a private game for gabi_x and a top played one for demo", () => {
    const card = plan.profileCards.find((x) => x.user_id === ids.gabi_x && x.collection === "games");
    expect(itemsOf("gabi_x", "games").find((x) => x.id === card?.featured_id)?.visibility).toBe("private");
    const demo = plan.profileCards.find((x) => x.user_id === ids.demo && x.collection === "games");
    const top = itemsOf("demo", "games").find((x) => x.id === demo?.featured_id);
    expect(top?.status).toBe("played");
    expect(Number(top?.score)).toBeGreaterThanOrEqual(8);
    expect(top?.visibility).not.toBe("private");
  });
});

describe("trips", () => {
  it("builds 4 trips with 6 to 12 cards each, owned by their person", () => {
    expect(plan.trips.map((t) => t.trip.name)).toEqual(["Patagonia", "Tokyo", "Lisboa", "Roadtrip Ruta 40"]);
    for (const t of plan.trips) {
      const cards = plan.tripCards.filter((c) => c.card.trip === t.trip.id);
      expect(cards.length).toBeGreaterThanOrEqual(6);
      expect(cards.length).toBeLessThanOrEqual(12);
      for (const c of cards) expect(c.ownerId).toBe(t.ownerId);
      expect(String(t.trip.start).startsWith("2027")).toBe(true);
    }
    expect(plan.tripShareSettings.find((s) => s.trip_id === "seed-demo-patagonia")?.date_mode).toBe("month");
    expect(plan.tripShareRules.some((r) => r.trip_id === "seed-demo-tokyo")).toBe(false);
  });
});

describe("repeatability and errors", () => {
  it("keeps completion dates only on completed items, and doesn't give everyone the same items", () => {
    const plan = buildSeed(input);
    for (const { item } of plan.games) if (item.status !== "played") expect(item.yearCompleted).toBeUndefined();
    for (const { item } of plan.books) if (item.status !== "finished") expect(item.finished).toBeUndefined();
    for (const { item } of plan.movies) if (item.status !== "completed") expect(item.finished).toBeUndefined();
    const gamesOf = (h: string) => plan.games.filter((x) => x.userId === ids[h]).map((x) => x.item.id).sort();
    expect(gamesOf("ivan_p")).not.toEqual(gamesOf("julia_s"));
  });

  it("returns the same plan for the same input", () => {
    expect(buildSeed(input)).toEqual(buildSeed(input));
    const a = rng(7), b = rng(7);
    expect([a(), a()]).toEqual([b(), b()]);
  });

  it("throws when a card wants a private item the person doesn't have", () => {
    const bad: PersonSpec = { ...spec("ben"), cards: { games: { featured: "private", stats: [] } } };
    expect(() => run([bad])).toThrow(/private/);
  });

  it("throws on a stat key that isn't one of the collection's", () => {
    const bad: PersonSpec = { ...spec("ben"), cards: { games: { featured: null, stats: ["sum:nope"] } } };
    expect(() => run([bad])).toThrow(/stat/);
  });
});

/** buildSeed over PEOPLE with some people replaced (by handle). */
function run(replace: PersonSpec[]) {
  const people = PEOPLE.map((p) => replace.find((r) => r.handle === p.handle) ?? p);
  return buildSeed({ ...input, people });
}
