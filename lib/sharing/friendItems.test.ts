import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { buildFriendIndex, friendName, friendScore, friendsWith, friendVerb } from "./friendItems";
import type { Friend, SharedCollection, SharedItem } from "./store";

const friend = (userId: string, over: Partial<Friend> = {}): Friend => ({ userId, handle: userId, displayName: null, status: "accepted", incoming: false, ...over });
const shared = (...items: Item[]): SharedItem[] => items.map((item) => ({ audience: "friends", item }));

/** Who matches `mine`, given each friend's items. */
function match(c: SharedCollection, mine: Item, theirs: Record<string, Item[]>, friends = Object.keys(theirs).map((id) => friend(id))) {
  const cfg = COLLECTIONS[c];
  const index = buildFriendIndex(cfg, friends, new Map(Object.entries(theirs).map(([id, items]) => [id, shared(...items)])));
  return friendsWith(c, cfg, index, mine);
}
const who = (c: SharedCollection, mine: Item, theirs: Record<string, Item[]>, friends?: Friend[]) => match(c, mine, theirs, friends).map((e) => e.friend.userId);

describe("friendsWith", () => {
  it("matches titles ignoring case and spacing", () => {
    expect(who("games", { id: "m", title: "  Outer   Wilds " }, { ana: [{ id: "1", title: "outer wilds" }], bo: [{ id: "2", title: "Outer Worlds" }] })).toEqual(["ana"]);
  });

  it("an empty title matches nothing", () => {
    expect(who("games", { id: "m", title: "  " }, { ana: [{ id: "1", title: "" }] })).toEqual([]);
  });

  it("leaves pending friends out", () => {
    const mine = { id: "m", title: "Hades" };
    const theirs = { ana: [{ id: "1", title: "Hades" }], bo: [{ id: "2", title: "Hades" }] };
    expect(who("games", mine, theirs, [friend("ana"), friend("bo", { status: "pending", incoming: true })])).toEqual(["ana"]);
  });

  it("movies need the same type", () => {
    const theirs = {
      ana: [{ id: "1", title: "Fargo", type: " series " }],
      bo: [{ id: "2", title: "Fargo", type: "Movie" }],
      cy: [{ id: "3", title: "Fargo" }],
    };
    expect(who("movies", { id: "m", title: "Fargo", type: "Series" }, theirs)).toEqual(["ana"]);
    expect(who("movies", { id: "m", title: "Fargo" }, theirs)).toEqual(["cy"]);
  });

  it("books need the same author when both have one", () => {
    const theirs = {
      ana: [{ id: "1", title: "Emma", author: " jane   AUSTEN " }],
      bo: [{ id: "2", title: "Emma", author: "Someone Else" }],
      cy: [{ id: "3", title: "Emma" }],
    };
    expect(who("books", { id: "m", title: "Emma", author: "Jane Austen" }, theirs)).toEqual(["ana", "cy"]);
    expect(who("books", { id: "m", title: "Emma" }, theirs)).toEqual(["ana", "bo", "cy"]);
  });

  it("gives one entry per friend, the best-ranked copy", () => {
    const got = match("games", { id: "m", title: "Hades" }, {
      ana: [
        { id: "1", title: "Hades", status: "backlog" },
        { id: "2", title: "Hades", status: "played" },
        { id: "3", title: "Hades", status: "playing" },
      ],
    });
    expect(got.map((e) => e.item.id)).toEqual(["2"]);
  });

  it("orders done, in progress, the rest; then by name", () => {
    const item = (status: string): Item[] => [{ id: status, title: "Hades", status }];
    const theirs = { a: item("backlog"), b: item("playing"), c: item("played"), d: item("played") };
    const friends = [friend("a"), friend("b"), friend("c", { displayName: "Zoe" }), friend("d", { displayName: "Ana" })];
    expect(who("games", { id: "m", title: "Hades" }, theirs, friends)).toEqual(["d", "c", "b", "a"]);
  });
});

describe("friendVerb", () => {
  it.each<[SharedCollection, string, string]>([
    ["games", "playing", "is playing this"],
    ["games", "played", "played this"],
    ["games", "backlog", "has this in their backlog"],
    ["books", "reading", "is reading this"],
    ["books", "finished", "finished this"],
    ["books", "paused", "paused this"],
    ["books", "dropped", "dropped this"],
    ["books", "backlog", "has this in their backlog"],
    ["movies", "watching", "is watching this"],
    ["movies", "completed", "watched this"],
    ["movies", "dropped", "dropped this"],
    ["movies", "backlog", "has this in their backlog"],
  ])("%s %s", (c, status, verb) => expect(friendVerb(c, status)).toBe(verb));

  it("a status that isn't shared or known reads 'has this'", () => {
    for (const c of ["games", "books", "movies"] as const) {
      for (const status of [undefined, null, "", "other", "toString"]) expect(friendVerb(c, status)).toBe("has this");
    }
  });
});

describe("friendScore", () => {
  it.each<[unknown, string | null]>([
    [9, "9/10"],
    [7.5, "7.5/10"],
    [0, "0/10"],
    [undefined, null],
    [null, null],
    ["", null],
    ["great", null],
    [NaN, null],
  ])("games %s", (score, text) => expect(friendScore(COLLECTIONS.games, { id: "1", score })).toBe(text));

  it("movies read the rating", () => {
    expect(friendScore(COLLECTIONS.movies, { id: "1", rating: 8 })).toBe("8/10");
    expect(friendScore(COLLECTIONS.movies, { id: "1", score: 8 })).toBeNull();
  });
});

describe("friendName", () => {
  it("falls back to the handle", () => {
    expect(friendName(friend("ana_1", { displayName: "Ana" }))).toBe("Ana");
    expect(friendName(friend("ana_1"))).toBe("@ana_1");
  });
});
