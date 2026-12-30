// Sharing storage: the signed-in user's profile, friends and per-library sharing
// settings (SharingStore), and what anyone can read about other people
// (ProfileReader: profiles and the `<collection>_shared` views, which are the
// database's allow-list of what an audience may see). See docs/SHARING_PLAN.md, S3.
import type { TablesUpdate } from "@/lib/db/types";
import type { Item } from "@/lib/collection/types";
import type { Trip, TripCard } from "@/lib/trips/model";
import type { DB } from "@/lib/supabase";
import { loadPlatforms, SPECS, toObj, type Row, type RowCtx } from "@/supabase/functions/_shared/rows";

export type Visibility = "private" | "friends" | "public";
export type Audience = "friends" | "public";
export type SharedCollection = "games" | "books" | "movies";
export const SHARED_COLLECTIONS: readonly SharedCollection[] = ["games", "books", "movies"];

export interface Profile { userId: string; handle: string; displayName: string | null; isPublic: boolean }
export interface Friend { userId: string; handle: string; displayName: string | null; status: "pending" | "accepted"; incoming: boolean }
export type FriendRequestResult = "pending" | "accepted" | "not_found" | "self";
export type ProfileUpdateResult = "ok" | "taken" | "invalid";
export interface ShareableField {
  /** The column name, as in `shareable_fields`. */
  field: string;
  /** The item field name (the form's `ModalField.key`); `field` itself when no spec column matches. */
  key: string;
  locked: boolean;
  defaultFriends: boolean;
  defaultPublic: boolean;
}
export interface LibrarySharing { defaultVisibility: Visibility; rules: Record<Audience, string[]> }
export interface SharedItem { audience: Audience; item: Item }
/** What a person puts on their People card for one library: a featured item (null = automatic) and up to four stat keys (see lib/sharing/cards.ts). */
export interface ProfileCard { featuredId: string | null; stats: string[] }

export type TripScope = "trips" | "trip_cards";
export type DateMode = "exact" | "month" | "duration" | "hidden";
export const DATE_MODES: readonly DateMode[] = ["exact", "month", "duration", "hidden"];
export interface TripShareSettings { dateMode: DateMode; hiddenCardTypes: string[] }
/** What a trip with no settings row gets (the database defaults). */
export const DEFAULT_TRIP_SHARE_SETTINGS: TripShareSettings = { dateMode: "hidden", hiddenCardTypes: ["lodging"] };
export interface TripSharing {
  /** True once the trip has any rule or settings row: tells a saved "share only the name" from never set up. */
  saved: boolean;
  rules: Record<Audience, Record<TripScope, string[]>>;
  settings: Record<Audience, TripShareSettings>;
}
export interface SharedTrip { audience: Audience; dateMode: DateMode; trip: Trip; cards: TripCard[] }

/** Labels for the three visibilities, for the UI. */
export const SHARING_VISIBILITY_LABELS: Record<Visibility, string> = { private: "Only me", friends: "Friends", public: "Public" };

const HANDLE = /^[a-z0-9_]{3,20}$/;

/** Ids per `setVisibility` request. */
const VISIBILITY_BATCH = 150;

/** Rows per `sharedItemsOf` request, below the API's row cap of 1000. */
const SHARED_PAGE = 500;

/** Lowercased, trimmed handle if it fits the database's CHECK, else null. */
export function normalizeHandle(s: string): string | null {
  const h = s.trim().toLowerCase();
  return HANDLE.test(h) ? h : null;
}

