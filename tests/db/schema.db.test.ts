// Drift checks between the code and the local database built from migrations.
//  1. lib/db/types.ts is what `supabase gen types` produces now, so the typed
//     client (lib/supabase.ts, `DB`) describes the real schema.
//  2. Every column rows.ts reads or writes exists, and a full app row
//     round-trips through each table. rows.ts can't use the generated types
//     (it is shared with Deno), so this is the check on its column names.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supabaseStore } from "@/lib/data/store";
import type { Trip, TripCard } from "@/lib/trips/model";
import { supabaseTripStore } from "@/lib/trips/store";
import type { DB } from "@/lib/supabase";
import { selectList, type Table } from "@/supabase/functions/_shared/rows";
import { KEYS, seed } from "@/tests/seeds";
import { admin, createUser, deleteUsers, runId, type TestUser } from "./helpers";

const norm = (s: string) => s.replace(/\r\n/g, "\n").trim();

describe("generated types", () => {
  it("lib/db/types.ts matches the migrations (run `npm run db:types` and commit it)", () => {
    const fresh = execSync("npx supabase gen types typescript --local", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(norm(readFileSync("lib/db/types.ts", "utf8")) === norm(fresh), "lib/db/types.ts is stale: run `npm run db:types`").toBe(true);
  });
});

const TABLES: Table[] = ["games", "books", "movies", "expenses", "wines", "trips", "trip_cards"];

describe("rows.ts columns exist", () => {
  it.each(TABLES)("%s", async (table) => {
    const { error } = await admin().from(table).select(selectList(table)).limit(1);
    expect(error, `rows.ts selects a column ${table} doesn't have: ${error?.message}`).toBeNull();
  });
});

describe("stores round-trip the seeds", () => {
  let u: TestUser;
  let cellarId: string | undefined;
  beforeAll(async () => {
    u = await createUser("schema");
    // Wines go to the writer's cellar (a trigger fills cellar_id), so the user needs one.
    const cellar = await admin().from("cellars").insert({ name: `Schema cellar ${runId}`, created_by: u.id }).select("id").single();
    expect(cellar.error).toBeNull();
    cellarId = cellar.data!.id as string;
    const member = await admin().from("cellar_members").insert({ cellar_id: cellarId, user_id: u.id, role: "owner" });
    expect(member.error).toBeNull();
  });
  afterAll(async () => {
    if (cellarId) await admin().from("cellars").delete().eq("id", cellarId);
    await deleteUsers([u]);
  });

  it.each(KEYS)("%s", async (key) => {
    const store = supabaseStore(u.client as DB, key, u.id);
    const items = seed(key);
    await store.putAll(items);
    const back = await store.load();
    const ids = new Set(back.map((i) => i.id));
    expect(items.filter((i) => !ids.has(i.id)).map((i) => i.id)).toEqual([]);
    await store.delMany(items.map((i) => i.id));
  });

  it("trips and cards", async () => {
    const store = supabaseTripStore(u.client as DB, u.id);
    const trip: Trip = { id: `schema-trip-${u.id}`, name: "Schema check", dayCount: 2, currency: "ARS" };
    const card: TripCard = { id: `schema-card-${u.id}`, trip: trip.id, title: "Card", type: "food", status: "idea", day: 1 };
    await store.upsert("trips", [trip]);
    await store.upsert("cards", [card]);
    const data = await store.load();
    expect(data.trips.map((t) => t.id)).toContain(trip.id);
    expect(data.cards.map((c) => c.id)).toContain(card.id);
    await store.remove("cards", [card.id]);
    await store.remove("trips", [trip.id]);
  });
});
