"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COLLECTIONS } from "@/config/collections";
import { useAuth } from "@/lib/auth";
import type { Item } from "@/lib/collection/types";
import type { CollectionStore } from "@/lib/data/store";
import { errorMessage, getSupabase } from "@/lib/supabase";
import type { Trip, TripCard } from "@/lib/trips/model";
import type { TripStore } from "@/lib/trips/store";
import {
  normalizeHandle,
  supabaseProfileReader,
  supabaseSharingStore,
  type Audience,
  type Friend,
  type FriendRequestResult,
  type LibrarySharing,
  type Profile,
  type ProfileCard,
  type ProfileReader,
  type ProfileUpdateResult,
  type ShareableField,
  type SharedCollection,
  type SharedItem,
  type SharedTrip,
  type SharingStore,
  type TripScope,
  type TripSharing,
  type Visibility,
  SHARED_COLLECTIONS,
} from "./store";
import { buildFriendIndex, type FriendIndex } from "./friendItems";
import { previewShared } from "./preview";

/** The signed-in user's sharing store, or null while signed out or unconfigured. */
export function useSharingStore(): SharingStore | null {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMemo(() => {
    const sb = getSupabase();
    return sb && uid ? supabaseSharingStore(sb, uid) : null;
  }, [uid]);
}

/** Reads other people's profiles and shared items; works signed out. Null only when Supabase is unconfigured. */
export function useProfileReader(): ProfileReader | null {
  return useMemo(() => {
    const sb = getSupabase();
    return sb ? supabaseProfileReader(sb) : null;
  }, []);
}

export interface ProfileApi {
  /** Null until loaded (or when there's no store). */
  profile: Profile | null;
  error: string | null;
  /** Saves, and on "ok" updates `profile`. A thrown error sets `error` and returns null. */
  save(p: Partial<Pick<Profile, "handle" | "displayName" | "isPublic">>): Promise<ProfileUpdateResult | null>;
}

export function useProfile(store: SharingStore | null): ProfileApi {
  // The result carries the store it was loaded for; for any other store it reads as not loaded yet.
  const [entry, setEntry] = useState<{ store: SharingStore; profile: Profile | null; error: string | null } | null>(null);
  const current = entry && entry.store === store ? entry : null;
  const profile = current?.profile ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store) return;
    let live = true;
    store.myProfile().then(
      (p) => live && setEntry({ store, profile: p, error: null }),
      (e) => live && setEntry({ store, profile: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store]);

  const save = useCallback(
    async (p: Partial<Pick<Profile, "handle" | "displayName" | "isPublic">>) => {
      if (!store) return null;
      try {
        const result = await store.updateProfile(p);
        if (result === "ok") {
          setEntry((e) => {
            if (!e || e.store !== store || !e.profile) return e;
            const handle = p.handle === undefined ? e.profile.handle : (normalizeHandle(p.handle) ?? e.profile.handle);
            return { ...e, profile: { ...e.profile, ...p, handle }, error: null };
          });
        }
        return result;
      } catch (e) {
        const message = errorMessage(e);
        setEntry((prev) => (prev && prev.store === store ? { ...prev, error: message } : { store, profile: null, error: message }));
        return null;
      }
    },
    [store],
  );

  return useMemo(() => ({ profile, error, save }), [profile, error, save]);
}

export interface FriendsApi {
  /** Null until loaded. Order: incoming pending, accepted, outgoing pending; then handle. */
  friends: Friend[] | null;
  error: string | null;
  /** On "pending" / "accepted" the list is reloaded. A thrown error sets `error` and returns null. */
  request(handle: string): Promise<FriendRequestResult | null>;
  /** Each runs the call, then reloads the list. Errors set `error`. */
  respond(userId: string, accept: boolean): Promise<void>;
  remove(userId: string): Promise<void>;
}

const rank = (f: Friend) => (f.status === "pending" && f.incoming ? 0 : f.status === "accepted" ? 1 : 2);
const sortFriends = (list: Friend[]) => [...list].sort((a, b) => rank(a) - rank(b) || a.handle.localeCompare(b.handle));