/** The signed-in user's own sharing data. */
export interface SharingStore {
  myProfile(): Promise<Profile>;
  /** Only the fields given change. Unique violation → "taken"; check violation or a bad handle → "invalid". */
  updateProfile(p: Partial<Pick<Profile, "handle" | "displayName" | "isPublic">>): Promise<ProfileUpdateResult>;
  friends(): Promise<Friend[]>;
  /** P0002 → "not_found", 22023 → "self"; other errors throw. */
  requestFriend(handle: string): Promise<FriendRequestResult>;
  respondFriend(userId: string, accept: boolean): Promise<void>;
  /** Unfriend, cancel or decline. */
  removeFriend(userId: string): Promise<void>;
  /** Ordered by locked first, then field name. */
  shareableFields(c: SharedCollection): Promise<ShareableField[]>;
  /** `defaultVisibility` is "private" when no library_settings row exists; rules are [] when none are saved. */
  librarySharing(c: SharedCollection): Promise<LibrarySharing>;
  setDefaultVisibility(c: SharedCollection, v: Visibility): Promise<void>;
  /** Replaces that audience's list (rpc set_share_rules; locked fields are skipped by the database). */
  setShareRules(c: SharedCollection, audience: Audience, fields: string[]): Promise<void>;
  /** Bulk change, without rewriting the items. No-op for []. */
  setVisibility(c: SharedCollection, ids: string[], v: Visibility): Promise<void>;
  /** Like `shareableFields`, for a trip's own fields or its cards'. */
  tripShareableFields(scope: TripScope): Promise<ShareableField[]>;
  /** Missing rules are []; a missing settings row gets DEFAULT_TRIP_SHARE_SETTINGS. */
  tripSharing(tripId: string): Promise<TripSharing>;
  /** Replaces that audience's list for the scope (rpc set_trip_share_rules; locked fields are skipped by the database). */
  setTripShareRules(tripId: string, audience: Audience, scope: TripScope, fields: string[]): Promise<void>;
  setTripShareSettings(tripId: string, audience: Audience, s: TripShareSettings): Promise<void>;
  /** Owner only: throws when the caller doesn't own the trip. */
  setTripVisibility(tripId: string, v: Visibility): Promise<void>;
  /** The caller's own card for the library, or null when never saved. */
  myCard(c: SharedCollection): Promise<ProfileCard | null>;
  /** Upsert. Postgres 23503 (the featured item isn't the caller's) → "not_found"; other errors throw. */
  setCard(c: SharedCollection, card: ProfileCard): Promise<"ok" | "not_found">;
}

/** What anyone (signed in or not) can read about other people. */
export interface ProfileReader {
  /** Null when there's no such handle or the caller may not see it (RLS). */
  profileByHandle(handle: string): Promise<Profile | null>;
  /** Items the owner shares with the caller, through `<c>_shared`. */
  sharedItems(c: SharedCollection, ownerId: string): Promise<SharedItem[]>;
  /** `sharedItems` for several owners in one query. Every requested id is in the map ([] when they share nothing). */
  sharedItemsOf(c: SharedCollection, ownerIds: string[]): Promise<Map<string, SharedItem[]>>;
  /** Cards of the given owners for the library, one query. Owners without a (visible) card are missing from the map. */
  cards(c: SharedCollection, ownerIds: string[]): Promise<Map<string, ProfileCard>>;
  /** Public profiles whose handle or display name contains `q` (2+ characters), up to 20, by handle. Includes the caller and friends; the UI filters. */
  searchProfiles(q: string): Promise<Profile[]>;
  /** Trips the owner shares with the caller, with their cards, through `trips_shared` / `trip_cards_shared`. */
  sharedTrips(ownerId: string): Promise<SharedTrip[]>;
}

// ---------------------------------------------------------------- guards

const isVisibility = (s: unknown): s is Visibility => s === "private" || s === "friends" || s === "public";
const isAudience = (s: unknown): s is Audience => s === "friends" || s === "public";
const isTripScope = (s: unknown): s is TripScope => s === "trips" || s === "trip_cards";
const toDateMode = (s: unknown): DateMode => DATE_MODES.find((m) => m === s) ?? "hidden";

const defaultTripSettings = (): TripShareSettings => ({ dateMode: DEFAULT_TRIP_SHARE_SETTINGS.dateMode, hiddenCardTypes: [...DEFAULT_TRIP_SHARE_SETTINGS.hiddenCardTypes] });
const emptyTripRules = (): Record<TripScope, string[]> => ({ trips: [], trip_cards: [] });
const emptyTripSharing = (): TripSharing => ({
  saved: false,
  rules: { friends: emptyTripRules(), public: emptyTripRules() },
  settings: { friends: defaultTripSettings(), public: defaultTripSettings() },
});

