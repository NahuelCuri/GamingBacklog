import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/db/types";
import { memoryProfileReader, memorySharingStore, normalizeHandle, supabaseProfileReader, type Profile, type SharedItem } from "./store";

const person = (handle: string, userId = handle): Profile => ({ userId, handle, displayName: null, isPublic: false });

describe("normalizeHandle", () => {
  it("lowercases and trims", () => expect(normalizeHandle(" Nahu_1 ")).toBe("nahu_1"));
  it("rejects what the database would", () => {
    expect(normalizeHandle("ab")).toBeNull();
    expect(normalizeHandle("a-b")).toBeNull();
    expect(normalizeHandle("a".repeat(21))).toBeNull();
  });
});

describe("memorySharingStore", () => {
  it("requestFriend finds, rejects self and unknown handles", async () => {
    const s = memorySharingStore({ people: [person("friend_1")] });
    expect(await s.requestFriend("nobody_here")).toBe("not_found");
    expect(await s.requestFriend(s.state.profile.handle)).toBe("self");
    expect(await s.requestFriend("Friend_1")).toBe("pending");
    expect(await s.friends()).toMatchObject([{ userId: "friend_1", status: "pending", incoming: false }]);
    await s.respondFriend("friend_1", true);
    expect((await s.friends())[0].status).toBe("accepted");
    await s.removeFriend("friend_1");
    expect(await s.friends()).toEqual([]);
  });

  it("requestFriend to someone who already asked accepts, like the database", async () => {
    const them = person("asker_1");
    const s = memorySharingStore({ people: [them], friends: [{ ...them, status: "pending", incoming: true }] });
    expect(await s.requestFriend("asker_1")).toBe("accepted");
    expect(await s.friends()).toMatchObject([{ userId: "asker_1", status: "accepted", incoming: false }]);
  });

  it("updateProfile rejects a bad handle and keeps the profile", async () => {
    const s = memorySharingStore({ people: [person("taken_one")] });
    expect(await s.updateProfile({ handle: "taken one" })).toBe("invalid");
    expect(await s.updateProfile({ handle: "taken_one" })).toBe("taken");
    expect(await s.updateProfile({ handle: "fresh_one", isPublic: true })).toBe("ok");
    expect(await s.myProfile()).toMatchObject({ handle: "fresh_one", isPublic: true });
  });

  it("library settings default to private with no rules", async () => {
    const s = memorySharingStore();
    expect(await s.librarySharing("games")).toEqual({ defaultVisibility: "private", rules: { friends: [], public: [] } });
  });

  it("shareableFields returns the item field key", async () => {
    const s = memorySharingStore({
      fields: {
        games: [{ field: "release_date", key: "releaseDate", locked: false, defaultFriends: true, defaultPublic: false }],
        books: [],
        movies: [],
      },
    });
    expect(await s.shareableFields("games")).toMatchObject([{ field: "release_date", key: "releaseDate" }]);
  });
});

describe("memoryProfileReader", () => {
  it("finds profiles and items by owner", async () => {
    const r = memoryProfileReader({
      profiles: [person("owner_1", "u1")],
      items: { games: [{ ownerId: "u1", collection: "games", audience: "public", item: { id: "g" } }] },
    });
    expect(await r.profileByHandle("OWNER_1")).toMatchObject({ userId: "u1" });
    expect(await r.profileByHandle("x")).toBeNull();
    expect(await r.sharedItems("games", "u1")).toEqual([{ audience: "public", item: { id: "g" } }]);
    expect(await r.sharedItems("books", "u1")).toEqual([]);
  });

  it("sharedTrips filters by owner and drops ownerId", async () => {
    const shared = { audience: "friends" as const, dateMode: "month" as const, trip: { id: "t", name: "Rome" }, cards: [] };
    const r = memoryProfileReader({ trips: [{ ...shared, ownerId: "u1" }, { ...shared, trip: { id: "t2", name: "Oslo" }, ownerId: "u2" }] });
    expect(await r.sharedTrips("u1")).toEqual([shared]);
    expect(await r.sharedTrips("nobody")).toEqual([]);
  });
});

