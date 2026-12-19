import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supabaseStore } from "@/lib/data/store";
import { supabaseProfileReader, supabaseSharingStore, type SharingStore } from "@/lib/sharing/store";
import { admin, anon, createUser, deleteUsers, runId, tid, type TestUser } from "./helpers";

describe("sharing store", () => {
  let A: TestUser, F: TestUser;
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
    sA = supabaseSharingStore(A.client, A.id);
    sF = supabaseSharingStore(F.client, F.id);
    games = supabaseStore(A.client, "games", A.id);
    handleA = (await sA.myProfile()).handle;
    g1 = tid("g");
    g2 = tid("g");
    g3 = tid("g");
  });

  afterAll(async () => {
    await deleteUsers([A, F]);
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
});