/** A shareable field with the item key the form uses for it, in display order (locked first). */
function toShareableFields(scope: SharedCollection | TripScope, data: { field: string; locked: boolean; default_friends: boolean; default_public: boolean }[]): ShareableField[] {
  return data
    .map((r) => ({
      field: r.field,
      key: SPECS[scope].cols.find((col) => col.cols.includes(r.field))?.f ?? r.field,
      locked: r.locked,
      defaultFriends: r.default_friends,
      defaultPublic: r.default_public,
    }))
    .sort((a, b) => Number(b.locked) - Number(a.locked) || a.field.localeCompare(b.field));
}

/** The Postgres error code of a failed call, if it has one. */
const codeOf = (e: unknown): string | undefined => (e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : undefined);

const VIEW = { games: "games_shared", books: "books_shared", movies: "movies_shared" } as const;

interface ProfileRow { user_id: string; handle: string; display_name: string | null; is_public: boolean }
const toProfile = (r: ProfileRow): Profile => ({ userId: r.user_id, handle: r.handle, displayName: r.display_name ?? null, isPublic: r.is_public });

const SEARCH_MIN = 2;
const SEARCH_LIMIT = 20;
const normalizeQuery = (q: string): string => q.trim();
const mergeSearch = (lists: Profile[][]): Profile[] => {
  const byId = new Map<string, Profile>();
  for (const p of lists.flat()) byId.set(p.userId, p);
  return [...byId.values()].sort((a, b) => a.handle.localeCompare(b.handle)).slice(0, SEARCH_LIMIT);
};

const PROFILE_COLS = "user_id,handle,display_name,is_public";

// ---------------------------------------------------------------- Supabase

