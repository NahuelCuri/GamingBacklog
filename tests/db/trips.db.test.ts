import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, tid, type TestUser } from "./helpers";

describe("RLS: trips", () => {
  let O: TestUser, E: TestUser, V: TestUser, S: TestUser;
  const T = tid("t");
  const cardIds = [tid("c"), tid("c")];
  const newCards: Record<string, string> = {};

  beforeAll(async () => {
    [O, E, V, S] = await Promise.all([createUser("trip-o"), createUser("trip-e"), createUser("trip-v"), createUser("trip-s")]);
    const trip = await O.client.from("trips").insert({ id: T, name: "RLS trip" });
    expect(trip.error).toBeNull();
    const cards = await O.client.from("trip_cards").insert(cardIds.map((id) => ({ id, trip_id: T, title: "card" })));
    expect(cards.error).toBeNull();
    const shared = await O.client.rpc("share_trip", { p_trip: T, p_email: E.email });
    expect(shared.data).toBe("ok");
    const v = await admin().from("trip_shares").insert({ trip_id: T, user_id: V.id, role: "viewer" });
    expect(v.error).toBeNull();
  });

  afterAll(async () => {
    await admin().from("trips").delete().eq("id", T);
    await deleteUsers([O, E, V, S]);
  });

  it("select trip T", async () => {
    for (const u of [O, E, V]) {
      const r = await u.client.from("trips").select("*").eq("id", T);
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    expectNoRows(await S.client.from("trips").select("*").eq("id", T));
    expectNoRows(await anon().from("trips").select("*").eq("id", T));
  });

  it("update T's name", async () => {
    for (const u of [O, E]) {
      const r = await u.client.from("trips").update({ name: "RLS trip" }).eq("id", T).select();
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    for (const c of [V.client, S.client, anon()]) {
      expectNoRows(await c.from("trips").update({ name: "hacked" }).eq("id", T).select());
    }
    const after = await admin().from("trips").select("name").eq("id", T);
    expect(after.data).toEqual([{ name: "RLS trip" }]);
  });

  it("delete T: E, V, S, anon get 0 rows", async () => {
    for (const c of [E.client, V.client, S.client, anon()]) {
      expectNoRows(await c.from("trips").delete().eq("id", T).select());
    }
    const still = await admin().from("trips").select("id").eq("id", T);
    expect(still.data).toHaveLength(1);
  });

  it("select T's cards", async () => {
    for (const u of [O, E, V]) {
      const r = await u.client.from("trip_cards").select("*").eq("trip_id", T);
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(2);
    }
    expectNoRows(await S.client.from("trip_cards").select("*").eq("trip_id", T));
    expectNoRows(await anon().from("trip_cards").select("*").eq("trip_id", T));
  });

  it("insert a card into T", async () => {
    for (const [name, u] of [["O", O], ["E", E]] as const) {
      const id = tid("c");
      newCards[name] = id;
      const r = await u.client.from("trip_cards").insert({ id, trip_id: T, title: `card ${name}` });
      expect(r.error).toBeNull();
    }
    for (const c of [V.client, S.client, anon()]) {
      expectDenied(await c.from("trip_cards").insert({ id: tid("c"), trip_id: T, title: "nope" }));
    }
  });

  it("update a card of T", async () => {
    for (const u of [O, E]) {
      const r = await u.client.from("trip_cards").update({ title: "card" }).eq("id", cardIds[0]).select();
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    for (const c of [V.client, S.client, anon()]) {
      expectNoRows(await c.from("trip_cards").update({ title: "hacked" }).eq("id", cardIds[0]).select());
    }
    const after = await admin().from("trip_cards").select("title").eq("id", cardIds[0]);
    expect(after.data).toEqual([{ title: "card" }]);
  });

  it("delete a card of T", async () => {
    for (const c of [V.client, S.client]) {
      expectNoRows(await c.from("trip_cards").delete().eq("id", cardIds[1]).select());
    }
    const still = await admin().from("trip_cards").select("id").eq("id", cardIds[1]);
    expect(still.data).toHaveLength(1);
    const r = await E.client.from("trip_cards").delete().eq("id", newCards.E).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  });

  it("select trip_shares of T", async () => {
    const o = await O.client.from("trip_shares").select("*").eq("trip_id", T);
    expect(o.error).toBeNull();
    expect((o.data ?? []).map((r) => r.user_id).sort()).toEqual([E.id, V.id].sort());
    for (const u of [E, V]) {
      const r = await u.client.from("trip_shares").select("*").eq("trip_id", T);
      expect(r.error).toBeNull();
      expect((r.data ?? []).map((x) => x.user_id)).toEqual([u.id]);
    }
    expectNoRows(await S.client.from("trip_shares").select("*").eq("trip_id", T));
    expectNoRows(await anon().from("trip_shares").select("*").eq("trip_id", T));
  });

  it("insert into trip_shares directly: denied for O and S", async () => {
    expectDenied(await O.client.from("trip_shares").insert({ trip_id: T, user_id: S.id, role: "editor" }));
    expectDenied(await S.client.from("trip_shares").insert({ trip_id: T, user_id: S.id, role: "editor" }));
  });

  it("owner_id cannot be changed (trips_keep_owner)", async () => {
    const r = await O.client.from("trips").update({ owner_id: E.id }).eq("id", T).select();
    expect(r.error).toBeNull();
    const after = await admin().from("trips").select("owner_id").eq("id", T);
    expect(after.data).toEqual([{ owner_id: O.id }]);
  });

  it("S cannot insert a trip owned by O", async () => {
    expectDenied(await S.client.from("trips").insert({ id: tid("t"), name: "x", owner_id: O.id }));
  });

  it("share_trip", async () => {
    expect((await S.client.rpc("share_trip", { p_trip: T, p_email: E.email })).data).toBe("not_owner");
    expect((await O.client.rpc("share_trip", { p_trip: T, p_email: `nobody-${tid("x")}@example.test` })).data).toBe("not_found");
    expect((await O.client.rpc("share_trip", { p_trip: T, p_email: O.email })).data).toBe("self");
    expectDenied(await anon().rpc("share_trip", { p_trip: T, p_email: E.email }));
  });

  it("trip_people", async () => {
    const o = await O.client.rpc("trip_people");
    expect(o.error).toBeNull();
    const rows = (o.data as Array<{ trip_id: string; role: string }>).filter((r) => r.trip_id === T);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.role).sort()).toEqual(["editor", "owner", "viewer"]);
    const s = await S.client.rpc("trip_people");
    expect(s.error).toBeNull();
    expect((s.data as Array<{ trip_id: string }>).filter((r) => r.trip_id === T)).toEqual([]);
    expectDenied(await anon().rpc("trip_people"));
  });

  it("leaving a trip: E deletes its own share, then cannot see T", async () => {
    const r = await E.client.from("trip_shares").delete().eq("trip_id", T).eq("user_id", E.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
    expectNoRows(await E.client.from("trips").select("*").eq("id", T));
  });

  it("last: O deletes T and its cards go with it", async () => {
    const r = await O.client.from("trips").delete().eq("id", T).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
    const cards = await admin().from("trip_cards").select("id").eq("trip_id", T);
    expect(cards.data).toEqual([]);
  });
});
