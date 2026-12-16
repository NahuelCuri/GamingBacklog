// Persistence for one collection, in its own table with typed columns. Rows
// are converted to and from `Item` by supabase/functions/_shared/rows.ts, so the
// app keeps working with the same objects as before.
//  - per-user tables: PK (user_id, id), rows scoped by RLS to the owner
//  - `wines`: a shared cellar, PK id alone, `added_by` audit column, and a
//    realtime channel so the cellar's members stay in sync
import { asInsert, type DB } from "@/lib/supabase";
import { monthKey } from "@/lib/collection/format";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { fromObj, loadPlatforms, selectList, toObj, type Row, type RowCtx } from "@/supabase/functions/_shared/rows";

export type RemoteChange = { type: "upsert"; item: Item } | { type: "delete"; id: string };

export interface CollectionStore {
  load(): Promise<Item[]>;
  /** Only the rows dated in `month` ("YYYY-MM"). */
  loadMonth?(month: string): Promise<Item[]>;
  putOne(item: Item): Promise<void>;
  putAll(items: Item[]): Promise<void>;
  delOne(id: string): Promise<void>;
  delMany(ids: string[]): Promise<void>;
  /** Deletes every row this user can see. For shared tables that is everyone's data. */
  clearAll(): Promise<void>;
  /** Live changes made by other clients; returns an unsubscribe function. */
  subscribe?(onChange: (c: RemoteChange) => void): () => void;
}

/** Collections in one table shared by its members (no `user_id` column). */
export type SharedKey = "wines";
export const SHARED_COLLECTIONS: ReadonlySet<CollectionKey> = new Set<SharedKey>(["wines"]);

export const isShared = (key: CollectionKey): key is SharedKey => SHARED_COLLECTIONS.has(key);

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
  const upsert = async (list: Item[], owner: Row, onConflict: string) => {
    if (!list.length) return;
    const c = await ctx();
    const rows = list.map((g) => ({ ...fromObj(table, g, c), ...owner }));
    await check(sb.from(table).upsert(asInsert(table, rows), { onConflict }));
  };

  if (isShared(key)) {
    // The cellar is set by the database (the writer's), and updated_at by its trigger.
    const owner = { added_by: uid };
    return {
      load,
      loadMonth,
      putOne: (g) => upsert([g], owner, "id"),
      putAll: (list) => upsert(list, owner, "id"),
      delOne: (id) => check(sb.from(table).delete().eq("id", id)),
      delMany: async (ids) => {
        if (ids.length) await check(sb.from(table).delete().in("id", ids));
      },
      clearAll: () => check(sb.from(table).delete().neq("id", "")),
      subscribe(onChange) {
        const channel = sb
          .channel(`${table}-shared`)
          .on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
            if (payload.eventType === "DELETE") {
              const id = (payload.old as { id?: string } | null)?.id;
              if (id) onChange({ type: "delete", id });
              return;
            }
            const row = payload.new as Row | null;
            // Shared collections have no lookups, so no context is needed here.
            if (row?.id) onChange({ type: "upsert", item: toObj<Item>(table, row) });
          })
          .subscribe();
        return () => {
          sb.removeChannel(channel);
        };
      },
    };
  }

  // `key` is narrowed to the per-user tables here, which all have `user_id`.
  const own = key;
  const owner = { user_id: uid };
  return {
    load,
    loadMonth,
    putOne: (g) => upsert([g], owner, "user_id,id"),
    putAll: (list) => upsert(list, owner, "user_id,id"),
    delOne: (id) => check(sb.from(own).delete().eq("user_id", uid).eq("id", id)),
    delMany: async (ids) => {
      if (ids.length) await check(sb.from(own).delete().eq("user_id", uid).in("id", ids));
    },
    clearAll: () => check(sb.from(own).delete().eq("user_id", uid)),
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