export function supabaseSharingStore(sb: DB, uid: string): SharingStore {
  return {
    async myProfile() {
      const { data, error } = await sb.from("profiles").select(PROFILE_COLS).eq("user_id", uid).single();
      if (error) throw error;
      return toProfile(data);
    },
    async updateProfile(p) {
      const patch: TablesUpdate<"profiles"> = {};
      if (p.handle !== undefined) {
        const h = normalizeHandle(p.handle);
        if (!h) return "invalid";
        patch.handle = h;
      }
      if (p.displayName !== undefined) patch.display_name = p.displayName;
      if (p.isPublic !== undefined) patch.is_public = p.isPublic;
      if (!Object.keys(patch).length) return "ok";
      const { error } = await sb.from("profiles").update(patch).eq("user_id", uid);
      if (!error) return "ok";
      const code = codeOf(error);
      if (code === "23505") return "taken";
      if (code === "23514") return "invalid";
      throw error;
    },
    async friends() {
      const { data, error } = await sb.rpc("friend_list");
      if (error) throw error;
      return (data ?? []).map((f) => ({
        userId: f.user_id,
        handle: f.handle,
        displayName: f.display_name ?? null,
        status: f.status === "accepted" ? "accepted" : "pending",
        incoming: f.incoming,
      }));
    },
    async requestFriend(handle) {
      const { data, error } = await sb.rpc("request_friend", { p_handle: handle });
      if (error) {
        const code = codeOf(error);
        if (code === "P0002") return "not_found";
        if (code === "22023") return "self";
        throw error;
      }
      return data === "accepted" ? "accepted" : "pending";
    },
    async respondFriend(userId, accept) {
      const { error } = await sb.rpc("respond_friend", { p_user: userId, p_accept: accept });
      if (error) throw error;
    },
    async removeFriend(userId) {
      const { error } = await sb.rpc("remove_friend", { p_user: userId });
      if (error) throw error;
    },
    async shareableFields(c) {
      const { data, error } = await sb.from("shareable_fields").select("field,locked,default_friends,default_public").eq("scope", c);
      if (error) throw error;
      return toShareableFields(c, data ?? []);
    },
    async tripShareableFields(scope) {
      const { data, error } = await sb.from("shareable_fields").select("field,locked,default_friends,default_public").eq("scope", scope);
      if (error) throw error;
      return toShareableFields(scope, data ?? []);
    },
    async tripSharing(tripId) {
      const [rules, settings] = await Promise.all([
        sb.from("trip_share_rules").select("audience,scope,field").eq("trip_id", tripId),
        sb.from("trip_share_settings").select("audience,date_mode,hidden_card_types").eq("trip_id", tripId),
      ]);
      if (rules.error) throw rules.error;
      if (settings.error) throw settings.error;
      const out = emptyTripSharing();
      out.saved = !!rules.data?.length || !!settings.data?.length;
      for (const r of rules.data ?? []) if (isAudience(r.audience) && isTripScope(r.scope)) out.rules[r.audience][r.scope].push(r.field);
      for (const s of settings.data ?? []) {
        if (isAudience(s.audience)) out.settings[s.audience] = { dateMode: toDateMode(s.date_mode), hiddenCardTypes: [...s.hidden_card_types] };
      }
      return out;
    },
    async setTripShareRules(tripId, audience, scope, fields) {
      const { error } = await sb.rpc("set_trip_share_rules", { p_trip: tripId, p_audience: audience, p_scope: scope, p_fields: fields });
      if (error) throw error;
    },
    async setTripShareSettings(tripId, audience, s) {
      const { error } = await sb
        .from("trip_share_settings")
        .upsert({ trip_id: tripId, audience, date_mode: s.dateMode, hidden_card_types: s.hiddenCardTypes }, { onConflict: "trip_id,audience" });
      if (error) throw error;
    },
    async setTripVisibility(tripId, v) {
      const { data, error } = await sb.from("trips").update({ visibility: v }).eq("id", tripId).eq("owner_id", uid).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Only the trip's owner can change who sees it.");
    },
    async myCard(c) {
      const { data, error } = await sb.from("profile_cards").select("featured_id,stats").eq("user_id", uid).eq("collection", c).maybeSingle();
      if (error) throw error;
      return data ? { featuredId: data.featured_id ?? null, stats: [...data.stats] } : null;
    },
    async setCard(c, card) {
      const { error } = await sb
        .from("profile_cards")
        .upsert({ user_id: uid, collection: c, featured_id: card.featuredId, stats: card.stats }, { onConflict: "user_id,collection" });
      if (!error) return "ok";
      if (codeOf(error) === "23503") return "not_found";
      throw error;
    },
    async librarySharing(c) {
      const [settings, rules] = await Promise.all([
        sb.from("library_settings").select("default_visibility").eq("user_id", uid).eq("collection", c).maybeSingle(),
        sb.from("library_share_rules").select("audience,field").eq("user_id", uid).eq("collection", c),
      ]);
      if (settings.error) throw settings.error;
      if (rules.error) throw rules.error;
      const out: LibrarySharing = {
        defaultVisibility: isVisibility(settings.data?.default_visibility) ? settings.data.default_visibility : "private",
        rules: { friends: [], public: [] },
      };
      for (const r of rules.data ?? []) if (isAudience(r.audience)) out.rules[r.audience].push(r.field);
      return out;
    },
    async setDefaultVisibility(c, v) {
      const { error } = await sb.from("library_settings").upsert({ user_id: uid, collection: c, default_visibility: v }, { onConflict: "user_id,collection" });
      if (error) throw error;
    },
    async setShareRules(c, audience, fields) {
      const { error } = await sb.rpc("set_share_rules", { p_collection: c, p_audience: audience, p_fields: fields });
      if (error) throw error;
    },
    async setVisibility(c, ids, v) {
      // Batches keep the `in` list inside PostgREST's URL limit for big libraries.
      for (let i = 0; i < ids.length; i += VISIBILITY_BATCH) {
        const { error } = await sb.from(c).update({ visibility: v }).eq("user_id", uid).in("id", ids.slice(i, i + VISIBILITY_BATCH));
        if (error) throw error;
      }
    },
  };
}

