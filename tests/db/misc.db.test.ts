import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createUser, deleteUsers, expectDenied, type TestUser } from "./helpers";

describe("RLS: platforms, migration_rejects, admin_usage", () => {
  let U: TestUser;

  beforeAll(async () => {
    U = await createUser("misc");
  });

  afterAll(async () => {
    await deleteUsers([U]);
  });

  it("platforms: readable by anon and signed-in users", async () => {
    for (const c of [anon(), U.client]) {
      const r = await c.from("platforms").select("*");
      expect(r.error).toBeNull();
      expect((r.data ?? []).length).toBeGreaterThan(0);
    }
  });

  it("platforms: a signed-in user cannot insert", async () => {
    expectDenied(await U.client.from("platforms").insert({ name: "RLS platform", family: "pc", sort_order: 999 }));
  });

  it("migration_rejects: no rows or denied", async () => {
    for (const c of [U.client, anon()]) {
      const r = await c.from("migration_rejects").select("*");
      if (r.error) expect(r.error.code).toBe("42501");
      else expect(r.data).toEqual([]);
    }
  });

  it("admin_usage: not authorized for a test user and anon", async () => {
    const r = await U.client.rpc("admin_usage");
    expect(r.error?.message).toContain("not authorized");
    const a = await anon().rpc("admin_usage");
    expect(a.error).not.toBeNull();
  });
});
