import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, createUser, deleteUsers, expectDenied, expectNoRows, runId, tid, type TestUser } from "./helpers";

describe("RLS: wines and cellars", () => {
  let CO: TestUser, CE: TestUser, CV: TestUser, N: TestUser;
  let C: string;
  const wineId = tid("w");
  const newWines: Record<string, string> = {};

  const wine = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: "RLS wine", status: "cellar", ...extra });

  beforeAll(async () => {
    [CO, CE, CV, N] = await Promise.all([createUser("cel-o"), createUser("cel-e"), createUser("cel-v"), createUser("cel-n")]);
    const cellar = await admin().from("cellars").insert({ name: `RLS cellar ${runId}`, created_by: CO.id }).select("id").single();
    expect(cellar.error).toBeNull();
    C = cellar.data!.id as string;
    const members = await admin().from("cellar_members").insert([
      { cellar_id: C, user_id: CO.id, role: "owner" },
      { cellar_id: C, user_id: CE.id, role: "editor" },
      { cellar_id: C, user_id: CV.id, role: "viewer" },
    ]);
    expect(members.error).toBeNull();
    const w = await CO.client.from("wines").insert(wine(wineId, { cellar_id: C }));
    expect(w.error).toBeNull();
  });

  afterAll(async () => {
    if (C) await admin().from("cellars").delete().eq("id", C);
    await deleteUsers([CO, CE, CV, N]);
  });

  it("select C's wine", async () => {
    for (const u of [CO, CE, CV]) {
      const r = await u.client.from("wines").select("*").eq("id", wineId);
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    expectNoRows(await N.client.from("wines").select("*").eq("id", wineId));
    expectNoRows(await anon().from("wines").select("*").eq("id", wineId));
  });

  it("insert with cellar_id = C", async () => {
    for (const [name, u] of [["CO", CO], ["CE", CE]] as const) {
      const id = tid("w");
      newWines[name] = id;
      const r = await u.client.from("wines").insert(wine(id, { cellar_id: C }));
      expect(r.error).toBeNull();
    }
    for (const c of [CV.client, N.client, anon()]) {
      expectDenied(await c.from("wines").insert(wine(tid("w"), { cellar_id: C })));
    }
  });

  it("update C's wine", async () => {
    for (const u of [CO, CE]) {
      const r = await u.client.from("wines").update({ title: "RLS wine" }).eq("id", wineId).select();
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    for (const c of [CV.client, N.client, anon()]) {
      expectNoRows(await c.from("wines").update({ title: "hacked" }).eq("id", wineId).select());
    }
    const after = await admin().from("wines").select("title").eq("id", wineId);
    expect(after.data).toEqual([{ title: "RLS wine" }]);
  });

  it("delete a wine in C", async () => {
    for (const c of [CV.client, N.client]) {
      expectNoRows(await c.from("wines").delete().eq("id", wineId).select());
    }
    const still = await admin().from("wines").select("id").eq("id", wineId);
    expect(still.data).toHaveLength(1);
    const r = await CE.client.from("wines").delete().eq("id", newWines.CE).select();
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  });

  it("select cellar C", async () => {
    for (const u of [CO, CE, CV]) {
      const r = await u.client.from("cellars").select("*").eq("id", C);
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(1);
    }
    expectNoRows(await N.client.from("cellars").select("*").eq("id", C));
    expectNoRows(await anon().from("cellars").select("*").eq("id", C));
  });

  it("select C's members", async () => {
    for (const u of [CO, CE, CV]) {
      const r = await u.client.from("cellar_members").select("*").eq("cellar_id", C);
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(3);
    }
    expectNoRows(await N.client.from("cellar_members").select("*").eq("cellar_id", C));
    expectNoRows(await anon().from("cellar_members").select("*").eq("cellar_id", C));
  });

  it("insert into cellars: denied for CO and N", async () => {
    expectDenied(await CO.client.from("cellars").insert({ name: "mine", created_by: CO.id }));
    expectDenied(await N.client.from("cellars").insert({ name: "mine", created_by: N.id }));
  });

  it("CE inserts a wine without cellar_id: it lands in C", async () => {
    const id = tid("w");
    const r = await CE.client.from("wines").insert(wine(id));
    expect(r.error).toBeNull();
    const after = await admin().from("wines").select("cellar_id").eq("id", id);
    expect(after.data).toEqual([{ cellar_id: C }]);
  });

  it("N inserts a wine without cellar_id: denied", async () => {
    expectDenied(await N.client.from("wines").insert(wine(tid("w"))));
  });

  it("privilege escalation is blocked", async () => {
    expectDenied(await N.client.from("cellar_members").insert({ cellar_id: C, user_id: N.id, role: "owner" }));
    const r = await CV.client.from("cellar_members").update({ role: "editor" }).eq("cellar_id", C).eq("user_id", CV.id).select();
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    const after = await admin().from("cellar_members").select("role").eq("cellar_id", C).eq("user_id", CV.id);
    expect(after.data).toEqual([{ role: "viewer" }]);
  });
});
