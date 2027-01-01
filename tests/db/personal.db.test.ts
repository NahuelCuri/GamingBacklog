import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, tid, type TestUser } from "./helpers";

type Row = Record<string, unknown>;
type Spec = {
  table: string;
  // A new row owned by `userId`; `n` makes keys unique.
  make: (userId: string, n: number) => Row;
  // Filter matching exactly the row `make` produced.
  keyOf: (row: Row) => Row;
  patch: Row;
};

const SPECS: Spec[] = [
  {
    table: "games",
    make: (user_id) => ({ id: tid("g"), user_id, title: "RLS game", status: "backlog" }),
    keyOf: (r) => ({ id: r.id }),
    patch: { title: "RLS game edited" },
  },
  {
    table: "books",
    make: (user_id) => ({ id: tid("b"), user_id, title: "RLS book", status: "backlog" }),
    keyOf: (r) => ({ id: r.id }),
    patch: { title: "RLS book edited" },
  },
  {
    table: "movies",
    make: (user_id) => ({ id: tid("m"), user_id, title: "RLS movie", type: "Movie", status: "backlog" }),
    keyOf: (r) => ({ id: r.id }),
    patch: { title: "RLS movie edited" },
  },
  {
    table: "expenses",
    make: (user_id) => ({ id: tid("e"), user_id, title: "RLS expense", type: "expense", amount: 1, date: "2026-01-01" }),
    keyOf: (r) => ({ id: r.id }),
    patch: { title: "RLS expense edited" },
  },
  {
    table: "goals",
    make: (user_id, n) => ({ user_id, collection: "games", year: 2000 + n, target: 5 }),
    keyOf: (r) => ({ user_id: r.user_id, collection: r.collection, year: r.year }),
    patch: { target: 9 },
  },
];

describe.each(SPECS)("RLS: $table", (spec) => {
  let A: TestUser;
  let S: TestUser;
  let row: Row;
  let seq = 0;
  const nextSeq = () => ++seq;

  const read = (c: SupabaseClient, filter: Row) => c.from(spec.table).select("*").match(filter);

  beforeAll(async () => {
    A = await createUser(`${spec.table}-a`);
    S = await createUser(`${spec.table}-s`);
    row = spec.make(A.id, nextSeq());
    const res = await A.client.from(spec.table).insert(row).select();
    expect(res.error).toBeNull();
  });

  afterAll(async () => {
    await deleteUsers([A, S]);
  });

  it("select A's row: A sees it, S and anon see nothing", async () => {
    const own = await read(A.client, spec.keyOf(row));
    expect(own.error).toBeNull();
    expect(own.data).toHaveLength(1);
    expectNoRows(await read(S.client, spec.keyOf(row)));
    expectNoRows(await read(anon(), spec.keyOf(row)));
  });

  it("insert with user_id = A: ok for A, denied for S and anon", async () => {
    const ok = await A.client.from(spec.table).insert(spec.make(A.id, nextSeq())).select();
    expect(ok.error).toBeNull();
    expectDenied(await S.client.from(spec.table).insert(spec.make(A.id, nextSeq())));
    expectDenied(await anon().from(spec.table).insert(spec.make(A.id, nextSeq())));
  });

  it("A inserts with user_id = S: denied", async () => {
    expectDenied(await A.client.from(spec.table).insert(spec.make(S.id, nextSeq())));
  });

  it("update A's row: 1 row for A, 0 rows and unchanged for S and anon", async () => {
    const mine = await A.client.from(spec.table).update(spec.patch).match(spec.keyOf(row)).select();
    expect(mine.error).toBeNull();
    expect(mine.data).toHaveLength(1);

    const patch = Object.fromEntries(Object.entries(spec.patch).map(([k, v]) => [k, typeof v === "number" ? v + 100 : `${v} hacked`]));
    for (const c of [S.client, anon()]) {
      expectNoRows(await c.from(spec.table).update(patch).match(spec.keyOf(row)).select());
    }
    const after = await admin().from(spec.table).select("*").match(spec.keyOf(row));
    expect(after.data).toHaveLength(1);
    for (const [k, v] of Object.entries(spec.patch)) expect((after.data as Row[])[0][k]).toBe(v);
  });

  it("A updates its row's user_id to S: denied", async () => {
    expectDenied(await A.client.from(spec.table).update({ user_id: S.id }).match(spec.keyOf(row)).select());
    const after = await admin().from(spec.table).select("*").match(spec.keyOf(row));
    expect((after.data as Row[])[0].user_id).toBe(A.id);
  });

  it("delete A's row: 0 rows and still there for S and anon, 1 row for A (last)", async () => {
    for (const c of [S.client, anon()]) {
      expectNoRows(await c.from(spec.table).delete().match(spec.keyOf(row)).select());
    }
    const still = await admin().from(spec.table).select("*").match(spec.keyOf(row));
    expect(still.data).toHaveLength(1);

    const mine = await A.client.from(spec.table).delete().match(spec.keyOf(row)).select();
    expect(mine.error).toBeNull();
    expect(mine.data).toHaveLength(1);
  });
});

describe("games: who it's from", () => {
  let A: TestUser;
  let S: TestUser;
  const id = tid("g");

  beforeAll(async () => {
    [A, S] = await Promise.all([createUser("from-a"), createUser("from-s")]);
  });

  afterAll(async () => {
    await deleteUsers([A, S]);
  });

  it("the owner saves and reads it; another user and anon don't", async () => {
    const made = await A.client.from("games").insert({ id, user_id: A.id, title: "Shared game", source: "Family Sharing", source_from: "Ana" });
    expect(made.error).toBeNull();
    const own = await A.client.from("games").select("source,source_from").eq("id", id);
    expect(own.data).toEqual([{ source: "Family Sharing", source_from: "Ana" }]);
    for (const c of [S.client, anon()]) {
      expectNoRows(await c.from("games").select("source_from").eq("id", id));
      expectNoRows(await c.from("games").select("id").eq("source_from", "Ana"));
    }
  });

  it("an unknown source, an empty name and one over 100 characters are refused", async () => {
    for (const bad of [{ source: "Stolen" }, { source_from: "" }, { source_from: "x".repeat(101) }]) {
      const r = await A.client.from("games").insert({ id: tid("g"), user_id: A.id, title: "Bad", ...bad });
      expect(r.error?.code, JSON.stringify(bad)).toBe("23514");
    }
  });
});