export function supabaseProfileReader(sb: DB): ProfileReader {
  async function sharedItemsOf(c: SharedCollection, ownerIds: string[]): Promise<Map<string, SharedItem[]>> {
    const out = new Map<string, SharedItem[]>(ownerIds.map((id) => [id, []]));
    if (!ownerIds.length) return out;
    // `*` is fine here: the view is the allow-list.
    const page = async (from: number) => {
      const { data, error } = await sb.from(VIEW[c]).select("*").in("user_id", ownerIds).order("user_id").order("id").range(from, from + SHARED_PAGE - 1);
      if (error) throw error;
      return data ?? [];
    };
    let last = await page(0);
    const rows = [...last];
    while (last.length === SHARED_PAGE) {
      last = await page(rows.length);
      rows.push(...last);
    }
    const ctx: RowCtx = c === "games" ? { platforms: await loadPlatforms(sb) } : {};
    for (const row of rows) {
      if (!isAudience(row.audience)) continue;
      const item = toObj<Item>(c, row, ctx);
      // A column the view doesn't have must not be invented by the readers (owned: false…).
      for (const col of SPECS[c].cols) if (!col.cols.every((k) => k in row)) delete item[col.f];
      out.get(row.user_id)?.push({ audience: row.audience, item });
    }
    return out;
  }

  return {
    async profileByHandle(handle) {
      const h = normalizeHandle(handle);
      if (!h) return null;
      const { data, error } = await sb.from("profiles").select(PROFILE_COLS).eq("handle", h).maybeSingle();
      if (error) throw error;
      return data ? toProfile(data) : null;
    },
    async sharedItems(c, ownerId) {
      return (await sharedItemsOf(c, [ownerId])).get(ownerId) ?? [];
    },
    sharedItemsOf,
    async cards(c, ownerIds) {
      const out = new Map<string, ProfileCard>();
      if (!ownerIds.length) return out;
      const { data, error } = await sb.from("profile_cards").select("user_id,featured_id,stats").eq("collection", c).in("user_id", ownerIds);
      if (error) throw error;
      for (const r of data ?? []) out.set(r.user_id, { featuredId: r.featured_id ?? null, stats: [...r.stats] });
      return out;
    },
    async searchProfiles(q) {
      const term = normalizeQuery(q);
      if (term.length < SEARCH_MIN) return [];
      const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
      const [byHandle, byName] = await Promise.all([
        sb.from("profiles").select(PROFILE_COLS).eq("is_public", true).ilike("handle", like).limit(SEARCH_LIMIT),
        sb.from("profiles").select(PROFILE_COLS).eq("is_public", true).ilike("display_name", like).limit(SEARCH_LIMIT),
      ]);
      if (byHandle.error) throw byHandle.error;
      if (byName.error) throw byName.error;
      return mergeSearch([(byHandle.data ?? []).map(toProfile), (byName.data ?? []).map(toProfile)]);
    },
    async sharedTrips(ownerId) {
      const trips = await sb.from("trips_shared").select("*").eq("owner_id", ownerId).order("name");
      if (trips.error) throw trips.error;
      if (!trips.data?.length) return [];
      const ids = trips.data.map((t) => t.id);
      const cards = await sb.from("trip_cards_shared").select("*").in("trip_id", ids).order("sort_order", { nullsFirst: false }).order("title");
      if (cards.error) throw cards.error;
      const build = <T extends Trip | TripCard>(table: "trips" | "trip_cards", row: Row): T => {
        const o = toObj<T>(table, row);
        // A column the view doesn't have must not be invented (companions: [], currency…).
        for (const col of SPECS[table].cols) if (!col.cols.every((k) => k in row)) delete o[col.f];
        return o;
      };
      const out: SharedTrip[] = [];
      const byId = new Map<string, SharedTrip>();
      for (const row of trips.data) {
        if (!isAudience(row.audience)) continue;
        const shared: SharedTrip = { audience: row.audience, dateMode: toDateMode(row.date_mode), trip: build<Trip>("trips", row), cards: [] };
        byId.set(row.id, shared);
        out.push(shared);
      }
      for (const row of cards.data ?? []) byId.get(row.trip_id)?.cards.push(build<TripCard>("trip_cards", row));
      return out;
    },
  };
}

