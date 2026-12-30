import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supabaseStore } from "@/lib/data/store";
import type { Trip } from "@/lib/trips/model";
import { supabaseTripStore } from "@/lib/trips/store";
import { supabaseProfileReader, supabaseSharingStore, type SharingStore } from "@/lib/sharing/store";
import { admin, anon, createUser, deleteUsers, runId, tid, type TestUser } from "./helpers";

describe("sharing store", () => {
  let A: TestUser, F: TestUser, E: TestUser;
  let sA: SharingStore, sF: SharingStore;
  let games: ReturnType<typeof supabaseStore>;
  let g1: string, g2: string, g3: string;
  let handleA: string;

  const visibilityOf = async (id: string) => {
    const r = await admin().from("games").select("visibility").eq("user_id", A.id).eq("id", id).single();
    expect(r.error).toBeNull();
    return r.data?.visibility;
  };

  beforeAll(async () => {
    A = await createUser("sst-a");
    F = await createUser("sst-f");
    E = await createUser("sst-e");
    sA = supabaseSharingStore(A.client, A.id);
    sF = supabaseSharingStore(F.client, F.id);
    games = supabaseStore(A.client, "games", A.id);
    handleA = (await sA.myProfile()).handle;
    g1 = tid("g");
    g2 = tid("g");
    g3 = tid("g");
  });

  afterAll(async () => {
    await deleteUsers([A, F, E]);
  });

  it("visibility survives saves", async () => {
    await games.putOne({ id: g1, title: "One" });
    expect(await visibilityOf(g1)).toBe("private");
    await sA.setVisibility("games", [g1], "friends");
    await sA.setVisibility("games", [], "public");
    expect(await visibilityOf(g1)).toBe("friends");
    await games.putOne({ id: g1, title: "One again" });
    expect(await visibilityOf(g1)).toBe("friends");

    await sA.setDefaultVisibility("games", "public");
    await games.putAll([{ id: g1, title: "One" }, { id: g2, title: "Two", score: 7, hours: 5 }, { id: g3, title: "Three", visibility: "private" }]);
    expect(await visibilityOf(g1)).toBe("friends");
    expect(await visibilityOf(g2)).toBe("public");
    expect(await visibilityOf(g3)).toBe("private");

    const loaded = await games.load();
    expect(loaded.find((g) => g.id === g1)?.visibility).toBe("friends");
    expect(loaded.find((g) => g.id === g2)?.visibility).toBe("public");
  });

  it("setVisibility covers a big library in batches", async () => {
    // F's movies, so the other cases' games are untouched. 320 ids is over two batches.
    const movies = supabaseStore(F.client, "movies", F.id);
    const ids = Array.from({ length: 320 }, () => tid("m"));
    await movies.putAll(ids.map((id, i) => ({ id, title: `Movie ${i}` })));
    await sF.setVisibility("movies", ids, "friends");
    const r = await admin().from("movies").select("visibility").eq("user_id", F.id).in("id", ids.slice(0, 1)).single();
    expect(r.data?.visibility).toBe("friends");
    const all = await movies.load();
    expect(all.filter((m) => ids.includes(m.id) && m.visibility === "friends")).toHaveLength(320);
    await movies.delMany(ids);
  });

  it("profile", async () => {
    expect(await sA.updateProfile({ handle: "taken one" })).toBe("invalid");
    expect(await sA.updateProfile({ handle: (await sF.myProfile()).handle })).toBe("taken");
    const fresh = `new_${runId}`;
    expect(await sA.updateProfile({ handle: fresh })).toBe("ok");
    expect((await sA.myProfile()).handle).toBe(fresh);
    handleA = fresh;
  });

  it("friends", async () => {
    expect(await sF.requestFriend(handleA)).toBe("pending");
    expect(await sA.friends()).toMatchObject([{ userId: F.id, status: "pending", incoming: true }]);
    await sA.respondFriend(F.id, true);
    expect(await sA.friends()).toMatchObject([{ userId: F.id, status: "accepted" }]);
    expect(await sF.friends()).toMatchObject([{ userId: A.id, status: "accepted" }]);
    expect(await sF.requestFriend("nobody_here")).toBe("not_found");
    expect(await sF.requestFriend((await sF.myProfile()).handle)).toBe("self");
    await sA.removeFriend(F.id);
    expect(await sA.friends()).toEqual([]);
    expect(await sF.friends()).toEqual([]);
  });

  it("library sharing", async () => {
    // A library with no settings or rules yet.
    expect(await sA.librarySharing("books")).toEqual({ defaultVisibility: "private", rules: { friends: [], public: [] } });
    await sA.setShareRules("games", "friends", ["score", "title"]);
    await sA.setDefaultVisibility("games", "friends");
    expect(await sA.librarySharing("games")).toEqual({ defaultVisibility: "friends", rules: { friends: ["score"], public: [] } });
    const fields = await sA.shareableFields("games");
    expect(fields.find((f) => f.field === "title")?.locked).toBe(true);
    expect(fields.some((f) => f.field === "price")).toBe(false);
    const keyOf = (field: string) => fields.find((f) => f.field === field)?.key;
    expect(keyOf("title")).toBe("title");
    expect(keyOf("release_date")).toBe("releaseDate");
    expect(keyOf("platform_id")).toBe("platform");
    expect(fields.findIndex((f) => !f.locked)).toBeGreaterThan(fields.map((f) => f.locked).lastIndexOf(true));
  });

  it("reader", async () => {
    await sA.updateProfile({ isPublic: true });
    await sA.setShareRules("games", "public", ["score"]);

    const reader = supabaseProfileReader(anon());
    expect(await reader.profileByHandle(handleA)).toMatchObject({ userId: A.id, isPublic: true });
    const items = await reader.sharedItems("games", A.id);
    expect(items.map((x) => x.item.id)).toEqual([g2]);
    const [shared] = items;
    expect(shared.audience).toBe("public");
    expect(shared.item).toMatchObject({ id: g2, title: "Two", score: 7 });
    for (const k of ["owned", "price", "hours", "visibility", "extra"]) expect(shared.item).not.toHaveProperty(k);

    // A friend gets the friends rules, and the friends-only game too.
    expect(await sF.requestFriend(handleA)).toBe("pending");
    await sA.respondFriend(F.id, true);
    const asFriend = await supabaseProfileReader(F.client).sharedItems("games", A.id);
    expect(asFriend.map((x) => x.item.id).sort()).toEqual([g1, g2].sort());
    const friendsView = asFriend.find((x) => x.item.id === g2);
    expect(friendsView?.audience).toBe("friends");
    expect(friendsView?.item).toMatchObject({ title: "Two", score: 7 });
    expect(friendsView?.item).not.toHaveProperty("hours");
  });

  describe("profile cards and search", () => {
    let O: TestUser;
    let sO: SharingStore;
    let oGame: string;

    beforeAll(async () => {
      O = await createUser("sst-o");
      sO = supabaseSharingStore(O.client, O.id);
      oGame = tid("g");
      await supabaseStore(O.client, "games", O.id).putOne({ id: oGame, title: "Owned by O" });
    });

    afterAll(async () => {
      await deleteUsers([O]);
    });

    it("setCard and myCard round-trip", async () => {
      expect(await sO.myCard("games")).toBeNull();
      expect(await sO.setCard("games", { featuredId: oGame, stats: ["count:", "avg:score"] })).toBe("ok");
      expect(await sO.myCard("games")).toEqual({ featuredId: oGame, stats: ["count:", "avg:score"] });
      expect(await sO.setCard("games", { featuredId: null, stats: [] })).toBe("ok");
      expect(await sO.myCard("games")).toEqual({ featuredId: null, stats: [] });
      expect(await sO.myCard("books")).toBeNull();
    });

    it("setCard with another user's game is not_found", async () => {
      expect(await sO.setCard("games", { featuredId: g2, stats: [] })).toBe("not_found");
    });

    it("reader.cards returns a friend's card; sharedItemsOf takes several owners", async () => {
      await sO.updateProfile({ isPublic: false });
      expect(await sF.requestFriend((await sO.myProfile()).handle)).toBe("pending");
      await sO.respondFriend(F.id, true);
      await sO.setCard("games", { featuredId: oGame, stats: ["count:"] });
      const reader = supabaseProfileReader(F.client);
      const cards = await reader.cards("games", [O.id, E.id]);
      expect(cards.get(O.id)).toEqual({ featuredId: oGame, stats: ["count:"] });
      expect(cards.has(E.id)).toBe(false);
      expect((await reader.cards("games", [])).size).toBe(0);

      // A is public with g2 shared by the "reader" case above.
      const both = await reader.sharedItemsOf("games", [A.id, O.id]);
      expect([...both.keys()].sort()).toEqual([A.id, O.id].sort());
      expect(both.get(A.id)?.map((x) => x.item.id)).toContain(g2);
      expect(both.get(O.id)).toEqual([]);
      expect((await reader.sharedItemsOf("games", [])).size).toBe(0);
    });

    it("searchProfiles finds public profiles only and escapes wildcards", async () => {
      const reader = supabaseProfileReader(E.client);
      const handleO = (await sO.myProfile()).handle;
      const nameO = `Zorbulax ${runId}`;
      await sO.updateProfile({ displayName: nameO, isPublic: true });
      expect((await reader.searchProfiles(handleO.slice(1, -1))).map((p) => p.userId)).toContain(O.id);
      expect((await reader.searchProfiles("zorbulax")).map((p) => p.userId)).toEqual([O.id]);
      expect(await reader.searchProfiles("z")).toEqual([]);

      await sO.updateProfile({ isPublic: false });
      expect((await reader.searchProfiles("zorbulax")).map((p) => p.userId)).toEqual([]);
      await sO.updateProfile({ isPublic: true });

      expect(await reader.searchProfiles("zor%")).toEqual([]);
      expect(await reader.searchProfiles("z_rbulax")).toEqual([]);
      expect(await reader.searchProfiles("%%")).toEqual([]);
    });
  });

  describe("a big shared library", () => {
    let P: TestUser;

    beforeAll(async () => {
      P = await createUser("sst-p");
    });

    afterAll(async () => {
      await deleteUsers([P]);
    });

    it("sharedItemsOf reads past the API's row cap", async () => {
      await supabaseSharingStore(P.client, P.id).updateProfile({ isPublic: true });
      const ids = Array.from({ length: 1001 }, () => tid("g"));
      const inserted = await admin().from("games").insert(ids.map((id, i) => ({ user_id: P.id, id, title: `Game ${i}`, visibility: "public" })));
      expect(inserted.error).toBeNull();
      const got = (await supabaseProfileReader(anon()).sharedItemsOf("games", [P.id])).get(P.id) ?? [];
      expect(got).toHaveLength(ids.length);
      expect(got.map((x) => x.item.id).sort()).toEqual([...ids].sort());
    });
  });

  describe("trips", () => {
    let T: string;
    let base: Trip;
    let sE: SharingStore;
    let tripsA: ReturnType<typeof supabaseTripStore>;
    let tripsE: ReturnType<typeof supabaseTripStore>;

    const tripRow = async () => {
      const r = await admin().from("trips").select("visibility,name").eq("id", T).single();
      expect(r.error).toBeNull();
      return r.data;
    };

    beforeAll(async () => {
      T = tid("t");
      base = { id: T, name: "Japan", start: "2027-05-03", end: "2027-05-12", budget: 900, currency: "USD", subtitle: "Spring" };
      sE = supabaseSharingStore(E.client, E.id);
      tripsA = supabaseTripStore(A.client, A.id);
      tripsE = supabaseTripStore(E.client, E.id);
    });

    it("visibility survives saves", async () => {
      await tripsA.upsert("trips", [base]);
      expect((await tripRow())?.visibility).toBe("private");
      await sA.setTripVisibility(T, "friends");
      await tripsA.upsert("trips", [{ ...base, name: "Japan 2" }]);
      expect((await tripRow())?.visibility).toBe("friends");
      const T2 = tid("t");
      await tripsA.upsert("trips", [{ ...base, visibility: "friends" }, { id: T2, name: "Peru", visibility: "public" }, { id: tid("t"), name: "Chile" }]);
      expect((await tripRow())?.visibility).toBe("friends");
      const r2 = await admin().from("trips").select("visibility").eq("id", T2).single();
      expect(r2.data?.visibility).toBe("public");
      await tripsA.remove("trips", [T2]);
    });

    it("only the owner changes visibility", async () => {
      const share = await admin().from("trip_shares").insert({ trip_id: T, user_id: E.id, role: "editor" });
      expect(share.error).toBeNull();
      await tripsE.upsert("trips", [{ ...base, name: "Japan edited", visibility: "public" }]);
      expect(await tripRow()).toEqual({ visibility: "friends", name: "Japan edited" });
      await expect(sE.setTripVisibility(T, "public")).rejects.toThrow("Only the trip's owner");
      expect((await tripRow())?.visibility).toBe("friends");
    });

    it("rules and settings", async () => {
      const fields = await sA.tripShareableFields("trip_cards");
      expect(fields.find((f) => f.field === "lat")?.key).toBe("loc");
      expect(fields.some((f) => f.field === "price")).toBe(false);
      expect(fields.find((f) => f.field === "title")?.locked).toBe(true);

      const fresh = tid("t");
      await tripsA.upsert("trips", [{ id: fresh, name: "Fresh" }]);
      const defaults = { dateMode: "hidden", hiddenCardTypes: ["lodging"] };
      expect(await sA.tripSharing(fresh)).toEqual({
        saved: false,
        rules: { friends: { trips: [], trip_cards: [] }, public: { trips: [], trip_cards: [] } },
        settings: { friends: defaults, public: defaults },
      });
      // Rules all empty but a settings row: saved (the owner shares only the name).
      await sA.setTripShareRules(fresh, "friends", "trip_cards", []);
      expect((await sA.tripSharing(fresh)).saved).toBe(false);
      await sA.setTripShareSettings(fresh, "friends", { dateMode: "hidden", hiddenCardTypes: ["lodging"] });
      expect((await sA.tripSharing(fresh)).saved).toBe(true);
      await tripsA.remove("trips", [fresh]);

      await sA.setTripShareRules(T, "friends", "trips", ["subtitle", "name"]);
      await sA.setTripShareRules(T, "friends", "trip_cards", ["region", "lat", "title"]);
      await sA.setTripShareRules(T, "public", "trip_cards", ["region"]);
      await sA.setTripShareSettings(T, "friends", { dateMode: "month", hiddenCardTypes: [] });
      const got = await sA.tripSharing(T);
      expect(got.saved).toBe(true);
      expect(got.rules.friends.trips).toEqual(["subtitle"]);
      expect([...got.rules.friends.trip_cards].sort()).toEqual(["lat", "region"]);
      expect(got.rules.public).toEqual({ trips: [], trip_cards: ["region"] });
      expect(got.settings).toEqual({ friends: { dateMode: "month", hiddenCardTypes: [] }, public: defaults });
    });

    it("reader", async () => {
      await tripsA.upsert("cards", [
        { id: tid("c"), trip: T, title: "Temple", type: "place", status: "idea", region: "Kyoto", price: 5, notes: "n", loc: { lat: 35, lng: 135 }, order: 1 },
        { id: tid("c"), trip: T, title: "Hotel", type: "lodging", status: "idea", order: 2 },
      ]);
      await sA.setTripShareSettings(T, "friends", { dateMode: "exact", hiddenCardTypes: ["lodging"] });

      const mine = (await supabaseProfileReader(F.client).sharedTrips(A.id)).find((x) => x.trip.id === T);
      expect(mine).toMatchObject({ audience: "friends", dateMode: "exact", trip: { id: T, subtitle: "Spring", start: "2027-05-03", end: "2027-05-12", dayCount: 10 } });
      for (const k of ["budget", "companions", "currency", "visibility"]) expect(mine?.trip).not.toHaveProperty(k);
      expect(mine?.cards.map((c) => c.title)).toEqual(["Temple"]);
      expect(mine?.cards[0]).toMatchObject({ region: "Kyoto", loc: { lat: 35, lng: 135 } });
      for (const k of ["price", "notes"]) expect(mine?.cards[0]).not.toHaveProperty(k);

      expect(await supabaseProfileReader(anon()).sharedTrips(A.id)).toEqual([]);
    });
  });
});
