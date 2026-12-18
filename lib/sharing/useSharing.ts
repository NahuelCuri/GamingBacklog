"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage, getSupabase } from "@/lib/supabase";
import {
  normalizeHandle,
  supabaseProfileReader,
  supabaseSharingStore,
  type Friend,
  type FriendRequestResult,
  type Profile,
  type ProfileReader,
  type ProfileUpdateResult,
  type SharingStore,
} from "./store";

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