// ---------------------------------------------------------------- memory

export interface MemorySharingState {
  profile: Profile;
  friends: Friend[];
  /** Everyone `requestFriend` can find by handle. */
  people: Profile[];
  fields: Record<SharedCollection, ShareableField[]>;
  settings: Partial<Record<SharedCollection, Visibility>>;
  rules: Record<SharedCollection, Record<Audience, string[]>>;
  /** `"<collection>/<id>"` → visibility. */
  visibility: Record<string, Visibility>;
  tripFields: Record<TripScope, ShareableField[]>;
  /** trip id → audience → scope → fields. */
  tripRules: Record<string, Record<Audience, Record<TripScope, string[]>>>;
  tripSettings: Record<string, Partial<Record<Audience, TripShareSettings>>>;
  /** trip id → visibility. */
  tripVisibility: Record<string, Visibility>;
  cards: Partial<Record<SharedCollection, ProfileCard>>;
}

const emptyRules = (): Record<Audience, string[]> => ({ friends: [], public: [] });

/** In-memory store for component tests. Enough for S4/S5, not a model of the database. */
export function memorySharingStore(init: Partial<MemorySharingState> = {}): SharingStore & { state: MemorySharingState } {
  const state: MemorySharingState = {
    profile: { userId: "me", handle: "me_user", displayName: null, isPublic: false },
    friends: [],
    people: [],
    fields: { games: [], books: [], movies: [] },
    settings: {},
    rules: { games: emptyRules(), books: emptyRules(), movies: emptyRules() },
    visibility: {},
    tripFields: { trips: [], trip_cards: [] },
    tripRules: {},
    tripSettings: {},
    tripVisibility: {},
    cards: {},
    ...init,
  };
  return {
    state,
    async myProfile() {
      return state.profile;
    },
    async updateProfile(p) {
      if (p.handle !== undefined) {
        const h = normalizeHandle(p.handle);
        if (!h) return "invalid";
        if (state.people.some((x) => x.handle === h && x.userId !== state.profile.userId)) return "taken";
        state.profile = { ...state.profile, handle: h };
      }
      if (p.displayName !== undefined) state.profile = { ...state.profile, displayName: p.displayName };
      if (p.isPublic !== undefined) state.profile = { ...state.profile, isPublic: p.isPublic };
      return "ok";
    },
    async friends() {
      return state.friends;
    },
    async requestFriend(handle) {
      const h = normalizeHandle(handle);
      if (h && h === state.profile.handle) return "self";
      const them = h ? state.people.find((x) => x.handle === h) : undefined;
      if (!them) return "not_found";
      const existing = state.friends.find((f) => f.userId === them.userId);
      // Like the database: asking someone who already asked you accepts their request.
      if (existing?.status === "pending" && existing.incoming) {
        state.friends = state.friends.map((f) => (f === existing ? { ...f, status: "accepted", incoming: false } : f));
        return "accepted";
      }
      if (existing) return existing.status;
      state.friends = [...state.friends, { userId: them.userId, handle: them.handle, displayName: them.displayName, status: "pending", incoming: false }];
      return "pending";
    },
    async respondFriend(userId, accept) {
      state.friends = accept
        ? state.friends.map((f) => (f.userId === userId ? { ...f, status: "accepted" } : f))
        : state.friends.filter((f) => f.userId !== userId);
    },
    async removeFriend(userId) {
      state.friends = state.friends.filter((f) => f.userId !== userId);
    },
    async shareableFields(c) {
      return [...state.fields[c]].sort((a, b) => Number(b.locked) - Number(a.locked) || a.field.localeCompare(b.field));
    },
    async librarySharing(c) {
      return { defaultVisibility: state.settings[c] ?? "private", rules: { friends: [...state.rules[c].friends], public: [...state.rules[c].public] } };
    },
    async setDefaultVisibility(c, v) {
      state.settings = { ...state.settings, [c]: v };
    },
    async setShareRules(c, audience, fields) {
      const locked = new Set(state.fields[c].filter((f) => f.locked).map((f) => f.field));
      state.rules[c][audience] = fields.filter((f) => !locked.has(f));
    },
    async setVisibility(c, ids, v) {
      for (const id of ids) state.visibility[`${c}/${id}`] = v;
    },
    async tripShareableFields(scope) {
      return [...state.tripFields[scope]].sort((a, b) => Number(b.locked) - Number(a.locked) || a.field.localeCompare(b.field));
    },
    async tripSharing(tripId) {
      const out = emptyTripSharing();
      out.saved = !!state.tripRules[tripId] || !!state.tripSettings[tripId];
      for (const a of ["friends", "public"] as const) {
        const rules = state.tripRules[tripId]?.[a];
        if (rules) out.rules[a] = { trips: [...rules.trips], trip_cards: [...rules.trip_cards] };
        const s = state.tripSettings[tripId]?.[a];
        if (s) out.settings[a] = { dateMode: s.dateMode, hiddenCardTypes: [...s.hiddenCardTypes] };
      }
      return out;
    },
    async setTripShareRules(tripId, audience, scope, fields) {
      const locked = new Set(state.tripFields[scope].filter((f) => f.locked).map((f) => f.field));
      const byAudience = state.tripRules[tripId] ?? { friends: emptyTripRules(), public: emptyTripRules() };
      byAudience[audience][scope] = [...new Set(fields)].filter((f) => !locked.has(f));
      state.tripRules[tripId] = byAudience;
    },
    async setTripShareSettings(tripId, audience, s) {
      state.tripSettings[tripId] = { ...state.tripSettings[tripId], [audience]: { dateMode: s.dateMode, hiddenCardTypes: [...s.hiddenCardTypes] } };
    },
    async setTripVisibility(tripId, v) {
      state.tripVisibility[tripId] = v;
    },
    async myCard(c) {
      const card = state.cards[c];
      return card ? { featuredId: card.featuredId, stats: [...card.stats] } : null;
    },
    async setCard(c, card) {
      state.cards = { ...state.cards, [c]: { featuredId: card.featuredId, stats: [...card.stats] } };
      return "ok";
    },
  };
}

