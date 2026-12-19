import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, tid, type TestUser } from "./helpers";

// Sharing S7a (docs/SHARING_PLAN.md): trips_shared, trip_cards_shared and the
// owner-only rule and settings tables.

type Row = Record<string, unknown>;

describe("trip sharing", () => {
  let A: TestUser, E: TestUser, F: TestUser, S: TestUser;
  let T: string, cPlace: string, cHotel: string, cNull: string;

  async function handleOf(u: TestUser): Promise<string> {
    const r = await admin().from("profiles").select("handle").eq("user_id", u.id).single();
    expect(r.error).toBeNull();
    return r.data!.handle as string;
  }

  async function setRules(audience: string, scope: string, fields: string[], trip = T, by = A) {
    const r = await by.client.rpc("set_trip_share_rules", {
      p_trip: trip,
      p_audience: audience,
      p_scope: scope,
      p_fields: fields,
    });
    expect(r.error).toBeNull();
  }

  async function setSettings(audience: string, settings: { date_mode?: string; hidden_card_types?: string[] }) {
    const r = await A.client
      .from("trip_share_settings")
      .upsert({ trip_id: T, audience, ...settings }, { onConflict: "trip_id,audience" })
      .select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  }

  async function setVisibility(visibility: string) {
    const r = await A.client.from("trips").update({ visibility }).eq("id", T).select("visibility");
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ visibility }]);
  }

  async function setProfilePublic(isPublic: boolean) {
    const r = await A.client.from("profiles").update({ is_public: isPublic }).eq("user_id", A.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  }

  async function tripSeen(client: SupabaseClient): Promise<Row | undefined> {
    const r = await client.from("trips_shared").select("*").eq("id", T);
    expect(r.error).toBeNull();
    return (r.data ?? [])[0] as Row | undefined;
  }

  async function cardsSeen(client: SupabaseClient): Promise<Map<string, Row>> {
    const r = await client.from("trip_cards_shared").select("*").eq("trip_id", T);
    expect(r.error).toBeNull();
    return new Map((r.data ?? []).map((row: Row) => [row.id as string, row]));
  }

  // The baseline state every case starts from: friends-only trip, private
  // profile, the plan's rules, no settings rows.
  async function reset() {
    await setProfilePublic(false);
    await setVisibility("friends");
    await setRules("friends", "trips", ["subtitle"]);
    await setRules("friends", "trip_cards", ["region", "lat"]);
    await setRules("public", "trips", []);
    await setRules("public", "trip_cards", ["region"]);
    const d = await A.client.from("trip_share_settings").delete().eq("trip_id", T);
    expect(d.error).toBeNull();
  }

  beforeAll(async () => {
    A = await createUser("trs-a");
    E = await createUser("trs-e");
    F = await createUser("trs-f");
    S = await createUser("trs-s");

    const sent = await F.client.rpc("request_friend", { p_handle: await handleOf(A) });
    expect(sent.error).toBeNull();
    const acc = await A.client.rpc("respond_friend", { p_user: F.id, p_accept: true });
    expect(acc.error).toBeNull();

    T = tid("t");
    const trip = await A.client.from("trips").insert({
      id: T,
      name: "Japan",
      subtitle: "Spring",
      cover: "https://example.test/cover.jpg",
      start_date: "2027-05-03",
      end_date: "2027-05-12",
      budget: 3000,
    });
    expect(trip.error).toBeNull();
    const share = await admin().from("trip_shares").insert({ trip_id: T, user_id: E.id, role: "editor" });
    expect(share.error).toBeNull();

    cPlace = tid("c");
    cHotel = tid("c");
    cNull = tid("c");
    const cards = await A.client.from("trip_cards").insert([
      {
        id: cPlace,
        trip_id: T,
        title: "Fushimi Inari",
        type: "place",
        region: "Kyoto",
        country: "jp",
        notes: "go early",
        lat: 34.97,
        lng: 135.77,
        price: 0,
        sort_order: 1,
      },
      { id: cHotel, trip_id: T, title: "Hotel", type: "lodging", sort_order: 2 },
      { id: cNull, trip_id: T, title: "Untyped", sort_order: 3 },
    ]);
    expect(cards.error).toBeNull();
    await reset();
  });

  afterAll(async () => {
    await deleteUsers([A, E, F, S]);
  });

  it("private trip: nobody sees it or its cards", async () => {
    await reset();
    await setVisibility("private");
    await setProfilePublic(true);
    for (const c of [F.client, S.client, anon()]) {
      expect(await tripSeen(c)).toBeUndefined();
      expect((await cardsSeen(c)).size).toBe(0);
    }
  });

  it("friends trip, no settings: F sees friends fields, dates hidden, lodging hidden", async () => {
    await reset();
    const trip = (await tripSeen(F.client))!;
    expect(trip).toBeDefined();
    expect(trip.audience).toBe("friends");
    expect(trip.date_mode).toBe("hidden");
    expect(trip.name).toBe("Japan");
    expect(trip.subtitle).toBe("Spring");
    expect(trip.cover).toBeNull();
    expect(trip.start_date).toBeNull();
    expect(trip.end_date).toBeNull();
    expect(trip.day_count).toBeNull();
    expect(trip).not.toHaveProperty("budget");
    expect(trip).not.toHaveProperty("companions");

    const cards = await cardsSeen(F.client);
    expect([...cards.keys()].sort()).toEqual([cPlace, cNull].sort());
    const place = cards.get(cPlace)!;
    expect(place.title).toBe("Fushimi Inari");
    expect(place.type).toBe("place");
    expect(place.sort_order).toBe(1);
    expect(place.region).toBe("Kyoto");
    expect(place.lat).toBe(34.97);
    expect(place.lng).toBe(135.77);
    expect(place.country).toBeNull();
    expect(place.notes).toBeNull();
    expect(place).not.toHaveProperty("price");
    expect(place).not.toHaveProperty("added_by");

    for (const c of [S.client, anon()]) {
      expect(await tripSeen(c)).toBeUndefined();
      expect((await cardsSeen(c)).size).toBe(0);
    }
  });

  it.each([
    ["exact", "2027-05-03", "2027-05-12", 10],
    ["month", "2027-05-01", "2027-05-01", 10],
    ["duration", null, null, 10],
    ["hidden", null, null, null],
  ])("date mode %s", async (mode, start, end, days) => {
    await reset();
    await setSettings("friends", { date_mode: mode });
    const trip = (await tripSeen(F.client))!;
    expect(trip.date_mode).toBe(mode);
    expect(trip.start_date).toBe(start);
    expect(trip.end_date).toBe(end);
    expect(trip.day_count).toBe(days);
  });

  it("a stored day_count wins over the date range", async () => {
    await reset();
    await setSettings("friends", { date_mode: "duration" });
    const u = await A.client.from("trips").update({ day_count: 7 }).eq("id", T).select("day_count");
    expect(u.error).toBeNull();
    try {
      expect((await tripSeen(F.client))!.day_count).toBe(7);
    } finally {
      const back = await A.client.from("trips").update({ day_count: null }).eq("id", T);
      expect(back.error).toBeNull();
    }
  });

  it("hidden_card_types = {} shows lodging", async () => {
    await reset();
    await setSettings("friends", { hidden_card_types: [] });
    expect((await cardsSeen(F.client)).has(cHotel)).toBe(true);
  });

  it("hidden types never drop an untyped card", async () => {
    await reset();
    await setSettings("friends", { hidden_card_types: ["lodging", "place"] });
    const cards = await cardsSeen(F.client);
    expect([...cards.keys()]).toEqual([cNull]);
  });

  it("public trip: anon needs a public profile and gets public fields; F keeps friends fields", async () => {
    await reset();
    await setVisibility("public");
    expect(await tripSeen(anon())).toBeUndefined();
    expect((await cardsSeen(anon())).size).toBe(0);

    await setProfilePublic(true);
    const trip = (await tripSeen(anon()))!;
    expect(trip.audience).toBe("public");
    expect(trip.name).toBe("Japan");
    expect(trip.subtitle).toBeNull();
    const cards = await cardsSeen(anon());
    expect([...cards.keys()].sort()).toEqual([cPlace, cNull].sort());
    expect(cards.get(cPlace)!.region).toBe("Kyoto");
    expect(cards.get(cPlace)!.lat).toBeNull();
    expect(cards.get(cPlace)!.lng).toBeNull();

    const fr = (await tripSeen(F.client))!;
    expect(fr.audience).toBe("friends");
    expect(fr.subtitle).toBe("Spring");
    expect((await cardsSeen(F.client)).get(cPlace)!.lat).toBe(34.97);
  });

  it("public settings apply to the public audience only", async () => {
    await reset();
    await setVisibility("public");
    await setProfilePublic(true);
    await setSettings("public", { date_mode: "month" });
    expect((await tripSeen(anon()))!.start_date).toBe("2027-05-01");
    expect((await tripSeen(F.client))!.start_date).toBeNull();
  });

  it("the owner doesn't see their own trip through the views", async () => {
    await reset();
    expect(await tripSeen(A.client)).toBeUndefined();
    expect((await cardsSeen(A.client)).size).toBe(0);
  });

  it("an editor can't change visibility, but their other edits are saved", async () => {
    await reset();
    const r = await E.client.from("trips").update({ visibility: "public", name: "Japan 2027" }).eq("id", T).select("visibility, name");
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ visibility: "friends", name: "Japan 2027" }]);
    const back = await A.client.from("trips").update({ name: "Japan" }).eq("id", T);
    expect(back.error).toBeNull();
  });

  it("rules and settings are the owner's: E and S can't read, write or delete them", async () => {
    await reset();
    await setSettings("friends", { date_mode: "exact" });
    for (const u of [E, S]) {
      expectNoRows(await u.client.from("trip_share_rules").select("*").eq("trip_id", T));
      expectNoRows(await u.client.from("trip_share_settings").select("*").eq("trip_id", T));
      expectDenied(
        await u.client.from("trip_share_rules").insert({ trip_id: T, audience: "friends", scope: "trip_cards", field: "notes" }),
      );
      expectDenied(await u.client.from("trip_share_settings").insert({ trip_id: T, audience: "public", date_mode: "exact" }));
      expectNoRows(await u.client.from("trip_share_rules").delete().eq("trip_id", T).select());
      expectNoRows(await u.client.from("trip_share_settings").delete().eq("trip_id", T).select());
      expectNoRows(await u.client.from("trip_share_settings").update({ date_mode: "hidden" }).eq("trip_id", T).select());
      const rpc = await u.client.rpc("set_trip_share_rules", {
        p_trip: T,
        p_audience: "friends",
        p_scope: "trip_cards",
        p_fields: ["notes"],
      });
      expectDenied(rpc);
    }
    const rules = await admin().from("trip_share_rules").select("field").eq("trip_id", T).eq("audience", "friends").eq("scope", "trip_cards");
    expect((rules.data ?? []).map((x) => x.field).sort()).toEqual(["lat", "region"]);
    const settings = await admin().from("trip_share_settings").select("audience, date_mode").eq("trip_id", T);
    expect(settings.data).toEqual([{ audience: "friends", date_mode: "exact" }]);

    const own = await A.client.from("trip_share_rules").select("*").eq("trip_id", T);
    expect(own.error).toBeNull();
    expect(own.data!.length).toBeGreaterThan(0);
  });

  it("anon has no access to the rule and settings tables", async () => {
    await reset();
    for (const table of ["trip_share_rules", "trip_share_settings"]) {
      const r = await anon().from(table).select("*").eq("trip_id", T);
      expectDenied(r);
    }
    expectDenied(
      await anon().rpc("set_trip_share_rules", { p_trip: T, p_audience: "friends", p_scope: "trips", p_fields: [] }),
    );
  });

  it("unknown fields are rejected; locked fields store no rows", async () => {
    await reset();
    const bad = await A.client.rpc("set_trip_share_rules", {
      p_trip: T,
      p_audience: "friends",
      p_scope: "trip_cards",
      p_fields: ["price"],
    });
    expect(bad.error?.code).toBe("23503");

    await setRules("friends", "trip_cards", ["title", "type", "sort_order", "region", "region"]);
    const rows = await admin().from("trip_share_rules").select("field").eq("trip_id", T).eq("audience", "friends").eq("scope", "trip_cards");
    expect(rows.data).toEqual([{ field: "region" }]);
  });

  it("deleting a trip deletes its rules and settings", async () => {
    const T2 = tid("t");
    const ins = await A.client.from("trips").insert({ id: T2, name: "Gone" });
    expect(ins.error).toBeNull();
    await setRules("friends", "trips", ["subtitle"], T2);
    const s = await A.client.from("trip_share_settings").insert({ trip_id: T2, audience: "friends" });
    expect(s.error).toBeNull();

    const del = await A.client.from("trips").delete().eq("id", T2);
    expect(del.error).toBeNull();
    expect((await admin().from("trip_share_rules").select("*").eq("trip_id", T2)).data).toEqual([]);
    expect((await admin().from("trip_share_settings").select("*").eq("trip_id", T2)).data).toEqual([]);
  });

  it("writes through the views fail and change nothing", async () => {
    await reset();
    await setVisibility("public");
    await setProfilePublic(true);
    const before = await admin().from("trips").select("*").eq("id", T).single();
    const failed = (res: { error: { code?: string } | null }) => {
      expect(["42501", "55000"]).toContain(res.error?.code);
    };
    for (const c of [anon(), F.client]) {
      failed(await c.from("trips_shared").insert({ id: tid("t"), owner_id: A.id, name: "Injected" }));
      failed(await c.from("trips_shared").update({ name: "Hacked" }).eq("id", T));
      failed(await c.from("trips_shared").delete().eq("id", T));
      failed(await c.from("trip_cards_shared").insert({ id: tid("c"), trip_id: T, title: "Injected" }));
      failed(await c.from("trip_cards_shared").update({ title: "Hacked" }).eq("id", cPlace));
      failed(await c.from("trip_cards_shared").delete().eq("id", cPlace));
    }
    const after = await admin().from("trips").select("*").eq("id", T).single();
    expect(after.data).toEqual(before.data);
    const cards = await admin().from("trip_cards").select("id").eq("trip_id", T);
    expect(cards.data).toHaveLength(3);
  });

  it("base tables are unchanged: F, S and anon get nothing; E still edits cards", async () => {
    await reset();
    await setVisibility("public");
    await setProfilePublic(true);
    for (const c of [F.client, S.client, anon()]) {
      expectNoRows(await c.from("trips").select("*").eq("id", T));
      expectNoRows(await c.from("trip_cards").select("*").eq("trip_id", T));
    }
    const read = await E.client.from("trip_cards").select("id, price, notes").eq("id", cPlace);
    expect(read.data).toEqual([{ id: cPlace, price: 0, notes: "go early" }]);
    const edit = await E.client.from("trip_cards").update({ notes: "go at dawn" }).eq("id", cPlace).select("notes");
    expect(edit.data).toEqual([{ notes: "go at dawn" }]);
    const back = await A.client.from("trip_cards").update({ notes: "go early" }).eq("id", cPlace);
    expect(back.error).toBeNull();
  });
});
