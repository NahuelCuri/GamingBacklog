import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { metric } from "@/lib/collection/stats";
import type { Item } from "@/lib/collection/types";
import { buildCard, CARD_DEFAULTS, cardStats, statKey } from "./cards";
import { SHARED_COLLECTIONS, type ShareableField } from "./store";

const field = (key: string): ShareableField => ({ field: key, key, locked: false, defaultFriends: false, defaultPublic: false });
const fields = (...keys: string[]) => keys.map(field);
const GAMES = ["title", "status", "score", "hours", "hltb", "platform"];

describe("statKey and defaults", () => {
  for (const c of SHARED_COLLECTIONS) {
    it(`${c}: keys are unique and defaults exist`, () => {
      const keys = COLLECTIONS[c].stats.summary.map(statKey);
      expect(new Set(keys).size).toBe(keys.length);
      for (const k of CARD_DEFAULTS[c].stats) expect(keys).toContain(k);
    });
  }
  it("names the keys", () => {
    const keys = COLLECTIONS.games.stats.summary.map(statKey);
    expect(keys).toContain("count:");
    expect(keys).toContain("statusCount:played");
    expect(keys).toContain("sum:hltb");
  });
});

describe("cardStats", () => {
  const labels = (c: "games" | "books" | "movies", f: ShareableField[]) => cardStats(COLLECTIONS[c], f).map((s) => s.label);
  it("games: no Owned or Cost / hour", () => {
    const l = labels("games", fields(...GAMES));
    expect(l).toEqual(expect.arrayContaining(["Played", "Hours tracked", "Avg score"]));
    expect(l).not.toContain("Owned");
    expect(l).not.toContain("Cost / hour");
    expect(labels("games", fields(...GAMES, "owned", "price"))).not.toContain("Cost / hour");
  });
  it("games without hours: no Hours tracked or Pace vs HLTB", () => {
    const l = labels("games", fields("title", "status", "score", "hltb"));
    expect(l).not.toContain("Hours tracked");
    expect(l).not.toContain("Pace vs HLTB");
  });
  it("books: Pages / day", () => {
    expect(labels("books", fields("title", "status", "pages", "score", "started", "finished"))).toContain("Pages / day");
  });
});

describe("buildCard", () => {
  const cfg = COLLECTIONS.games;
  const games: Item[] = [
    { id: "a", title: "Zelda", status: "playing", score: 9, hours: 40 },
    { id: "b", title: "Alan Wake", status: "playing", score: 7, hours: 10 },
    { id: "c", title: "Hades", status: "played", score: 8, hours: 20 },
  ];

  it("uses a chosen featured item", () => {
    expect(buildCard("games", cfg, { featuredId: "c", stats: [] }, games).featured).toEqual({ item: games[2], auto: false });
  });
  it("falls back to the first current item by title when the chosen one isn't visible", () => {
    expect(buildCard("games", cfg, { featuredId: "gone", stats: [] }, games).featured).toEqual({ item: games[1], auto: true });
    expect(buildCard("games", cfg, null, games).featured?.item.id).toBe("b");
  });
  it("is null with nothing current", () => {
    expect(buildCard("games", cfg, null, [games[2]]).featured).toBeNull();
  });

  it("null card gets the default stats", () => {
    expect(buildCard("games", cfg, null, games).stats.map((s) => s.key)).toEqual(CARD_DEFAULTS.games.stats);
  });
  it("skips unknown and money keys", () => {
    const keys = ["nope:x", "perUnit:price", "statusCount:played"];
    expect(buildCard("games", cfg, { featuredId: null, stats: keys }, games).stats.map((s) => s.key)).toEqual(["statusCount:played"]);
  });
  it("drops a stat whose field no item has, keeps count", () => {
    const noHours: Item[] = games.map(({ hours: _h, ...rest }) => rest);
    const card = { featuredId: null, stats: ["count:", "sum:hours", "avg:score"] };
    expect(buildCard("games", cfg, card, noHours).stats.map((s) => s.key)).toEqual(["count:", "avg:score"]);
    expect(buildCard("games", cfg, card, []).stats.map((s) => s.key)).toEqual(["count:"]);
  });
  it("values match metric", () => {
    const card = { featuredId: null, stats: ["sum:hours", "avg:score"] };
    const spec = (k: string) => cfg.stats.summary.find((s) => statKey(s) === k)!;
    expect(buildCard("games", cfg, card, games).stats.map((s) => s.value)).toEqual([
      metric(cfg, games, spec("sum:hours")).value,
      metric(cfg, games, spec("avg:score")).value,
    ]);
  });
});
