"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import type { CollectionKey } from "@/lib/collection/types";
import { supabaseGoalStore, type GoalStore, type Goals } from "@/lib/goals";
import { errorMessage, getSupabase } from "@/lib/supabase";

/** The signed-in user's goal store, or null while signed out. */
export function useGoalStore(): GoalStore | null {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMemo(() => {
    const sb = getSupabase();
    return sb && uid ? supabaseGoalStore(sb, uid) : null;
  }, [uid]);
}

export interface GoalsApi {
  /** Null until loaded. */
  goals: Goals | null;
  error: string | null;
  /** `null` removes that year's goal. Applied at once; put back if saving fails. */
  setGoal(year: number, target: number | null): Promise<void>;
}

/** One library's goals. Off (null) when the library has none or there's no store. */
export function useGoals(collection: CollectionKey, store: GoalStore | null, enabled: boolean): GoalsApi | null {
  // The goals carry the library and store they were loaded for; for any other they read as not loaded yet.
  const [entry, setEntry] = useState<{ store: GoalStore; collection: CollectionKey; goals: Goals; error: string | null } | null>(null);
  const current = entry && entry.store === store && entry.collection === collection ? entry : null;
  const goals = current?.goals ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!store || !enabled) return;
    let live = true;
    store.load(collection).then(
      (g) => live && setEntry({ store, collection, goals: g, error: null }),
      (e) => {
        if (!live) return;
        // A missing table (an old local DB without the migration) reads as "no goals", with the reason kept.
        setEntry({ store, collection, goals: {}, error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [store, enabled, collection]);

  const setGoal = useCallback(
    async (year: number, target: number | null) => {
      if (!store) return;
      // Writes one year into this library's goals (undefined clears it); other entries are left alone.
      const put = (value: number | undefined, err: string | null) =>
        setEntry((e) => {
          if (!e || e.store !== store || e.collection !== collection) return e;
          const next = { ...e.goals };
          if (value === undefined) delete next[year];
          else next[year] = value;
          return { ...e, goals: next, error: err };
        });
      // On failure only this year goes back, to what it was when the change was made.
      const before = goals?.[year];
      put(target ?? undefined, null);
      try {
        await (target == null ? store.remove(collection, year) : store.set(collection, year, target));
      } catch (e) {
        put(before, errorMessage(e, "The goal was not saved."));
      }
    },
    [store, collection, goals],
  );

  return useMemo(() => (store && enabled ? { goals, error, setGoal } : null), [store, enabled, goals, error, setGoal]);
}
