// Trip Planner storage. Trips and cards live in the `trips` and `trip_cards`
// tables (PK id, typed columns, converted by supabase/functions/_shared/rows.ts). Each trip has an owner
// and may be shared with other accounts (`trip_shares`); RLS returns only the
// trips the user owns or was invited to (supabase/migrations). A
// realtime channel follows edits by the others in a trip.
import { asInsert, type DB } from "@/lib/supabase";
import { fromObj, selectList, splitByVisibility, toObj, type Row } from "@/supabase/functions/_shared/rows";
import { writeJSON } from "@/lib/storage";
import type { Trip, TripCard, TripData } from "./model";

export type TripKind = "trips" | "cards";
const TABLE = { trips: "trips", cards: "trip_cards" } as const;

/** Someone with access to a trip: its owner or a guest. */
export interface TripPerson {
  trip: string;
  user: string;
  email: string;
  role: "owner" | "editor" | "viewer";
}

export type ShareResult = "ok" | "not_found" | "self" | "not_owner";

const SHARE_RESULTS: readonly string[] = ["ok", "not_found", "self", "not_owner"] satisfies ShareResult[];
const ROLES: readonly string[] = ["owner", "editor", "viewer"] satisfies TripPerson["role"][];
const isShareResult = (s: string): s is ShareResult => SHARE_RESULTS.includes(s);
/** The database types `role` as text; an unknown value gets the least access. */
const toRole = (s: string): TripPerson["role"] => (ROLES.includes(s) ? (s as TripPerson["role"]) : "viewer");

export type TripChange =
  | { kind: "trips"; type: "upsert"; row: Trip }
  | { kind: "cards"; type: "upsert"; row: TripCard }
  | { kind: TripKind; type: "delete"; id: string }
  /** Someone was invited or removed: reload to pick up (or drop) whole trips. */
  | { kind: "shares"; type: "reload" };

export interface TripStore {
  /** The signed-in account, when there is one (names the local copy). */
  uid?: string;
  load(): Promise<TripData & { people: TripPerson[] }>;
  upsert(kind: TripKind, rows: (Trip | TripCard)[]): Promise<void>;
  remove(kind: TripKind, ids: string[]): Promise<void>;
  /** Invite an account, by exact email, to a trip the user owns. */
  share(tripId: string, email: string): Promise<ShareResult>;
  /** Remove a guest (the owner), or leave a trip (the guest themself). */
  unshare(tripId: string, userId: string): Promise<void>;
  /** Live changes from the others; returns an unsubscribe function. */
  subscribe?(onChange: (c: TripChange) => void): () => void;
}

const fail = (error: unknown) => {
  if (error) throw error;
};

export function supabaseTripStore(sb: DB, uid: string): TripStore {
  return {
    uid,
    async load() {
      const [tr, cr, pr] = await Promise.all([
        sb.from(TABLE.trips).select(selectList(TABLE.trips)),
        sb.from(TABLE.cards).select(selectList(TABLE.cards)),
        sb.rpc("trip_people"),
      ]);
      fail(tr.error);
      fail(cr.error);
      fail(pr.error);
      const rows = <T extends { id: string }>(kind: TripKind, r: { data: unknown }) => ((r.data as Row[] | null) || []).map((x) => toObj<T>(TABLE[kind], x));
      const people = (pr.data ?? []).map((p) => ({
        trip: p.trip_id, user: p.user_id, email: p.email, role: toRole(p.role),
      }));
      return { trips: rows<Trip>("trips", tr), cards: rows<TripCard>("cards", cr), people };
    },
    async upsert(kind, list) {
      if (!list.length) return;
      // No owner_id: a new trip gets the writer as owner (column default), an existing one keeps its owner.
      // updated_at is stamped by the database.
      // A trip saved without `visibility` keeps the stored one (rows are grouped so none is sent as DEFAULT);
      // an editor's `visibility` is ignored by the `trips_keep_owner` trigger.
      const rows = list.map((x) => ({ ...fromObj(TABLE[kind], x), added_by: uid }));
      for (const group of splitByVisibility(rows)) {
        const { error } = await sb.from(TABLE[kind]).upsert(asInsert(TABLE[kind], group), { onConflict: "id" });
        fail(error);
      }
    },
    async remove(kind, ids) {
      if (!ids.length) return;
      const { error } = await sb.from(TABLE[kind]).delete().in("id", ids);
      fail(error);
    },
    async share(tripId, email) {
      const { data, error } = await sb.rpc("share_trip", { p_trip: tripId, p_email: email });
      fail(error);
      if (data === null || !isShareResult(data)) throw new Error(`share_trip returned an unknown result: ${data}`);
      return data;
    },
    async unshare(tripId, userId) {
      const { error } = await sb.from("trip_shares").delete().eq("trip_id", tripId).eq("user_id", userId);
      fail(error);
    },
    subscribe(onChange) {
      const handler = (kind: TripKind) => (p: { eventType: string; new?: unknown; old?: unknown }) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as { id?: string } | null)?.id;
          if (id) onChange({ kind, type: "delete", id });
          return;
        }
        const row = p.new as Row | null;
        if (row?.id) onChange({ kind, type: "upsert", row: toObj(TABLE[kind], row) } as TripChange);
      };
      const channel = sb
        .channel("trips-" + uid)
        .on("postgres_changes", { event: "*", schema: "public", table: TABLE.trips }, handler("trips"))
        .on("postgres_changes", { event: "*", schema: "public", table: TABLE.cards }, handler("cards"))
        .on("postgres_changes", { event: "*", schema: "public", table: "trip_shares" }, () => onChange({ kind: "shares", type: "reload" }))
        .subscribe();
      return () => {
        // On unmount nothing can show a failure; the channel just closes with the socket.
        sb.removeChannel(channel).catch(() => {});
      };
    },
  };
}