export function useFriends(store: SharingStore | null): FriendsApi {
  const [entry, setEntry] = useState<{ store: SharingStore; friends: Friend[] | null; error: string | null } | null>(null);
  const current = entry && entry.store === store ? entry : null;
  const friends = current?.friends ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store) return;
    let live = true;
    store.friends().then(
      (list) => live && setEntry({ store, friends: sortFriends(list), error: null }),
      (e) => live && setEntry({ store, friends: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store]);

  const fail = useCallback(
    (s: SharingStore, e: unknown) => {
      const message = errorMessage(e);
      setEntry((prev) => (prev && prev.store === s ? { ...prev, error: message } : { store: s, friends: null, error: message }));
    },
    [],
  );

  // The list always comes from the store again, so the incoming / status flags stay right.
  const reload = useCallback(
    async (s: SharingStore) => {
      try {
        const list = await s.friends();
        setEntry({ store: s, friends: sortFriends(list), error: null });
      } catch (e) {
        fail(s, e);
      }
    },
    [fail],
  );

  const request = useCallback(
    async (handle: string) => {
      if (!store) return null;
      try {
        const result = await store.requestFriend(handle);
        if (result === "pending" || result === "accepted") await reload(store);
        return result;
      } catch (e) {
        fail(store, e);
        return null;
      }
    },
    [store, reload, fail],
  );

  const respond = useCallback(
    async (userId: string, accept: boolean) => {
      if (!store) return;
      try {
        await store.respondFriend(userId, accept);
      } catch (e) {
        fail(store, e);
        return;
      }
      await reload(store);
    },
    [store, reload, fail],
  );

  const remove = useCallback(
    async (userId: string) => {
      if (!store) return;
      try {
        await store.removeFriend(userId);
      } catch (e) {
        fail(store, e);
        return;
      }
      await reload(store);
    },
    [store, reload, fail],
  );

  return useMemo(() => ({ friends, error, request, respond, remove }), [friends, error, request, respond, remove]);
}

export interface LibrarySharingApi {
  /** Null until loaded. */
  fields: ShareableField[] | null;
  sharing: LibrarySharing | null;
  profile: Profile | null;
  /** True when neither audience has any rule saved: the dialog shows the suggested fields. */
  unsaved: boolean;
  error: string | null;
  setDefaultVisibility(v: Visibility): Promise<void>;
  /** Saves both audiences' lists (two setShareRules calls), then reloads `sharing`. False when it failed (see `error`). */
  saveRules(rules: Record<Audience, string[]>): Promise<boolean>;
}

interface LibraryEntry {
  store: SharingStore;
  c: SharedCollection;
  fields: ShareableField[] | null;
  sharing: LibrarySharing | null;
  profile: Profile | null;
  error: string | null;
}

export function useLibrarySharing(store: SharingStore | null, c: SharedCollection | null): LibrarySharingApi {
  const [entry, setEntry] = useState<LibraryEntry | null>(null);
  const current = entry && entry.store === store && entry.c === c ? entry : null;
  const fields = current?.fields ?? null;
  const sharing = current?.sharing ?? null;
  const profile = current?.profile ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store || !c) return;
    let live = true;
    Promise.all([store.shareableFields(c), store.librarySharing(c), store.myProfile()]).then(
      ([f, s, p]) => live && setEntry({ store, c, fields: f, sharing: s, profile: p, error: null }),
      (e) => live && setEntry({ store, c, fields: null, sharing: null, profile: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store, c]);

  const fail = useCallback(
    (s: SharingStore, col: SharedCollection, e: unknown) => {
      const message = errorMessage(e);
      setEntry((prev) =>
        prev && prev.store === s && prev.c === col ? { ...prev, error: message } : { store: s, c: col, fields: null, sharing: null, profile: null, error: message },
      );
    },
    [],
  );

  const setDefaultVisibility = useCallback(
    async (v: Visibility) => {
      if (!store || !c) return;
      try {
        await store.setDefaultVisibility(c, v);
        setEntry((prev) =>
          prev && prev.store === store && prev.c === c && prev.sharing ? { ...prev, sharing: { ...prev.sharing, defaultVisibility: v }, error: null } : prev,
        );
      } catch (e) {
        fail(store, c, e);
      }
    },
    [store, c, fail],
  );

  const saveRules = useCallback(
    async (rules: Record<Audience, string[]>) => {
      if (!store || !c) return false;
      try {
        await store.setShareRules(c, "friends", rules.friends);
        await store.setShareRules(c, "public", rules.public);
        const s = await store.librarySharing(c);
        setEntry((prev) => (prev && prev.store === store && prev.c === c ? { ...prev, sharing: s, error: null } : prev));
        return true;
      } catch (e) {
        fail(store, c, e);
        return false;
      }
    },
    [store, c, fail],
  );

  const unsaved = !!sharing && sharing.rules.friends.length === 0 && sharing.rules.public.length === 0;

  return useMemo(
    () => ({ fields, sharing, profile, unsaved, error, setDefaultVisibility, saveRules }),
    [fields, sharing, profile, unsaved, error, setDefaultVisibility, saveRules],
  );
}

