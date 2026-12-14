import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, runId, tid, type TestUser } from "./helpers";

async function handleOf(u: TestUser): Promise<string> {
  const r = await admin().from("profiles").select("handle").eq("user_id", u.id).single();
  expect(r.error).toBeNull();
  return r.data!.handle as string;
}

async function friendRows(u: TestUser) {
  return u.client.from("friendships").select("user_a, user_b, status, requested_by");
}

describe("sharing: profiles", () => {
  let A: TestUser, B: TestUser, C: TestUser;

  beforeAll(async () => {
    A = await createUser("shp-a");
    B = await createUser("shp-b");
    C = await createUser("shp-c");
  });

  afterAll(async () => {
    await deleteUsers([A, B, C]);
  });

  it("sign-up: a new user has a private profile with a user_ handle", async () => {
    const r = await admin().from("profiles").select("*").eq("user_id", A.id).single();
    expect(r.error).toBeNull();
    expect(r.data!.handle).toMatch(/^user_[0-9a-f]{8}$/);
    expect(r.data!.is_public).toBe(false);
  });

  it("A can rename their own handle", async () => {
    const handle = `a_${runId}`.slice(0, 20);
    const r = await A.client.from("profiles").update({ handle }).eq("user_id", A.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
    expect(await handleOf(A)).toBe(handle);
  });

  it("an invalid handle gives 23514", async () => {
    for (const handle of ["ab", "Has Caps", "x".repeat(21)]) {
      const r = await A.client.from("profiles").update({ handle }).eq("user_id", A.id);
      expect(r.error?.code).toBe("23514");
    }
  });

  it("A cannot update B's profile (0 rows)", async () => {
    const before = await handleOf(B);
    const r = await A.client.from("profiles").update({ handle: `hax_${runId}`.slice(0, 20) }).eq("user_id", B.id).select();
    expectNoRows(r);
    expect(await handleOf(B)).toBe(before);
  });

  it("A cannot see B's private profile until a request exists, then can", async () => {
    expectNoRows(await A.client.from("profiles").select("user_id").eq("user_id", B.id));
    const sent = await A.client.rpc("request_friend", { p_handle: await handleOf(B) });
    expect(sent.error).toBeNull();
    const r = await A.client.from("profiles").select("user_id").eq("user_id", B.id);
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
    // B sees A too, and C still sees neither.
    const b = await B.client.from("profiles").select("user_id").eq("user_id", A.id);
    expect(b.data).toHaveLength(1);
    expectNoRows(await C.client.from("profiles").select("user_id").in("user_id", [A.id, B.id]));
  });

  it("anon sees only public profiles", async () => {
    expectNoRows(await anon().from("profiles").select("user_id").in("user_id", [A.id, B.id, C.id]));
    const pub = await admin().from("profiles").update({ is_public: true }).eq("user_id", C.id);
    expect(pub.error).toBeNull();
    const r = await anon().from("profiles").select("user_id").in("user_id", [A.id, B.id, C.id]);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ user_id: C.id }]);
  });
});

describe("sharing: friend requests and functions", () => {
  let A: TestUser, B: TestUser, C: TestUser;
  let hB: string;

  beforeAll(async () => {
    A = await createUser("shf-a");
    B = await createUser("shf-b");
    C = await createUser("shf-c");
    hB = await handleOf(B);
  });

  afterAll(async () => {
    await deleteUsers([A, B, C]);
  });

  it("request_friend returns pending; friend_list flags incoming on each side", async () => {
    const r = await A.client.rpc("request_friend", { p_handle: hB });
    expect(r.error).toBeNull();
    expect(r.data).toBe("pending");

    const a = await A.client.rpc("friend_list");
    expect(a.error).toBeNull();
    expect(a.data).toHaveLength(1);
    expect(a.data[0]).toMatchObject({ user_id: B.id, status: "pending", incoming: false });

    const b = await B.client.rpc("friend_list");
    expect(b.data).toHaveLength(1);
    expect(b.data[0]).toMatchObject({ user_id: A.id, status: "pending", incoming: true });
  });

  it("requesting again returns the current status", async () => {
    const r = await A.client.rpc("request_friend", { p_handle: hB });
    expect(r.data).toBe("pending");
  });

  it("A cannot accept their own request (P0002)", async () => {
    const r = await A.client.rpc("respond_friend", { p_user: B.id, p_accept: true });
    expect(r.error?.code).toBe("P0002");
  });

  it("C sees neither row", async () => {
    expectNoRows(await friendRows(C));
    const l = await C.client.rpc("friend_list");
    expect(l.error).toBeNull();
    expect(l.data).toEqual([]);
  });

  it("B accepts with respond_friend and both see the row as accepted", async () => {
    const r = await B.client.rpc("respond_friend", { p_user: A.id, p_accept: true });
    expect(r.error).toBeNull();
    for (const u of [A, B]) {
      const rows = await friendRows(u);
      expect(rows.error).toBeNull();
      expect(rows.data).toHaveLength(1);
      expect(rows.data![0].status).toBe("accepted");
    }
    expectNoRows(await friendRows(C));
  });

  it("direct writes: insert gives 42501; update and delete change 0 rows", async () => {
    const [x, y] = A.id < C.id ? [A.id, C.id] : [C.id, A.id];
    expectDenied(await A.client.from("friendships").insert({ user_a: x, user_b: y, requested_by: A.id }));

    const upd = await A.client.from("friendships").update({ status: "pending" }).eq("status", "accepted").select();
    expectNoRows(upd);
    const del = await A.client.from("friendships").delete().eq("status", "accepted").select();
    expectNoRows(del);

    const still = await friendRows(A);
    expect(still.data).toHaveLength(1);
    expect(still.data![0].status).toBe("accepted");
  });

  it("remove_friend deletes the row", async () => {
    const r = await B.client.rpc("remove_friend", { p_user: A.id });
    expect(r.error).toBeNull();
    expectNoRows(await friendRows(A));
    expectNoRows(await friendRows(B));
  });

  it("declining deletes the pending request", async () => {
    await A.client.rpc("request_friend", { p_handle: hB });
    const r = await B.client.rpc("respond_friend", { p_user: A.id, p_accept: false });
    expect(r.error).toBeNull();
    expectNoRows(await friendRows(A));
  });

  it("mutual requests become accepted", async () => {
    const first = await A.client.rpc("request_friend", { p_handle: hB });
    expect(first.data).toBe("pending");
    const second = await B.client.rpc("request_friend", { p_handle: await handleOf(A) });
    expect(second.error).toBeNull();
    expect(second.data).toBe("accepted");
    const rows = await friendRows(A);
    expect(rows.data).toHaveLength(1);
    expect(rows.data![0].status).toBe("accepted");
    await A.client.rpc("remove_friend", { p_user: B.id });
  });

  it("a request to yourself gives 22023", async () => {
    const r = await A.client.rpc("request_friend", { p_handle: await handleOf(A) });
    expect(r.error?.code).toBe("22023");
  });

  it("an unknown handle gives P0002", async () => {
    const r = await A.client.rpc("request_friend", { p_handle: `nobody_${runId}`.slice(0, 20) });
    expect(r.error?.code).toBe("P0002");
  });

  it("anon calling the friend functions gives 42501", async () => {
    expectDenied(await anon().rpc("request_friend", { p_handle: hB }));
    expectDenied(await anon().rpc("friend_list"));
    expectDenied(await anon().rpc("remove_friend", { p_user: B.id }));
    expectDenied(await anon().rpc("respond_friend", { p_user: B.id, p_accept: true }));
  });
});