/**
 * In-memory store for tests and the dev preview. `users` maps the emails that
 * can be invited to their account ids; `people` starts out empty, which the
 * planner reads as "every trip is yours".
 */
export function memoryTripStore(
  initial: Partial<TripData> = {},
  { users = {}, people = [] }: { users?: Record<string, string>; people?: TripPerson[] } = {},
): TripStore & { data: TripData; people: TripPerson[] } {
  const data: TripData = { trips: [...(initial.trips || [])], cards: [...(initial.cards || [])] };
  const put = <T extends { id: string }>(list: T[], rows: T[]) =>
    rows.forEach((r) => {
      const i = list.findIndex((x) => x.id === r.id);
      if (i >= 0) list[i] = r;
      else list.push(r);
    });
  const store = {
    data,
    people: [...people],
    async load() {
      return { ...structuredClone(data), people: structuredClone(store.people) };
    },
    async upsert(kind: TripKind, rows: (Trip | TripCard)[]) {
      put(data[kind] as { id: string }[], structuredClone(rows) as { id: string }[]);
    },
    async remove(kind: TripKind, ids: string[]) {
      const keep = <T extends { id: string }>(list: T[]) => list.filter((x) => !ids.includes(x.id));
      if (kind === "trips") data.trips = keep(data.trips);
      else data.cards = keep(data.cards);
    },
    async share(tripId: string, email: string): Promise<ShareResult> {
      const user = users[email.trim().toLowerCase()];
      if (!user) return "not_found";
      if (!store.people.some((p) => p.trip === tripId && p.user === user)) store.people.push({ trip: tripId, user, email: email.trim().toLowerCase(), role: "editor" });
      return "ok";
    },
    async unshare(tripId: string, userId: string) {
      store.people = store.people.filter((p) => !(p.trip === tripId && p.user === userId));
    },
  };
  return store;
}

/** What to write so the table goes from `prev` to `next` (legacy _syncTable). */
export function diffRows<T extends { id: string }>(prev: T[], next: T[]) {
  const before = new Map(prev.map((x) => [x.id, JSON.stringify(x)]));
  const ids = new Set(next.map((x) => x.id));
  return {
    changed: next.filter((x) => before.get(x.id) !== JSON.stringify(x)),
    removed: prev.filter((x) => !ids.has(x.id)).map((x) => x.id),
  };
}

/** Every change is also kept here, per account, as a local backup copy. */
export const LOCAL_KEY = "trip-planner-v1";
export const localKey = (uid?: string) => (uid ? LOCAL_KEY + ":" + uid : LOCAL_KEY);

export function saveLocalCopy(d: TripData, uid?: string) {
  // Quota or private mode leaves no copy: the cloud copy is the source of truth.
  writeJSON(localKey(uid), { trips: d.trips, cards: d.cards });
}
