// Sharing storage: the signed-in user's profile, friends and per-library sharing
// settings (SharingStore), and what anyone can read about other people
// (ProfileReader: profiles and the `<collection>_shared` views, which are the
// database's allow-list of what an audience may see). See docs/SHARING_PLAN.md, S3.
import type { TablesUpdate } from "@/lib/db/types";
import type { Item } from "@/lib/collection/types";
import type { DB } from "@/lib/supabase";
import { loadPlatforms, SPECS, toObj, type RowCtx } from "@/supabase/functions/_shared/rows";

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

/** Labels for the three visibilities, for the UI. */
export const SHARING_VISIBILITY_LABELS: Record<Visibility, string> = { private: "Only me", friends: "Friends", public: "Public" };

const HANDLE = /^[a-z0-9_]{3,20}$/;

/** Ids per `setVisibility` request. */
const VISIBILITY_BATCH = 150;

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
}

/** What anyone (signed in or not) can read about other people. */
export interface ProfileReader {
  /** Null when there's no such handle or the caller may not see it (RLS). */
  profileByHandle(handle: string): Promise<Profile | null>;
  /** Items the owner shares with the caller, through `<c>_shared`. */
  sharedItems(c: SharedCollection, ownerId: string): Promise<SharedItem[]>;
}

// ---------------------------------------------------------------- guards

const isVisibility = (s: unknown): s is Visibility => s === "private" || s === "friends" || s === "public";
const isAudience = (s: unknown): s is Audience => s === "friends" || s === "public";

/** The Postgres error code of a failed call, if it has one. */
const codeOf = (e: unknown): string | undefined => (e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : undefined);

const VIEW = { games: "games_shared", books: "books_shared", movies: "movies_shared" } as const;

interface ProfileRow { user_id: string; handle: string; display_name: string | null; is_public: boolean }
const toProfile = (r: ProfileRow): Profile => ({ userId: r.user_id, handle: r.handle, displayName: r.display_name ?? null, isPublic: r.is_public });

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
      return (data ?? [])
        .map((r) => ({
          field: r.field,
          key: SPECS[c].cols.find((col) => col.cols.includes(r.field))?.f ?? r.field,
          locked: r.locked,
          defaultFriends: r.default_friends,
          defaultPublic: r.default_public,
        }))
        .sort((a, b) => Number(b.locked) - Number(a.locked) || a.field.localeCompare(b.field));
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
  return {
    async profileByHandle(handle) {
      const h = normalizeHandle(handle);
      if (!h) return null;
      const { data, error } = await sb.from("profiles").select(PROFILE_COLS).eq("handle", h).maybeSingle();
      if (error) throw error;
      return data ? toProfile(data) : null;
    },
    async sharedItems(c, ownerId) {
      // `*` is fine here: the view is the allow-list.
      const { data, error } = await sb.from(VIEW[c]).select("*").eq("user_id", ownerId);
      if (error) throw error;
      const ctx: RowCtx = c === "games" ? { platforms: await loadPlatforms(sb) } : {};
      const out: SharedItem[] = [];
      for (const row of data ?? []) {
        if (!isAudience(row.audience)) continue;
        const item = toObj<Item>(c, row, ctx);
        // A column the view doesn't have must not be invented by the readers (owned: false…).
        for (const col of SPECS[c].cols) if (!col.cols.every((k) => k in row)) delete item[col.f];
        out.push({ audience: row.audience, item });
      }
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
  };
}

export function memoryProfileReader(
  init: { profiles?: Profile[]; items?: Record<string, (SharedItem & { ownerId: string; collection: SharedCollection })[]> } = {},
): ProfileReader {
  const profiles = init.profiles ?? [];
  const items = Object.values(init.items ?? {}).flat();
  return {
    async profileByHandle(handle) {
      const h = normalizeHandle(handle);
      return (h && profiles.find((p) => p.handle === h)) || null;
    },
    async sharedItems(c, ownerId) {
      return items.filter((x) => x.collection === c && x.ownerId === ownerId).map(({ audience, item }) => ({ audience, item }));
    },
  };
}
