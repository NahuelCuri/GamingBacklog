import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "@/config/palettes";
import type { Database } from "@/lib/db/types";
import { supabasePaletteStore } from "./store";

interface Sent { method: string; query: URLSearchParams; body: unknown }

/** The store on the real client over a fake network that answers every request with `answer`. */
function setup(answer: unknown = [], status = 200) {
  const sent: Sent[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    sent.push({ method: init?.method ?? "GET", query: url.searchParams, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(answer), { status, headers: { "content-type": "application/json" } });
  };
  const sb = createClient<Database>("http://localhost:54321", "anon-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch } });
  return { store: supabasePaletteStore(sb, "ana"), sent };
}

describe("load", () => {
  it("is the defaults with no rows", async () => {
    const { store, sent } = setup();
    expect(await store.load()).toEqual(DEFAULT_PALETTE);
    expect(sent[0].query.get("user_id")).toBe("eq.ana");
  });

  it("applies the rows it knows and skips the rest", async () => {
    const { store } = setup([
      { collection: "games", palette: "pink" },
      { collection: "books", palette: "chartreuse" },
      { collection: "podcasts", palette: "pink" },
    ]);
    expect(await store.load()).toEqual({ ...DEFAULT_PALETTE, games: "pink" });
  });

  it("never changes the defaults", async () => {
    const before = { ...DEFAULT_PALETTE };
    await setup([{ collection: "games", palette: "pink" }]).store.load();
    expect(DEFAULT_PALETTE).toEqual(before);
  });

  it("throws on an error", async () => {
    await expect(setup({ code: "42501", message: "denied" }, 403).store.load()).rejects.toMatchObject({ code: "42501" });
  });
});

describe("save", () => {
  it("upserts what differs from the default and deletes what went back to it", async () => {
    const { store, sent } = setup();
    await store.save({ games: "pink", trips: "gold", books: DEFAULT_PALETTE.books, movies: DEFAULT_PALETTE.movies });
    expect(sent.map((s) => s.method)).toEqual(["POST", "DELETE"]);
    expect(sent[0].query.get("on_conflict")).toBe("user_id,collection");
    expect(sent[0].body).toEqual([
      { user_id: "ana", collection: "games", palette: "pink" },
      { user_id: "ana", collection: "trips", palette: "gold" },
    ]);
    expect(sent[1].query.get("user_id")).toBe("eq.ana");
    expect(sent[1].query.get("collection")).toBe("in.(books,movies)");
  });

  it("sends only the request it needs", async () => {
    const picked = setup();
    await picked.store.save({ games: "pink" });
    expect(picked.sent.map((s) => s.method)).toEqual(["POST"]);
    const reset = setup();
    await reset.store.save(DEFAULT_PALETTE);
    expect(reset.sent.map((s) => s.method)).toEqual(["DELETE"]);
    const nothing = setup();
    await nothing.store.save({});
    expect(nothing.sent).toEqual([]);
  });

  it("throws on an error from either request", async () => {
    const failing = () => setup({ code: "42501", message: "denied" }, 403).store;
    await expect(failing().save({ games: "pink" })).rejects.toMatchObject({ code: "42501" });
    await expect(failing().save({ games: DEFAULT_PALETTE.games })).rejects.toMatchObject({ code: "42501" });
  });
});