export interface TripSharingDraft {
  rules: TripSharing["rules"];
  settings: TripSharing["settings"];
}

export interface TripSharingApi {
  /** Null until loaded. */
  fields: Record<TripScope, ShareableField[]> | null;
  sharing: TripSharing | null;
  profile: Profile | null;
  error: string | null;
  /** Four setTripShareRules + two setTripShareSettings, then reloads `sharing`. False when it failed (see `error`). */
  save(d: TripSharingDraft): Promise<boolean>;
}

interface TripEntry {
  store: SharingStore;
  tripId: string;
  fields: Record<TripScope, ShareableField[]> | null;
  sharing: TripSharing | null;
  profile: Profile | null;
  error: string | null;
}

export function useTripSharing(store: SharingStore | null, tripId: string | null): TripSharingApi {
  const [entry, setEntry] = useState<TripEntry | null>(null);
  const current = entry && entry.store === store && entry.tripId === tripId ? entry : null;
  const fields = current?.fields ?? null;
  const sharing = current?.sharing ?? null;
  const profile = current?.profile ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store || !tripId) return;
    let live = true;
    Promise.all([store.tripShareableFields("trips"), store.tripShareableFields("trip_cards"), store.tripSharing(tripId), store.myProfile()]).then(
      ([t, c, s, p]) => live && setEntry({ store, tripId, fields: { trips: t, trip_cards: c }, sharing: s, profile: p, error: null }),
      (e) => live && setEntry({ store, tripId, fields: null, sharing: null, profile: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store, tripId]);

  const save = useCallback(
    async (d: TripSharingDraft) => {
      if (!store || !tripId) return false;
      try {
        for (const au of ["friends", "public"] as const) {
          await store.setTripShareRules(tripId, au, "trips", d.rules[au].trips);
          await store.setTripShareRules(tripId, au, "trip_cards", d.rules[au].trip_cards);
        }
        for (const au of ["friends", "public"] as const) await store.setTripShareSettings(tripId, au, d.settings[au]);
        const s = await store.tripSharing(tripId);
        setEntry((prev) => (prev && prev.store === store && prev.tripId === tripId ? { ...prev, sharing: s, error: null } : prev));
        return true;
      } catch (e) {
        const message = errorMessage(e);
        setEntry((prev) =>
          prev && prev.store === store && prev.tripId === tripId ? { ...prev, error: message } : { store, tripId, fields: null, sharing: null, profile: null, error: message },
        );
        return false;
      }
    },
    [store, tripId],
  );

  return useMemo(() => ({ fields, sharing, profile, error, save }), [fields, sharing, profile, error, save]);
}

export type SharedProfileState =
  | { status: "loading" }
  | { status: "missing" } // no such handle, or not visible to this viewer
  | { status: "error"; error: string }
  | { status: "ready"; profile: Profile; items: Record<SharedCollection, SharedItem[]>; trips: SharedTrip[] };

type Loaded = Exclude<SharedProfileState, { status: "loading" }>;

/**
 * Someone's profile and what they share with this viewer. `viewerId` is part of the key: signing in
 * or out changes what the views return. Bumping `reloadKey` loads again, keeping the old data meanwhile.
 */