describe("sharing: share rules", () => {
  let A: TestUser, B: TestUser;

  beforeAll(async () => {
    A = await createUser("shr-a");
    B = await createUser("shr-b");
  });

  afterAll(async () => {
    await deleteUsers([A, B]);
  });

  it("set_share_rules stores score and hours, not the locked title", async () => {
    const r = await A.client.rpc("set_share_rules", {
      p_collection: "games",
      p_audience: "friends",
      p_fields: ["score", "hours", "title"],
    });
    expect(r.error).toBeNull();
    const rows = await A.client.from("library_share_rules").select("field").eq("user_id", A.id);
    expect(rows.error).toBeNull();
    expect((rows.data ?? []).map((x) => x.field).sort()).toEqual(["hours", "score"]);
  });

  it("an unknown field gives 23503", async () => {
    const r = await A.client.rpc("set_share_rules", {
      p_collection: "games",
      p_audience: "friends",
      p_fields: ["not_a_field"],
    });
    expect(r.error?.code).toBe("23503");
  });

  it("B cannot read A's rules", async () => {
    expectNoRows(await B.client.from("library_share_rules").select("*").eq("user_id", A.id));
  });

  it("anon cannot call set_share_rules", async () => {
    const r = await anon().rpc("set_share_rules", { p_collection: "games", p_audience: "friends", p_fields: ["score"] });
    expectDenied(r);
  });
});

describe("sharing: default visibility", () => {
  let A: TestUser;

  beforeAll(async () => {
    A = await createUser("shv-a");
  });

  afterAll(async () => {
    await deleteUsers([A]);
  });

  async function insertGame(extra: Record<string, unknown> = {}): Promise<string> {
    const id = tid("g");
    const r = await admin()
      .from("games")
      .insert({ id, user_id: A.id, title: "RLS game", status: "backlog", ...extra });
    expect(r.error).toBeNull();
    return id;
  }

  async function visibilityOf(id: string): Promise<string> {
    const r = await admin().from("games").select("visibility").eq("id", id).eq("user_id", A.id).single();
    expect(r.error).toBeNull();
    return r.data!.visibility as string;
  }

  it("with no settings, a new game is private", async () => {
    expect(await visibilityOf(await insertGame())).toBe("private");
  });

  it("with library_settings set to friends, a new game is friends", async () => {
    const s = await A.client
      .from("library_settings")
      .upsert({ user_id: A.id, collection: "games", default_visibility: "friends" });
    expect(s.error).toBeNull();
    expect(await visibilityOf(await insertGame())).toBe("friends");
  });

  it("an explicit public is kept", async () => {
    expect(await visibilityOf(await insertGame({ visibility: "public" }))).toBe("public");
  });

  it("an update leaves visibility alone", async () => {
    const s = await A.client
      .from("library_settings")
      .upsert({ user_id: A.id, collection: "games", default_visibility: "public" });
    expect(s.error).toBeNull();
    const id = await insertGame({ visibility: "friends" });
    const u = await admin().from("games").update({ title: "Renamed" }).eq("id", id).eq("user_id", A.id);
    expect(u.error).toBeNull();
    expect(await visibilityOf(id)).toBe("friends");
  });
});
