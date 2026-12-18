"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { currentMonthKey } from "@/lib/collection/library";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { withBase } from "@/lib/paths";
import { collectionActions } from "./collection-actions";
import { collectionReducer, initialCollectionState, type CollectionAction, type CollectionState } from "./collection-state";
import type { CollectionStore } from "./store";
import { downloadJson, exportFileName, toExportJson } from "./transfer";

/**
 * One collection's state and actions for one store, outside React: actions read
 * the latest state directly, and a model whose store was replaced simply has no
 * subscribers left, so its late results go nowhere.
 */
function collectionModel(key: CollectionKey, store: CollectionStore | null, byMonth: boolean) {
  let state = initialCollectionState;
  const listeners = new Set<() => void>();
  const dispatch = (a: CollectionAction) => {
    state = collectionReducer(state, a);
    listeners.forEach((l) => l());
  };
  const actions = store
    ? collectionActions(store, dispatch, () => state, {
        backup: (items: Item[]) => downloadJson(exportFileName(key), toExportJson(items)),
        loadSeed: async () => {
          const res = await fetch(withBase(`/seeds/${key}.json`));
          if (!res.ok) throw new Error("Could not load the starter data.");
          return res.json();
        },
        firstMonth: byMonth ? () => currentMonthKey() : undefined,
      })
    : null;
  return {
    key,
    store,
    byMonth,
    actions,
    getState: (): CollectionState => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

/**
 * Loads one collection from `store` and exposes its state plus actions. Passing
 * a new store (another collection or user) starts over from empty and reloads;
 * late results from a previous store are ignored. `byMonth` starts with the
 * current month only; the rest is read with `loadMonth` / `loadAll` when a view
 * needs it.
 */
export function useCollection(key: CollectionKey, store: CollectionStore | null, { byMonth = false } = {}) {
  const [kept, setModel] = useState(() => collectionModel(key, store, byMonth));
  // A new store replaces the model during render, so no render returns the old
  // collection's rows next to the new store's actions.
  let model = kept;
  if (kept.key !== key || kept.store !== store || kept.byMonth !== byMonth) {
    model = collectionModel(key, store, byMonth);
    setModel(model);
  }
  const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);
  const { actions } = model;

  useEffect(() => {
    // never rejects: failures land in state. StrictMode's second call shares the first read.
    if (actions) void actions.refresh();
  }, [actions]);

  return { state, actions };
}
