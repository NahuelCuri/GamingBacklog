import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/collection/types";
import { previewShared } from "./preview";
import type { LibrarySharing, ShareableField } from "./store";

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