describe("memorySharingStore trips", () => {
  const lockedTitle = { field: "title", key: "title", locked: true, defaultFriends: false, defaultPublic: false };
  const region = { field: "region", key: "region", locked: false, defaultFriends: true, defaultPublic: true };

  it("tripSharing gives the defaults for a fresh trip", async () => {
    const s = memorySharingStore();
    expect(await s.tripSharing("t1")).toEqual({
      saved: false,
      rules: { friends: { trips: [], trip_cards: [] }, public: { trips: [], trip_cards: [] } },
      settings: {
        friends: { dateMode: "hidden", hiddenCardTypes: ["lodging"] },
        public: { dateMode: "hidden", hiddenCardTypes: ["lodging"] },
      },
    });
  });

  it("setTripShareRules drops locked fields and tripSharing returns what was saved", async () => {
    const s = memorySharingStore({ tripFields: { trips: [], trip_cards: [lockedTitle, region] } });
    await s.setTripShareRules("t1", "friends", "trip_cards", ["title", "region"]);
    await s.setTripShareSettings("t1", "friends", { dateMode: "exact", hiddenCardTypes: [] });
    const got = await s.tripSharing("t1");
    expect(got.saved).toBe(true);
    expect(got.rules.friends.trip_cards).toEqual(["region"]);
    expect(got.rules.public.trip_cards).toEqual([]);
    expect(got.settings.friends).toEqual({ dateMode: "exact", hiddenCardTypes: [] });
    expect(got.settings.public.dateMode).toBe("hidden");
    await s.setTripVisibility("t1", "friends");
    expect(s.state.tripVisibility).toEqual({ t1: "friends" });
  });

  it("a trip with only a settings row (sharing nothing but the name) counts as saved", async () => {
    const s = memorySharingStore();
    await s.setTripShareSettings("t2", "friends", { dateMode: "hidden", hiddenCardTypes: ["lodging"] });
    expect((await s.tripSharing("t2")).saved).toBe(true);
  });
});

describe("profile cards (memory)", () => {
  it("myCard / setCard round-trip with copies", async () => {
    const s = memorySharingStore();
    expect(await s.myCard("games")).toBeNull();
    const card = { featuredId: "g1", stats: ["count:"] };
    expect(await s.setCard("games", card)).toBe("ok");
    card.stats.push("avg:score");
    const got = await s.myCard("games");
    expect(got).toEqual({ featuredId: "g1", stats: ["count:"] });
    got?.stats.push("x");
    expect(await s.myCard("games")).toEqual({ featuredId: "g1", stats: ["count:"] });
    expect(await s.myCard("books")).toBeNull();
  });

  it("reader cards and sharedItemsOf", async () => {
    const item = (id: string): SharedItem => ({ audience: "friends", item: { id, title: id } });
    const r = memoryProfileReader({
      items: { x: [{ ownerId: "u1", collection: "games", ...item("a") }, { ownerId: "u2", collection: "books", ...item("b") }] },
      cards: [{ ownerId: "u1", collection: "games", featuredId: "a", stats: ["count:"] }],
    });
    expect([...(await r.cards("games", ["u1", "u2"])).keys()]).toEqual(["u1"]);
    expect((await r.cards("games", [])).size).toBe(0);
    const m = await r.sharedItemsOf("games", ["u1", "u2"]);
    expect([...m.keys()]).toEqual(["u1", "u2"]);
    expect(m.get("u1")?.map((x) => x.item.id)).toEqual(["a"]);
    expect(m.get("u2")).toEqual([]);
  });

  it("searchProfiles: public only, handle or name, 2+ characters", async () => {
    const p = (handle: string, displayName: string | null, isPublic: boolean): Profile => ({ userId: handle, handle, displayName, isPublic });
    const r = memoryProfileReader({ profiles: [p("zed_one", null, true), p("bob_x", "Zeddie Q", true), p("zed_hidden", null, false), p("other", null, true)] });
    expect((await r.searchProfiles("ZED")).map((x) => x.handle)).toEqual(["bob_x", "zed_one"]);
    expect(await r.searchProfiles("z")).toEqual([]);
    expect(await r.searchProfiles(" z ")).toEqual([]);
  });
});

describe("supabaseProfileReader", () => {
  it("sharedItemsOf reads every page", async () => {
    const rows = Array.from({ length: 503 }, (_, i) => ({ id: `b${i}`, user_id: "ana", audience: "friends", title: `Book ${i}` }));
    const asked: string[] = [];
    // The real client over a fake network: each answer is the page its query asks for.
    const fetch = async (input: RequestInfo | URL) => {
      const query = new URL(input instanceof Request ? input.url : input).searchParams;
      const from = Number(query.get("offset"));
      const limit = Number(query.get("limit"));
      asked.push(`${from}-${from + limit - 1} by ${query.get("order")}`);
      return new Response(JSON.stringify(rows.slice(from, from + limit)), { headers: { "content-type": "application/json" } });
    };
    const sb = createClient<Database>("http://localhost:54321", "anon-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch } });

    const got = await supabaseProfileReader(sb).sharedItemsOf("books", ["ana"]);
    expect(got.get("ana")?.map((x) => x.item.id)).toEqual(rows.map((r) => r.id));
    expect(asked).toEqual(["0-499 by user_id.asc,id.asc", "500-999 by user_id.asc,id.asc"]);
  });
});
