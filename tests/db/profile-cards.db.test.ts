import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, tid, type TestUser } from "./helpers";

// Sharing S8a (docs/SHARING_PLAN.md): profile_cards, readable by whoever can
// read the person's profile, written only by its owner.

type Card = { user_id: string; collection: string; featured_id: string | null; stats: string[]; updated_at: string };

describe("profile cards", () => {
  let O: TestUser, F: TestUser, S: TestUser, P: TestUser;
  let gO: string, gO2: string, gF: string, bO: string;

  async function handleOf(u: TestUser): Promise<string> {
    const r = await admin().from("profiles").select("handle").eq("user_id", u.id).single();
    expect(r.error).toBeNull();
    return r.data!.handle as string;
  }

  async function setPublic(u: TestUser, isPublic: boolean) {
    const r = await u.client.from("profiles").update({ is_public: isPublic }).eq("user_id", u.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  }

  async function addGame(u: TestUser, id: string) {
    const r = await u.client.from("games").insert({ id, user_id: u.id, title: id });
    expect(r.error).toBeNull();
  }

  async function saveCard(u: TestUser, card: Partial<Card>, collection = "games") {
    return u.client
      .from("profile_cards")
      .upsert({ user_id: u.id, collection, ...card }, { onConflict: "user_id,collection" })
      .select();
  }

  async function cardOf(client: SupabaseClient, owner: TestUser, collection = "games") {
    return client.from("profile_cards").select("*").eq("user_id", owner.id).eq("collection", collection);
  }

  beforeAll(async () => {
    O = await createUser("pc-o");
    F = await createUser("pc-f");
    S = await createUser("pc-s");
    P = await createUser("pc-p");

    const sent = await F.client.rpc("request_friend", { p_handle: await handleOf(O) });
    expect(sent.error).toBeNull();
    const acc = await O.client.rpc("respond_friend", { p_user: F.id, p_accept: true });
    expect(acc.error).toBeNull();
    // P asked O and is still pending.
    const pend = await P.client.rpc("request_friend", { p_handle: await handleOf(O) });
    expect(pend.error).toBeNull();

    gO = tid("g");
    gO2 = tid("g");
    gF = tid("g");
    bO = tid("b");
    await addGame(O, gO);
    await addGame(O, gO2);
    await addGame(F, gF);
    const b = await O.client.from("books").insert({ id: bO, user_id: O.id, title: "A book" });
    expect(b.error).toBeNull();

    const r = await saveCard(O, { featured_id: gO, stats: ["statusCount:played", "avg:score"] });
    expect(r.error).toBeNull();
  });

  afterAll(async () => {
    await deleteUsers([O, F, S, P]);
  });

  it("the owner inserts, updates and deletes their cards; updated_at moves", async () => {
    const before = await cardOf(O.client, O);
    expect(before.error).toBeNull();
    const first = (before.data as Card[])[0];
    expect(first.featured_id).toBe(gO);
    expect(first.stats).toEqual(["statusCount:played", "avg:score"]);

    const up = await saveCard(O, { featured_id: gO2, stats: ["count"] });
    expect(up.error).toBeNull();
    const after = (up.data as Card[])[0];
    expect(after.featured_id).toBe(gO2);
    expect(after.stats).toEqual(["count"]);
    expect(Date.parse(after.updated_at)).toBeGreaterThan(Date.parse(first.updated_at));

    const movie = await saveCard(O, {}, "movies");
    expect(movie.error).toBeNull();
    expect((movie.data as Card[])[0]).toMatchObject({ featured_id: null, stats: [] });
    const del = await O.client.from("profile_cards").delete().eq("user_id", O.id).eq("collection", "movies").select();
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);

    const back = await saveCard(O, { featured_id: gO, stats: ["statusCount:played", "avg:score"] });
    expect(back.error).toBeNull();
  });

  it("nobody writes someone else's card", async () => {
    const asF = await O.client.from("profile_cards").insert({ user_id: F.id, collection: "games" });
    expectDenied(asF);

    const upd = await F.client.from("profile_cards").update({ stats: [] }).eq("user_id", O.id).select();
    expectNoRows(upd);
    const del = await F.client.from("profile_cards").delete().eq("user_id", O.id).select();
    expectNoRows(del);
    expect((await cardOf(O.client, O)).data).toHaveLength(1);
  });

  it("private profile: a friend and a pending requester read the card; a stranger and anon don't", async () => {
    await setPublic(O, false);
    expect((await cardOf(F.client, O)).data).toHaveLength(1);
    expect((await cardOf(P.client, O)).data).toHaveLength(1);
    expectNoRows(await cardOf(S.client, O));
    expectNoRows(await cardOf(anon(), O));
  });

  it("public profile: a stranger and anon read the card but can't write it", async () => {
    await setPublic(O, true);
    try {
      expect((await cardOf(S.client, O)).data).toHaveLength(1);
      expect((await cardOf(anon(), O)).data).toHaveLength(1);

      expectNoRows(await S.client.from("profile_cards").update({ stats: [] }).eq("user_id", O.id).select());
      expectNoRows(await S.client.from("profile_cards").delete().eq("user_id", O.id).select());
      expectDenied(await anon().from("profile_cards").insert({ user_id: O.id, collection: "books" }));
      expectDenied(await anon().from("profile_cards").update({ stats: [] }).eq("user_id", O.id));
      expectDenied(await anon().from("profile_cards").delete().eq("user_id", O.id));

      const still = (await cardOf(O.client, O)).data as Card[];
      expect(still[0].stats).toEqual(["statusCount:played", "avg:score"]);
    } finally {
      await setPublic(O, false);
    }
  });

  it("the featured item must be the owner's own item in that collection", async () => {
    expect((await saveCard(O, { featured_id: gF })).error?.code).toBe("23503");
    expect((await saveCard(O, { featured_id: tid("missing") })).error?.code).toBe("23503");
    expect((await saveCard(O, { featured_id: bO })).error?.code).toBe("23503");
    expect((await saveCard(O, { featured_id: bO }, "books")).error).toBeNull();
    expect((await saveCard(O, { featured_id: null })).error).toBeNull();
    expect((await saveCard(O, { featured_id: gO })).error).toBeNull();
  });

  it("at most four stats, none null", async () => {
    expect((await saveCard(O, { stats: ["a", "b", "c", "d", "e"] })).error?.code).toBe("23514");
    const withNull = await O.client
      .from("profile_cards")
      .update({ stats: ["a", null] })
      .eq("user_id", O.id)
      .eq("collection", "games");
    expect(withNull.error?.code).toBe("23514");
    expect((await saveCard(O, { stats: ["a", "b", "c", "d"] })).error).toBeNull();
  });

  it("deleting the featured item leaves the stale id, with no error", async () => {
    const gone = tid("g");
    await addGame(O, gone);
    expect((await saveCard(O, { featured_id: gone })).error).toBeNull();
    const del = await O.client.from("games").delete().eq("user_id", O.id).eq("id", gone);
    expect(del.error).toBeNull();
    const card = (await cardOf(O.client, O)).data as Card[];
    expect(card[0].featured_id).toBe(gone);
  });
});
