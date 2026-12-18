// Persistence for one collection, in its own table with typed columns. Rows
// are converted to and from `Item` by supabase/functions/_shared/rows.ts, so the
// app keeps working with the same objects as before.
// Every table is per user: PK (user_id, id), rows scoped by RLS to the owner.
import { asInsert, type DB } from "@/lib/supabase";
import { monthKey } from "@/lib/collection/format";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { fromObj, loadPlatforms, selectList, splitByVisibility, toObj, type Row, type RowCtx } from "@/supabase/functions/_shared/rows";

export interface CollectionStore {
  load(): Promise<Item[]>;
  /** Only the rows dated in `month` ("YYYY-MM"). */
  loadMonth?(month: string): Promise<Item[]>;
  putOne(item: Item): Promise<void>;
  putAll(items: Item[]): Promise<void>;
  delOne(id: string): Promise<void>;
  delMany(ids: string[]): Promise<void>;
  /** Deletes every row this user owns. */
  clearAll(): Promise<void>;
}

/** Throws the Postgrest error, if any, so callers see a real failure. */
async function check(p: PromiseLike<{ error: unknown }>) {
  const { error } = await p;
  if (error) throw error;
}

export function supabaseStore(sb: DB, key: CollectionKey, uid: string): CollectionStore {
  const table = key;
  const cols = selectList(table);
  // Games name their platform; the row stores its id.
  const ctx = async (): Promise<RowCtx> => (key === "games" ? { platforms: await loadPlatforms(sb) } : {});

  const unwrap = async ({ data, error }: { data: unknown; error: unknown }) => {
    if (error) throw error;
    const c = await ctx();
    return ((data ?? []) as Row[]).map((r) => toObj<Item>(table, r, c));
  };
  const load = async () => unwrap(await sb.from(table).select(cols));
  const loadMonth = async (month: string) => {
    const [y, m] = month.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    return unwrap(await sb.from(table).select(cols).gte("date", `${month}-01`).lt("date", `${next}-01`));
  };
  const upsert = async (list: Item[]) => {
    if (!list.length) return;
    const c = await ctx();
    const rows = list.map((g) => ({ ...fromObj(table, g, c), user_id: uid }));
    // Rows that set `visibility` and rows that don't go in separate requests (see splitByVisibility).
    for (const group of splitByVisibility(rows)) {
      await check(sb.from(table).upsert(asInsert(table, group), { onConflict: "user_id,id" }));
    }
  };

  return {
    load,
    loadMonth,
    putOne: (g) => upsert([g]),
    putAll: (list) => upsert(list),
    delOne: (id) => check(sb.from(table).delete().eq("user_id", uid).eq("id", id)),
    delMany: async (ids) => {
      if (ids.length) await check(sb.from(table).delete().eq("user_id", uid).in("id", ids));
    },
    clearAll: () => check(sb.from(table).delete().eq("user_id", uid)),
  };
}

/** In-memory store for tests and offline experiments. */
export function memoryStore(initial: Item[] = []): CollectionStore & { rows: Map<string, Item> } {
  const rows = new Map(initial.map((g) => [g.id, g]));
  return {
    rows,
    load: async () => [...rows.values()],
    loadMonth: async (month) => [...rows.values()].filter((g) => monthKey(g.date) === month),
    putOne: async (g) => void rows.set(g.id, g),
    putAll: async (list) => list.forEach((g) => rows.set(g.id, g)),
    delOne: async (id) => void rows.delete(id),
    delMany: async (ids) => ids.forEach((id) => rows.delete(id)),
    clearAll: async () => rows.clear(),
  };
}
