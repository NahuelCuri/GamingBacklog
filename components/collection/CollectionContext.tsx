"use client";

import { createContext, useContext } from "react";
import type { CollectionConfig, CollectionKey, Item } from "@/lib/collection/types";
import type { UrlState } from "@/lib/collection/url-state";
import type { CollectionActions } from "@/lib/data/collection-actions";
import type { CollectionState } from "@/lib/data/collection-state";
import type { GoalsApi } from "@/lib/hooks/useGoals";
import type { CurrencyToggle } from "@/lib/hooks/useCurrency";
import type { FriendItemsApi } from "@/lib/sharing/useSharing";
import type { MoneyFormat } from "@/lib/spending";

export interface CollectionCtx {
  collection: CollectionKey;
  cfg: CollectionConfig;
  data: CollectionState;
  items: Item[];
  actions: CollectionActions | null;
  /** Present only when the config defines `goal` and there is a store. */
  goals: GoalsApi | null;
  money: MoneyFormat;
  /** Present only when the config defines `currency`. */
  currency?: CurrencyToggle | null;
  isMobile: boolean;
  /** The People tab is available: signed in with a sharing store, in a shareable library. */
  peopleAvailable?: boolean;
  /** Friends' items in this library, for the line under a review. Loaded on the first `load()`. */
  friendItems?: FriendItemsApi;
  url: UrlState;
  setUrl(patch: Partial<UrlState> | ((s: UrlState) => Partial<UrlState>)): void;
  /** The ledger month on screen ("YYYY-MM"); new rows default into it. */
  month: string;
  setMonth(k: string): void;
  openAdd(): void;
  openEdit(item: Item): void;
  /** The row open in the docked form, to highlight it in the table. */
  editingId?: string | null;
  /** The add/edit form is docked beside the table: rows don't expand, a click loads the row in the form. */
  dockOpen?: boolean;
  /** Set when the form can dock: the table hands over the element beside its rows. */
  setDockSlot?(el: HTMLElement | null): void;
  /** Deletes at once and offers Undo for a few seconds. */
  removeItem(item: Item): void;
  openShare(item: Item): void;
  openStatsImage(): void;
}

export const CollectionContext = createContext<CollectionCtx | null>(null);

export function useCollectionCtx(): CollectionCtx {
  const ctx = useContext(CollectionContext);
  if (!ctx) throw new Error("useCollectionCtx must be used inside a collection page");
  return ctx;
}

/** Slides a centered column left by --dock-shift while the form is docked. */
export const dockShift = " translate-x-[calc(var(--dock-shift,0px)*-1)] transition-transform duration-(--dur-base) ease-(--ease-out)";