export function memoryProfileReader(
  init: {
    profiles?: Profile[];
    items?: Record<string, (SharedItem & { ownerId: string; collection: SharedCollection })[]>;
    trips?: (SharedTrip & { ownerId: string })[];
    cards?: (ProfileCard & { ownerId: string; collection: SharedCollection })[];
  } = {},
): ProfileReader {
  const profiles = init.profiles ?? [];
  const trips = init.trips ?? [];
  const items = Object.values(init.items ?? {}).flat();
  const cards = init.cards ?? [];
  return {
    async profileByHandle(handle) {
      const h = normalizeHandle(handle);
      return (h && profiles.find((p) => p.handle === h)) || null;
    },
    async sharedItems(c, ownerId) {
      return items.filter((x) => x.collection === c && x.ownerId === ownerId).map(({ audience, item }) => ({ audience, item }));
    },
    async sharedItemsOf(c, ownerIds) {
      return new Map(ownerIds.map((id) => [id, items.filter((x) => x.collection === c && x.ownerId === id).map(({ audience, item }) => ({ audience, item }))]));
    },
    async cards(c, ownerIds) {
      const out = new Map<string, ProfileCard>();
      for (const x of cards) if (x.collection === c && ownerIds.includes(x.ownerId)) out.set(x.ownerId, { featuredId: x.featuredId, stats: [...x.stats] });
      return out;
    },
    async searchProfiles(q) {
      const term = normalizeQuery(q).toLowerCase();
      if (term.length < SEARCH_MIN) return [];
      return mergeSearch([profiles.filter((p) => p.isPublic && (p.handle.toLowerCase().includes(term) || (p.displayName ?? "").toLowerCase().includes(term)))]);
    },
    async sharedTrips(ownerId) {
      return trips.filter((x) => x.ownerId === ownerId).map(({ audience, dateMode, trip, cards }) => structuredClone({ audience, dateMode, trip, cards }));
    },
  };
}