export function useSharedProfile(reader: ProfileReader | null, handle: string | null, viewerId: string | null, reloadKey = 0): SharedProfileState {
  const h = handle === null ? null : normalizeHandle(handle);
  const [entry, setEntry] = useState<{ reader: ProfileReader; handle: string; viewerId: string | null; state: Loaded } | null>(null);

  useEffect(() => {
    if (!reader || !h) return;
    let live = true;
    const load = async (): Promise<Loaded> => {
      const profile = await reader.profileByHandle(h);
      if (!profile) return { status: "missing" };
      const [[games, books, movies], trips] = await Promise.all([
        Promise.all(SHARED_COLLECTIONS.map((c) => reader.sharedItems(c, profile.userId))),
        reader.sharedTrips(profile.userId),
      ]);
      return { status: "ready", profile, items: { games, books, movies }, trips };
    };
    load().then(
      (state) => live && setEntry({ reader, handle: h, viewerId, state }),
      (e) => live && setEntry({ reader, handle: h, viewerId, state: { status: "error", error: errorMessage(e) } }),
    );
    return () => {
      live = false;
    };
  }, [reader, h, viewerId, reloadKey]);

  if (!reader || !h) return { status: "missing" };
  return entry && entry.reader === reader && entry.handle === h && entry.viewerId === viewerId ? entry.state : { status: "loading" };
}

export interface PeopleApi {
  /** Null until loaded. */
  cards: Map<string, ProfileCard> | null;
  items: Map<string, SharedItem[]> | null;
  error: string | null;
}

