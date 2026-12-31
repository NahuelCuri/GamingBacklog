import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LIBRARY_KEYS } from "@/config/libraries";
import { DEFAULT_PALETTE } from "@/config/palettes";
import { supabasePaletteStore } from "@/lib/palettes/store";
import type { DB } from "@/lib/supabase";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, type TestUser } from "./helpers";

// Palettes C3 (docs/PALETTES_PLAN.md): library_palettes is private to its owner,
// also from friends and when the owner's profile is public.

describe("library palettes", () => {
  let O: TestUser, F: TestUser, S: TestUser;

  const table = (client: SupabaseClient) => client.from("library_palettes");
  const row = (u: TestUser, collection = "games", palette = "pink") => ({ user_id: u.id, collection, palette });

  /** What is really stored for a user, past RLS. */
  async function stored(u: TestUser): Promise<Record<string, string>> {
    const r = await table(admin()).select("collection,palette").eq("user_id", u.id);
    expect(r.error).toBeNull();
    return Object.fromEntries((r.data ?? []).map((x) => [x.collection, x.palette]));
  }

  beforeAll(async () => {
    O = await createUser("lp-o");
    F = await createUser("lp-f");
    S = await createUser("lp-s");
    // F is O's friend, and O's profile is public.
    const profile = await O.client.from("profiles").update({ is_public: true }).eq("user_id", O.id).select("handle").single();
    expect(profile.error).toBeNull();
    const sent = await F.client.rpc("request_friend", { p_handle: profile.data!.handle });
    expect(sent.error).toBeNull();
    const accepted = await O.client.rpc("respond_friend", { p_user: F.id, p_accept: true });
    expect(accepted.error).toBeNull();
    const friends = await F.client.rpc("friend_list");
    expect(friends.data).toMatchObject([{ user_id: O.id, status: "accepted" }]);
  });
  afterAll(async () => {
    await deleteUsers([O, F, S]);
  });
  beforeEach(async () => {
    const r = await table(admin()).delete().in("user_id", [O.id, F.id, S.id]);
    expect(r.error).toBeNull();
  });

  it("the owner adds, changes and deletes; updated_at moves", async () => {
    const added = await table(O.client).insert(row(O)).select().single();
    expect(added.error).toBeNull();
    const changed = await table(O.client).update({ palette: "gold" }).eq("user_id", O.id).eq("collection", "games").select().single();
    expect(changed.error).toBeNull();
    expect(changed.data.palette).toBe("gold");
    expect(Date.parse(changed.data.updated_at)).toBeGreaterThan(Date.parse(added.data.updated_at));
    const gone = await table(O.client).delete().eq("user_id", O.id).select();
    expect(gone.data).toHaveLength(1);
    expect(await stored(O)).toEqual({});
  });

  it("takes every library", async () => {
    const r = await table(O.client).insert(LIBRARY_KEYS.map((k) => row(O, k)));
    expect(r.error).toBeNull();
    expect(Object.keys(await stored(O)).sort()).toEqual([...LIBRARY_KEYS].sort());
  });

  it.each([["a friend", () => F], ["a stranger, with the profile public", () => S]])("%s reads and changes nothing", async (_who, user) => {
    const other = user();
    expect((await table(O.client).insert(row(O))).error).toBeNull();
    expectNoRows(await table(other.client).select("*"));
    expectNoRows(await table(other.client).update({ palette: "gold" }).eq("user_id", O.id).select());
    expectNoRows(await table(other.client).delete().eq("user_id", O.id).select());
    expectDenied(await table(other.client).insert(row(O, "books")));
    expectDenied(await table(other.client).upsert(row(O, "games", "gold"), { onConflict: "user_id,collection" }));
    expect(await stored(O)).toEqual({ games: "pink" });
  });

  it("the owner can't hand a row to someone else", async () => {
    expect((await table(O.client).insert(row(O))).error).toBeNull();
    expectDenied(await table(O.client).update({ user_id: S.id }).eq("user_id", O.id));
    expect(await stored(O)).toEqual({ games: "pink" });
    expect(await stored(S)).toEqual({});
  });

  it("anonymous is denied everything", async () => {
    expect((await table(O.client).insert(row(O))).error).toBeNull();
    expectDenied(await table(anon()).select("*"));
    expectDenied(await table(anon()).insert(row(O, "books")));
    expectDenied(await table(anon()).update({ palette: "gold" }).eq("user_id", O.id));
    expectDenied(await table(anon()).delete().eq("user_id", O.id));
    expect(await stored(O)).toEqual({ games: "pink" });
  });

  it.each([
    ["an unknown library", "wines", "pink"],
    ["an empty key", "games", ""],
    ["uppercase", "games", "Pink"],
    ["CSS in the key", "games", "a;b"],
    ["21 letters", "games", "a".repeat(21)],
  ])("refuses %s", async (_what, collection, palette) => {
    expect((await table(O.client).insert(row(O, collection, palette))).error?.code).toBe("23514");
  });

  it("goes away with the user", async () => {
    const gone = await createUser("lp-gone");
    expect((await table(gone.client).insert(row(gone))).error).toBeNull();
    expect(await stored(gone)).toEqual({ games: "pink" });
    await deleteUsers([gone]);
    expect(await stored(gone)).toEqual({});
  });

  it("the store saves, resets and loads", async () => {
    const store = supabasePaletteStore(O.client as DB, O.id);
    expect(await store.load()).toEqual(DEFAULT_PALETTE);
    await store.save({ games: "pink", expenses: "gold" });
    expect(await store.load()).toEqual({ ...DEFAULT_PALETTE, games: "pink", expenses: "gold" });
    await store.save({ games: DEFAULT_PALETTE.games, expenses: "graphite" });
    expect(await store.load()).toEqual({ ...DEFAULT_PALETTE, expenses: "graphite" });
    expect(await stored(O)).toEqual({ expenses: "graphite" });
  });
});
