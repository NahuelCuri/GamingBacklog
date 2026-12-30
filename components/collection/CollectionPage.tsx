"use client";

// Collection route: loads the data, owns the URL-synced view and filters, and
// hosts the header, the active tab, the add/edit form and the library switcher.
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CloseIcon } from "@/components/icons";
import { accentButton, closeButton } from "@/components/ui/Pills";
import { AuthGate } from "@/components/auth/AuthGate";
import { useCollectionTheme } from "@/components/shell/useCollectionTheme";
import { COLLECTIONS } from "@/config/collections";
import { blankDraft, currentMonthKey, draftFromItem } from "@/lib/collection";
import type { CollectionKey, Item } from "@/lib/collection/types";
import type { CollectionStore } from "@/lib/data/store";
import type { GoalStore } from "@/lib/goals";
import { useAuth } from "@/lib/auth";
import { collectionSummary, rememberSummary } from "@/lib/home";
import { useCollection } from "@/lib/data/useCollection";
import { useStore } from "@/lib/data/useStore";
import { useCurrency } from "@/lib/hooks/useCurrency";
import { useGoals, useGoalStore } from "@/lib/hooks/useGoals";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { hasView } from "@/lib/collection/url-state";
import { useUrlState } from "@/lib/hooks/useUrlState";
import { SHARED_COLLECTIONS } from "@/lib/sharing/store";
import { useFriendItems, useProfileReader, useSharingStore } from "@/lib/sharing/useSharing";
import { CollectionContext, dockShift, type CollectionCtx } from "./CollectionContext";
import { CollectionHeader } from "./CollectionHeader";
import { ItemModal, type ModalState } from "./ItemModal";
import { LibraryFab } from "./LibraryFab";
import { LibraryView } from "./LibraryView";
import { MonthsView } from "./MonthsView";
import { PeopleView } from "./people/PeopleView";
import { RouletteView } from "./RouletteView";
import { ShareCardDialog } from "./share/ShareCardDialog";
import { ShareImageDialog } from "./share/ShareImageDialog";
import { StatsView } from "./stats/StatsView";

// Fields older rows don't store yet, filled in as they're read. Cached per row (and per
// derive function), so an unchanged row stays the same object and the table can tell
// what was edited. Weak keys: rows that leave the store are dropped with it.
const derivedRows = new WeakMap<(g: Item) => Item, WeakMap<Item, Item>>();
function derivedRow(derive: (g: Item) => Item, g: Item): Item {
  let rows = derivedRows.get(derive);
  if (!rows) derivedRows.set(derive, (rows = new WeakMap()));
  let x = rows.get(g);
  if (!x) rows.set(g, (x = derive(g)));
  return x;
}

export function CollectionPage({ collection }: { collection: CollectionKey }) {
  useCollectionTheme(collection);
  return (
    <AuthGate>
      <CollectionBody collection={collection} />
    </AuthGate>
  );
}

// Docked form: on wide screens the add/edit panel rides beside the table's rows, DOCK_GAP to the
// right of them. DOCK_MIN is the narrowest window where the table and panel both fit.
const DOCK_W = 520;
const DOCK_GAP = 24;
const DOCK_MIN = 1180 + DOCK_GAP + DOCK_W;

const isDirty = (m: ModalState) => m.base !== undefined && JSON.stringify(m.draft) !== m.base;

const alertClass = "mt-6 rounded-xl border border-neg/25 bg-neg/8 px-4 py-3 text-sm text-neg";