/** Friends' cards and what they share with the viewer, in two queries. Keyed on the ids' content, not the array. */
export function usePeople(reader: ProfileReader | null, c: SharedCollection, friendIds: string[]): PeopleApi {
  const key = friendIds.join(",");
  const [entry, setEntry] = useState<{ reader: ProfileReader; c: SharedCollection; key: string; cards: Map<string, ProfileCard> | null; items: Map<string, SharedItem[]> | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!reader || !key) return;
    let live = true;
    const ids = key.split(",");
    Promise.all([reader.cards(c, ids), reader.sharedItemsOf(c, ids)]).then(
      ([cards, items]) => live && setEntry({ reader, c, key, cards, items, error: null }),
      (e) => live && setEntry({ reader, c, key, cards: null, items: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [reader, c, key]);

  return useMemo(() => {
    if (!reader) return { cards: null, items: null, error: null };
    if (!key) return { cards: new Map(), items: new Map(), error: null };
    const current = entry && entry.reader === reader && entry.c === c && entry.key === key ? entry : null;
    return { cards: current?.cards ?? null, items: current?.items ?? null, error: current?.error ?? null };
  }, [reader, c, key, entry]);
}

export interface OwnCardApi {
  /** The saved card; null until loaded, or when none was saved. */
  card: ProfileCard | null;
  /** The user's own items as friends see them; null until loaded. */
  shared: Item[] | null;
  error: string | null;
  /** Loads again (after the card or the sharing rules changed). */
  reload(): void;
}

/** The user's own card and their items as friends would see them (`previewShared`). `items` changing doesn't refetch. */
export function useOwnCard(store: SharingStore | null, c: SharedCollection, items: Item[]): OwnCardApi {
  const [reloadKey, setReloadKey] = useState(0);
  const [entry, setEntry] = useState<{ store: SharingStore; c: SharedCollection; card: ProfileCard | null; fields: ShareableField[] | null; sharing: LibrarySharing | null; isPublic: boolean; error: string | null } | null>(null);

  useEffect(() => {
    if (!store) return;
    let live = true;
    Promise.all([store.myCard(c), store.shareableFields(c), store.librarySharing(c), store.myProfile()]).then(
      ([card, fields, sharing, profile]) => live && setEntry({ store, c, card, fields, sharing, isPublic: profile.isPublic, error: null }),
      (e) => live && setEntry({ store, c, card: null, fields: null, sharing: null, isPublic: false, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store, c, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const current = entry && entry.store === store && entry.c === c ? entry : null;
  const fields = current?.fields ?? null;
  const sharing = current?.sharing ?? null;
  const isPublic = current?.isPublic ?? false;
  const shared = useMemo(
    () => (fields && sharing ? previewShared(items, fields, sharing, "friends", isPublic).map((x) => x.item) : null),
    [items, fields, sharing, isPublic],
  );
  const card = current?.card ?? null;
  const error = current?.error ?? null;
  return useMemo(() => ({ card, shared, error, reload }), [card, shared, error, reload]);
}

export interface MyCardApi {
  /** The saved card; null when never saved (or not loaded yet, see `loaded`). */
  card: ProfileCard | null;
  loaded: boolean;
  error: string | null;
  /** "ok" updates `card`; "not_found" (the featured item isn't saved yet) changes nothing; a thrown error sets `error`. */
  save(card: ProfileCard): Promise<"ok" | "not_found" | "error">;
}

/** The user's own card for one library, for the card editor and the item form. No store or collection: nothing is loaded. */
export function useMyCard(store: SharingStore | null, c: SharedCollection | null): MyCardApi {
  const [entry, setEntry] = useState<{ store: SharingStore; c: SharedCollection; card: ProfileCard | null; loaded: boolean; error: string | null } | null>(null);
  const current = entry && entry.store === store && entry.c === c ? entry : null;
  const card = current?.card ?? null;
  const loaded = current?.loaded ?? false;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store || !c) return;
    let live = true;
    store.myCard(c).then(
      (card) => live && setEntry({ store, c, card, loaded: true, error: null }),
      (e) => live && setEntry({ store, c, card: null, loaded: false, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [store, c]);

  const save = useCallback(
    async (next: ProfileCard): Promise<"ok" | "not_found" | "error"> => {
      if (!store || !c) return "error";
      try {
        const result = await store.setCard(c, next);
        if (result === "ok") {
          const copy = { featuredId: next.featuredId, stats: [...next.stats] };
          setEntry((prev) => (prev && prev.store === store && prev.c === c ? { ...prev, card: copy, loaded: true, error: null } : { store, c, card: copy, loaded: true, error: null }));
        }
        return result;
      } catch (e) {
        const message = errorMessage(e);
        setEntry((prev) => (prev && prev.store === store && prev.c === c ? { ...prev, error: message } : { store, c, card: null, loaded: false, error: message }));
        return "error";
      }
    },
    [store, c],
  );

  return useMemo(() => ({ card, loaded, error, save }), [card, loaded, error, save]);
}

export interface ProfileSearchApi {
  /** The latest query submitted ("" before any). */
  query: string;
  /** Null before the first search and while one is running. */
  results: Profile[] | null;
  error: string | null;
  search(q: string): void;
}

/** Searches public profiles when asked (not while typing). Only the latest query's result is kept. */
export function useProfileSearch(reader: ProfileReader | null): ProfileSearchApi {
  const [entry, setEntry] = useState<{ reader: ProfileReader | null; query: string; results: Profile[] | null; error: string | null }>({ reader, query: "", results: null, error: null });
  const latest = useRef(0);

  const search = useCallback(
    (q: string) => {
      const n = ++latest.current;
      setEntry({ reader, query: q, results: null, error: null });
      if (!reader) return;
      reader.searchProfiles(q).then(
        (results) => {
          if (latest.current === n) setEntry({ reader, query: q, results, error: null });
        },
        (e) => {
          if (latest.current === n) setEntry({ reader, query: q, results: null, error: errorMessage(e) });
        },
      );
    },
    [reader],
  );

  const current = entry.reader === reader ? entry : { reader, query: "", results: null, error: null };
  return useMemo(() => ({ query: current.query, results: current.results, error: current.error, search }), [current.query, current.results, current.error, search]);
}

export interface OwnTripsData {
  /** Only the trips the user owns, with their cards. */
  trips: Trip[];
  cards: TripCard[];
  fields: Record<TripScope, ShareableField[]>;
  sharing: Record<string, TripSharing>;
}

export interface OwnPreviewApi {
  /** Null until loaded. `trips` is null without a trip store. */
  data: (Record<SharedCollection, { items: Item[]; fields: ShareableField[]; sharing: LibrarySharing }> & { trips: OwnTripsData | null }) | null;
  error: string | null;
}

type OwnData = NonNullable<OwnPreviewApi["data"]>;

/** The owner's own trips and rules, for `previewSharedTrips`. A trip is theirs when nobody else is its owner. */
async function loadOwnTrips(store: SharingStore, trips: TripStore): Promise<OwnTripsData> {
  const [me, data, tripFields, cardFields] = await Promise.all([store.myProfile(), trips.load(), store.tripShareableFields("trips"), store.tripShareableFields("trip_cards")]);
  const own = data.trips.filter((t) => {
    const owner = data.people.find((p) => p.trip === t.id && p.role === "owner");
    return !owner || owner.user === me.userId;
  });
  const sharings = await Promise.all(own.map((t) => store.tripSharing(t.id)));
  const ids = new Set(own.map((t) => t.id));
  return {
    trips: own,
    cards: data.cards.filter((c) => ids.has(c.trip)),
    fields: { trips: tripFields, trip_cards: cardFields },
    sharing: Object.fromEntries(own.map((t, i) => [t.id, sharings[i]])),
  };
}

/** The owner's own items, trips and rules, for `previewShared`. Loads nothing while `active` is false. */
export function useOwnPreview(store: SharingStore | null, items: Record<SharedCollection, CollectionStore | null>, active: boolean, trips: TripStore | null = null): OwnPreviewApi {
  const games = items.games;
  const books = items.books;
  const movies = items.movies;
  const [entry, setEntry] = useState<{ store: SharingStore; stores: (CollectionStore | null)[]; trips: TripStore | null; data: OwnData | null; error: string | null } | null>(null);
  const ready = !!store && !!games && !!books && !!movies;

  useEffect(() => {
    if (!active || !store || !games || !books || !movies) return;
    let live = true;
    const stores = [games, books, movies];
    const by: Record<SharedCollection, CollectionStore> = { games, books, movies };
    Promise.all([
      Promise.all(
        SHARED_COLLECTIONS.map(async (c) => {
          const [list, fields, sharing] = await Promise.all([by[c].load(), store.shareableFields(c), store.librarySharing(c)]);
          return [c, { items: list, fields, sharing }] as const;
        }),
      ),
      trips ? loadOwnTrips(store, trips) : Promise.resolve(null),
    ]).then(
      ([pairs, own]) => live && setEntry({ store, stores, trips, data: { games: pairs[0][1], books: pairs[1][1], movies: pairs[2][1], trips: own }, error: null }),
      (e) => live && setEntry({ store, stores, trips, data: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [active, store, games, books, movies, trips]);

  if (!active) return { data: null, error: null };
  if (!ready) return { data: null, error: "Sign in to preview your profile." };
  const current = entry && entry.store === store && entry.stores[0] === games && entry.stores[1] === books && entry.stores[2] === movies && entry.trips === trips ? entry : null;
  return { data: current?.data ?? null, error: current?.error ?? null };
}

export interface FriendItemsApi {
  /** Null until loaded; stays null after an error. */
  index: FriendIndex | null;
  /** Loads once; more calls do nothing while loading or loaded. After an error the next call tries again. */
  load(): void;
}

/** What accepted friends share in one library, loaded on the first `load()` and reused. */
export function useFriendItems(store: SharingStore | null, reader: ProfileReader | null, c: SharedCollection | null): FriendItemsApi {
  // A new object whenever the sources change: it tags the index and the request, so old ones never come back.
  const source = useMemo(() => ({ store, reader, c }), [store, reader, c]);
  const [entry, setEntry] = useState<{ source: object; index: FriendIndex } | null>(null);
  const requested = useRef<object | null>(null);

  const load = useCallback(() => {
    const { store, reader, c } = source;
    if (!store || !reader || !c || requested.current === source) return;
    requested.current = source;
    const fetchIndex = async () => {
      const friends = await store.friends();
      const ids = friends.filter((f) => f.status === "accepted").map((f) => f.userId);
      const items = ids.length ? await reader.sharedItemsOf(c, ids) : new Map<string, SharedItem[]>();
      return buildFriendIndex(COLLECTIONS[c], friends, items);
    };
    fetchIndex().then(
      (index) => {
        if (requested.current === source) setEntry({ source, index });
      },
      () => {
        if (requested.current === source) requested.current = null;
      },
    );
  }, [source]);

  const index = entry && entry.source === source ? entry.index : null;
  return useMemo(() => ({ index, load }), [index, load]);
}
