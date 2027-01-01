import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, tid, type TestUser } from "./helpers";

async function handleOf(u: TestUser): Promise<string> {
  const r = await admin().from("profiles").select("handle").eq("user_id", u.id).single();
  expect(r.error).toBeNull();
  return r.data!.handle as string;
}

describe("shared views", () => {
  let A: TestUser, F: TestUser, P: TestUser, S: TestUser;
  let gPriv: string, gFr: string, gPub: string;

  async function setRules(collection: string, audience: string, fields: string[]) {
    const r = await A.client.rpc("set_share_rules", { p_collection: collection, p_audience: audience, p_fields: fields });
    expect(r.error).toBeNull();
  }

  async function setProfilePublic(isPublic: boolean) {
    const r = await A.client.from("profiles").update({ is_public: isPublic }).eq("user_id", A.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  }

  async function setVisibility(id: string, visibility: string) {
    const r = await A.client.from("games").update({ visibility }).eq("id", id).eq("user_id", A.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  }

  async function befriend(user: TestUser) {
    const sent = await user.client.rpc("request_friend", { p_handle: await handleOf(A) });
    expect(sent.error).toBeNull();
    const acc = await A.client.rpc("respond_friend", { p_user: user.id, p_accept: true });
    expect(acc.error).toBeNull();
  }

  // A's games as seen through the view by `client`, keyed by id.
  async function seen(client: SupabaseClient, table = "games_shared") {
    const r = await client.from(table).select("*").eq("user_id", A.id);
    expect(r.error).toBeNull();
    return new Map((r.data ?? []).map((row) => [row.id as string, row as Record<string, unknown>]));
  }

  // The baseline state every case starts from.
  async function reset() {
    await setProfilePublic(false);
    await setRules("games", "friends", ["status", "score", "hours"]);
    await setRules("games", "public", ["score"]);
    await setVisibility(gPriv, "private");
    await setVisibility(gFr, "friends");
    await setVisibility(gPub, "public");
    const fr = await admin().from("friendships").select("status").or(`user_a.eq.${F.id},user_b.eq.${F.id}`);
    if (!fr.data?.length) await befriend(F);
  }

  beforeAll(async () => {
    A = await createUser("shw-a");
    F = await createUser("shw-f");
    P = await createUser("shw-p");
    S = await createUser("shw-s");

    await befriend(F);
    const pend = await P.client.rpc("request_friend", { p_handle: await handleOf(A) });
    expect(pend.error).toBeNull();

    gPriv = tid("g");
    gFr = tid("g");
    gPub = tid("g");
    for (const [id, visibility] of [[gPriv, "private"], [gFr, "friends"], [gPub, "public"]]) {
      const r = await A.client.from("games").insert({
        id,
        user_id: A.id,
        title: `Shared ${visibility}`,
        status: "played",
        score: 8,
        hours: 12,
        review: "secret review",
        visibility,
      });
      expect(r.error).toBeNull();
    }
    await reset();
  });

  afterAll(async () => {
    await deleteUsers([A, F, P, S]);
  });

  it("gPriv: nobody sees it", async () => {
    await reset();
    await setProfilePublic(true);
    for (const c of [F.client, P.client, S.client, anon()]) {
      expect((await seen(c)).has(gPriv)).toBe(false);
    }
  });

  it("gFr: F sees friends fields; P, S and anon don't see it", async () => {
    await reset();
    await setProfilePublic(true);
    const row = (await seen(F.client)).get(gFr)!;
    expect(row).toBeDefined();
    expect(row.audience).toBe("friends");
    expect(row.status).toBe("played");
    expect(row.score).toBe(8);
    expect(row.hours).toBe(12);
    expect(row.review).toBeNull();
    for (const c of [P.client, S.client, anon()]) {
      expect((await seen(c)).has(gFr)).toBe(false);
    }
  });

  it("gPub with a private profile: F sees friends fields; S and anon don't see it", async () => {
    await reset();
    const row = (await seen(F.client)).get(gPub)!;
    expect(row).toBeDefined();
    expect(row.audience).toBe("friends");
    expect(row.status).toBe("played");
    expect(row.score).toBe(8);
    expect(row.hours).toBe(12);
    expect(row.review).toBeNull();
    for (const c of [S.client, P.client, anon()]) {
      expect((await seen(c)).has(gPub)).toBe(false);
    }
  });

  it("gPub with a public profile: anon and S see public fields; F keeps friends fields", async () => {
    await reset();
    await setProfilePublic(true);
    for (const c of [anon(), S.client, P.client]) {
      const row = (await seen(c)).get(gPub)!;
      expect(row).toBeDefined();
      expect(row.audience).toBe("public");
      expect(row.score).toBe(8);
      expect(row.status).toBeNull();
      expect(row.hours).toBeNull();
      expect(row.review).toBeNull();
    }
    const f = (await seen(F.client)).get(gPub)!;
    expect(f.audience).toBe("friends");
    expect(f.status).toBe("played");
    expect(f.hours).toBe(12);
    expect(f.review).toBeNull();
  });

  it("no rules for an audience: only the locked fields come through", async () => {
    await reset();
    await setProfilePublic(true);
    await setRules("games", "public", []);
    const row = (await seen(anon())).get(gPub)!;
    expect(row).toBeDefined();
    expect(row.audience).toBe("public");
    expect(row.title).toBe("Shared public");
    for (const [k, v] of Object.entries(row)) {
      if (["id", "user_id", "audience", "title", "igdb_id", "cover_id"].includes(k)) continue;
      expect(v, k).toBeNull();
    }
    expect(Object.keys(row).sort()).toEqual(
      [
        "audience", "cover_id", "hltb", "hours", "id", "igdb_id", "platform_id", "release_date",
        "review", "score", "status", "tags", "title", "user_id", "year_completed",
      ].sort(),
    );
  });

  it("who a game is from never reaches the view, with every field shared", async () => {
    await reset();
    const fields = await A.client.from("shareable_fields").select("field").eq("scope", "games").eq("locked", false);
    expect(fields.error).toBeNull();
    const all = (fields.data ?? []).map((f) => f.field as string);
    expect(all.length).toBeGreaterThan(0);
    expect(all).not.toContain("source_from");
    await setRules("games", "friends", all);
    const saved = await A.client.from("games").update({ source: "Gift", source_from: "Ana Secret" }).eq("id", gFr).eq("user_id", A.id).select();
    expect(saved.data).toHaveLength(1);
    const row = (await seen(F.client)).get(gFr)!;
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("source_from");
    expect(JSON.stringify(row)).not.toContain("Ana Secret");
  });

  it("going private again hides items at once", async () => {
    await reset();
    await setProfilePublic(true);
    expect((await seen(anon())).has(gPub)).toBe(true);
    await setProfilePublic(false);
    expect((await seen(anon())).has(gPub)).toBe(false);

    expect((await seen(F.client)).has(gFr)).toBe(true);
    await setVisibility(gFr, "private");
    expect((await seen(F.client)).has(gFr)).toBe(false);
  });

  it("when the friendship ends, F no longer sees gFr", async () => {
    await reset();
    expect((await seen(F.client)).has(gFr)).toBe(true);
    const r = await A.client.rpc("remove_friend", { p_user: F.id });
    expect(r.error).toBeNull();
    expect((await seen(F.client)).has(gFr)).toBe(false);
    expect((await seen(F.client)).has(gPub)).toBe(false);
    await befriend(F);
    expect((await seen(F.client)).has(gFr)).toBe(true);
  });

  it("writes through the views are denied and change nothing", async () => {
    await reset();
    await setProfilePublic(true);
    const before = await admin().from("games").select("*").eq("id", gPub).eq("user_id", A.id).single();
    expect(before.error).toBeNull();

    // The views aren't auto-updatable, so Postgres rejects the write while
    // rewriting the query (55000), before the privilege check (42501).
    // Either way the write fails.
    const failed = (res: { error: { code?: string } | null }) => {
      expect(["42501", "55000"]).toContain(res.error?.code);
    };
    for (const c of [anon(), F.client]) {
      failed(await c.from("games_shared").insert({ id: tid("g"), user_id: A.id, title: "Injected" }));
      failed(await c.from("games_shared").update({ title: "Hacked" }).eq("id", gPub));
      failed(await c.from("games_shared").delete().eq("id", gPub));
    }

    const after = await admin().from("games").select("*").eq("id", gPub).eq("user_id", A.id).single();
    expect(after.error).toBeNull();
    expect(after.data).toEqual(before.data);
    const injected = await admin().from("games").select("id").eq("title", "Injected");
    expect(injected.data).toEqual([]);
  });

  it("base tables stay owner-only", async () => {
    await reset();
    await setProfilePublic(true);
    for (const c of [F.client, S.client, anon()]) {
      const r = await c.from("games").select("id").eq("user_id", A.id);
      expect(r.error).toBeNull();
      expect(r.data).toEqual([]);
    }
  });

  it("the owner does not see their own items through the view", async () => {
    await reset();
    const m = await seen(A.client);
    expect(m.has(gFr)).toBe(false);
    expect(m.has(gPriv)).toBe(false);
    // A public item is not friends-only: with a private profile the owner is nobody here either.
    expect(m.has(gPub)).toBe(false);
  });

  it("books and movies: anon sees one public field plus the locked ones", async () => {
    await reset();
    await setProfilePublic(true);

    const bookId = tid("b");
    const movieId = tid("m");
    const b = await A.client.from("books").insert({
      id: bookId,
      user_id: A.id,
      title: "Shared book",
      status: "finished",
      author: "Some Author",
      score: 7,
      review: "book review",
      visibility: "public",
    });
    expect(b.error).toBeNull();
    const m = await A.client.from("movies").insert({
      id: movieId,
      user_id: A.id,
      title: "Shared movie",
      type: "Movie",
      status: "completed",
      rating: 9,
      director: "Some Director",
      notes: "movie notes",
      visibility: "public",
    });
    expect(m.error).toBeNull();
    await setRules("books", "public", ["author"]);
    await setRules("movies", "public", ["rating"]);

    const book = (await seen(anon(), "books_shared")).get(bookId)!;
    expect(book).toBeDefined();
    expect(book.audience).toBe("public");
    expect(book.title).toBe("Shared book");
    expect(book.author).toBe("Some Author");
    for (const [k, v] of Object.entries(book)) {
      if (["id", "user_id", "audience", "title", "author"].includes(k)) continue;
      expect(v, `books.${k}`).toBeNull();
    }

    const movie = (await seen(anon(), "movies_shared")).get(movieId)!;
    expect(movie).toBeDefined();
    expect(movie.audience).toBe("public");
    expect(movie.type).toBe("Movie");
    expect(movie.title).toBe("Shared movie");
    expect(movie.rating).toBe(9);
    for (const [k, v] of Object.entries(movie)) {
      if (["id", "user_id", "audience", "title", "type", "rating"].includes(k)) continue;
      expect(v, `movies.${k}`).toBeNull();
    }

    // Base tables stay closed to anon.
    for (const t of ["books", "movies"]) {
      const r = await anon().from(t).select("id").eq("user_id", A.id);
      expect(r.error).toBeNull();
      expect(r.data).toEqual([]);
    }
  });
});