/** The collection UI. `store` and `goalStore` override the signed-in user's Supabase ones (dev preview). */
export function CollectionBody({
  collection,
  store,
  goalStore,
}: {
  collection: CollectionKey;
  store?: CollectionStore | null;
  goalStore?: GoalStore | null;
}) {
  const cfg = COLLECTIONS[collection];
  const userStore = useStore(collection);
  const userGoalStore = useGoalStore();
  const goals = useGoals(collection, goalStore === undefined ? userGoalStore : goalStore, !!cfg.goal);
  // Ledgers (expenses) read one month at a time; every other library reads everything.
  const { state: data, actions } = useCollection(collection, store === undefined ? userStore : store, { byMonth: !!cfg.ledgerMonth });
  const isMobile = useIsMobile();
  const wide = !useIsMobile(`(max-width: ${DOCK_MIN - 1}px)`);
  const { money, toggle: currency } = useCurrency(cfg.currency);
  const [rawUrl, setUrl] = useUrlState();
  const sharing = useSharingStore();
  const reader = useProfileReader();
  const shared = SHARED_COLLECTIONS.find((c) => c === collection) ?? null;
  const peopleAvailable = !!sharing && !!reader && !!shared;
  const friendItems = useFriendItems(peopleAvailable ? sharing : null, reader, shared);
  const url = useMemo(
    () => (hasView(cfg, rawUrl.view, peopleAvailable) ? rawUrl : { ...rawUrl, view: "library" as const }),
    [cfg, rawUrl, peopleAvailable],
  );
  const [modal, setModal] = useState<ModalState | null>(null);
  const [shareItem, setShareItem] = useState<Item | null>(null);
  const [statsImage, setStatsImage] = useState(false);
  const { user } = useAuth();
  const items = useMemo(() => {
    const d = cfg.derive;
    return d ? data.items.map((g) => derivedRow(d, g)) : data.items;
  }, [cfg, data.items]);

  // Deleting is one click; Undo puts the row back for a few seconds.
  const [undo, setUndo] = useState<{ item: Item; at: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const removeItem = useCallback(
    (g: Item) => {
      if (!actions) return;
      void actions.remove(g.id);
      clearTimeout(undoTimer.current);
      setUndo({ item: g, at: Date.now() });
      undoTimer.current = setTimeout(() => setUndo(null), 8000);
    },
    [actions],
  );
  const restore = () => {
    clearTimeout(undoTimer.current);
    if (undo) void actions?.save(undo.item);
    setUndo(null);
  };

  // Numbers for this library's tile on the home page, kept on this device.
  const own = store === undefined;
  useEffect(() => {
    if (own && data.status === "ready") rememberSummary(user?.id, collection, collectionSummary(collection, cfg, data.items, money));
  }, [own, data.status, data.items, user?.id, collection, cfg, money]);

  // Stats, months and the rest summarise the whole history, so they read it all.
  const needsAll = url.view !== "library";
  useEffect(() => {
    if (needsAll && data.status === "ready") actions?.loadAll().catch(() => {});
  }, [needsAll, data.status, actions]);
  const all = data.status === "ready" && data.full;

  // Ledgers show one month at a time; kept here so adding from the header lands in it too.
  const [month, setMonth] = useState(currentMonthKey);
  const dockable = wide;
  // The table offers a slot beside its rows; views without one keep the dialog.
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  const docked = dockable && !!modal && !!dockSlot;
  // The docked form stays open while you pick other rows. Switching away from unsaved
  // edits waits for an answer in the panel (save, discard or keep editing).
  const [pending, setPending] = useState<Item | "add" | null>(null);
  const modalNow = useRef(modal);
  useEffect(() => {
    modalNow.current = modal;
  }, [modal]);
  const show = useCallback(
    (to: Item | "add") => {
      const draft = to === "add" ? blankDraft(cfg, new Date(), cfg.ledgerMonth ? month : undefined) : draftFromItem(cfg, to);
      setPending(null);
      setModal({ mode: to === "add" ? "add" : "edit", draft, base: JSON.stringify(draft) });
    },
    [cfg, month],
  );
  const request = useCallback(
    (to: Item | "add") => {
      const m = modalNow.current;
      const same = !!m && (to === "add" ? m.mode === "add" : m.draft.id === to.id);
      if (dockable && m && !same && isDirty(m)) setPending(to);
      else if (!same) show(to);
    },
    [dockable, show],
  );
  const openAdd = useCallback(() => request("add"), [request]);
  const openEdit = useCallback((g: Item) => request(g), [request]);
  const closeModal = useCallback(() => {
    setPending(null);
    setModal(null);
  }, []);
  const editingId = docked && modal?.mode === "edit" ? String(modal.draft.id) : null;
  // Docked, the form renders in the table's lane (see ItemTable); otherwise as a dialog.
  const form = modal && (
    <ItemModal
      key={docked ? String(modal.draft.id ?? "new") : "modal"}
      modal={modal}
      setModal={setModal}
      onClose={closeModal}
      docked={docked}
      pending={
        docked && pending
          ? { title: pending === "add" ? null : String(pending[cfg.modal.titleField] || pending.title || ""), go: () => show(pending), stay: () => setPending(null) }
          : null
      }
    />
  );

  const ctx = useMemo<CollectionCtx>(
    () => ({
      collection, cfg, data, items, actions, goals, money, currency, isMobile, peopleAvailable, friendItems, url, setUrl, month, setMonth, openAdd, openEdit, removeItem,
      editingId,
      dockOpen: docked,
      setDockSlot: dockable ? setDockSlot : undefined,
      openShare: setShareItem,
      openStatsImage: () => setStatsImage(true),
    }),
    [collection, cfg, data, items, actions, goals, money, currency, isMobile, peopleAvailable, friendItems, url, setUrl, month, setMonth, openAdd, openEdit, removeItem, editingId, docked, dockable],
  );

  return (
    <CollectionContext.Provider value={ctx}>
      <div
        className="min-h-dvh"
        style={
          {
            "--rowpad": isMobile ? "11px" : "7px",
            "--dock-w": DOCK_W + "px",
            "--dock-gap": DOCK_GAP + "px",
            // Centres the table and the panel together.
            "--dock-shift": docked ? (DOCK_GAP + DOCK_W) / 2 + "px" : "0px",
          } as CSSProperties
        }
      >
        <CollectionHeader />
        <main className={"mx-auto max-w-[1180px]" + dockShift} style={{ padding: isMobile ? "0 14px calc(env(safe-area-inset-bottom, 0px) + 104px)" : "0 26px 80px" }}>
          {data.status === "error" && (
            <div role="alert" className={alertClass}>
              Could not load your {cfg.nounPlural}: {data.loadError}{" "}
              <button type="button" className="cursor-pointer underline" onClick={() => actions?.refresh()}>
                Retry
              </button>
            </div>
          )}
          {data.syncError && (
            <div role="alert" className={alertClass + " flex items-center gap-3"}>
              <span className="flex-1">Some changes were not saved: {data.syncError}. The list shows what is stored now.</span>
              <button type="button" className="cursor-pointer underline" onClick={() => actions?.dismissSyncError()}>
                Dismiss
              </button>
            </div>
          )}
          {data.status !== "error" && url.view === "library" && <LibraryView />}
          {needsAll && data.status !== "error" && !all && (
            <div aria-busy="true" className="py-16 text-center font-mono text-xs text-dim motion-safe:animate-pulse">
              loading…
            </div>
          )}
          {all && url.view === "stats" && <StatsView />}
          {all && url.view === "months" && <MonthsView />}
          {all && url.view === "roulette" && <RouletteView />}
          {all && url.view === "people" && sharing && reader && <PeopleView store={sharing} reader={reader} />}
        </main>
        {form && (docked ? createPortal(form, dockSlot!) : form)}
        {statsImage && <ShareImageDialog onClose={() => setStatsImage(false)} />}
        {shareItem && <ShareCardDialog item={shareItem} onClose={() => setShareItem(null)} />}
        {undo && (
          <div
            key={undo.at}
            role="status"
            className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+24px)] left-1/2 z-(--z-toast) flex w-max max-w-[calc(100vw-24px)] items-center gap-3 overflow-hidden rounded-xl border border-wh bg-card py-2 pr-2 pl-4 shadow-[var(--shadow-pop)] [animation:gtoast_260ms_var(--ease-out)_both]"
            style={{ transform: "translateX(-50%)" }}
          >
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent opacity-55 [animation:gdrain_8s_linear_both]" />
            <span className="truncate text-13 text-text2">{`“${String(undo.item[cfg.modal.titleField] || cfg.noun)}” deleted`}</span>
            <button type="button" onClick={restore} className={accentButton + " px-3.5 py-1.5 text-[13px]"}>
              Undo
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                clearTimeout(undoTimer.current);
                setUndo(null);
              }}
              className={closeButton}
            >
              <CloseIcon size={13} />
            </button>
          </div>
        )}
        <LibraryFab current={collection} />
      </div>
    </CollectionContext.Provider>
  );
}
