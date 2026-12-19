"use client";

// Trip Planner (members only): a home with every trip, and a board per trip with
// Cards / Itinerary / Map tabs, card and trip editors, compare mode and a
// currency converter. Ported from legacy-src/Trip Planner.dc.html.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons";
import { LibraryFab } from "@/components/collection/LibraryFab";
import { TRIPS_MOBILE_QUERY, useIsMobile } from "@/lib/hooks/useIsMobile";
import { useAuth } from "@/lib/auth";
import { rememberSummary, tripsSummary } from "@/lib/home";
import {
  blankCard, blankTrip, cleanCard, cleanTrip, moveCardDay, moveCardOrder, setCardDay, tripCards,
  type CardDraft, type Trip, type TripCard, type TripData,
} from "@/lib/trips/model";
import type { SharingStore } from "@/lib/sharing/store";
import { useSharingStore } from "@/lib/sharing/useSharing";
import type { ShareResult, TripPerson, TripStore } from "@/lib/trips/store";
import { useTripStore, useTrips, type TripsState } from "@/lib/trips/useTrips";
import { CompareDrawer, type CompareState, openInCompare } from "./CompareDrawer";
import { CardEditorDialog, CardViewDialog, DeleteTripDialog, ShareTripDialog, TripEditorDialog } from "./dialogs";
import { TripBoard } from "./TripBoard";
import { TripsHome } from "./TripsHome";
import { TripTour, tourSeen } from "./TripTour";
import { Button, IconButton } from "./ui";

export type BoardTab = "cards" | "itinerary" | "map";

interface Nav {
  view: "home" | "board";
  tripId: string | null;
  boardTab: BoardTab;
  viewCard: string | null;
}

const HOME: Nav = { view: "home", tripId: null, boardTab: "cards", viewCard: null };

function readNav(search: string): Nav {
  const p = new URLSearchParams(search);
  const nav = { ...HOME };
  const trip = p.get("trip");
  if (trip) Object.assign(nav, { view: "board", tripId: trip });
  const tab = p.get("tab") as BoardTab | null;
  if (tab && ["cards", "itinerary", "map"].includes(tab)) nav.boardTab = tab;
  nav.viewCard = p.get("card");
  return nav;
}

function navUrl(n: Nav): string {
  const p = new URLSearchParams(location.search);
  ["trip", "tab", "card"].forEach((k) => p.delete(k));
  if (n.view === "board" && n.tripId) {
    p.set("trip", n.tripId);
    p.set("tab", n.boardTab);
  }
  if (n.viewCard) p.set("card", n.viewCard);
  const q = p.toString();
  return location.pathname + (q ? "?" + q : "") + location.hash;
}

/** Trip, tab and open card live in the query string (every change is a history entry, as in legacy). */
function useNav() {
  const [nav, setNavState] = useState<Nav>(HOME);
  // The latest nav, so back-to-back setNav calls compose without reading it inside an updater.
  const current = useRef<Nav>(HOME);
  useEffect(() => {
    const sync = () => {
      current.current = readNav(location.search);
      setNavState(current.current);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  // Push outside the state updater: Next's router listens to pushState, and updating
  // it from inside another component's updater is a setState-during-render.
  const setNav = useCallback((patch: Partial<Nav>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    const url = navUrl(next);
    if (url !== location.pathname + location.search + location.hash) history.pushState({ tp: 1 }, "", url);
    setNavState(next);
  }, []);
  return [nav, setNav] as const;
}

export type CardModal = CardDraft & { __new?: boolean };
/** A trip being edited; a new one may carry emails to invite once it's created. */
export type TripModal = Trip & { __new?: boolean; invites?: string[] };

export interface TripAccess {
  /** The user owns the trip (also when nobody is listed: a trip just made, or a store without sharing). */
  owner: boolean;
  /** Owner first, then guests. */
  people: TripPerson[];
}

export interface TripCtx {
  data: TripsState;
  /** The signed-in account. */
  me: string | null;
  access(tripId: string): TripAccess;
  openShare(): void;
  /** Shows the board tour (again). */
  startTour(): void;
  isMobile: boolean;
  trip: Trip | null;
  /** Cards of the open trip, in stored order. */
  cards: TripCard[];
  nav: Nav;
  setTab(t: BoardTab): void;
  persist(patch: Partial<TripData>): Promise<void>;
  openTrip(id: string): void;
  goHome(): void;
  openCard(id: string): void;
  openEdit(id: string): void;
  /** A new card's editor; `seed` fills in some of its fields. */
  newCard(seed?: Partial<TripCard>): void;
  newTrip(): void;
  editTrip(id: string): void;
  moveDay(id: string, dir: number): void;
  moveOrder(id: string, dir: number): void;
  /** Puts a card on a day (null = the pool), announced. */
  moveCard(id: string, day: number | null): void;
  /** Shows an Undo notice that puts `before` back. */
  offerUndo(label: string, before: Partial<TripData>): void;
  announce(msg: string): void;
  poolFilter: string;
  setPoolFilter(v: string): void;
  compare: CompareState;
  setCompare(fn: (c: CompareState) => CompareState): void;
}

const Ctx = createContext<TripCtx | null>(null);

export function useTripCtx(): TripCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTripCtx must be used inside TripPlanner");
  return c;
}

/** After a move re-renders the board, focus goes back to the card that moved (unless a menu has it). */
const refocusCard = (id: string) =>
  setTimeout(() => {
    if (document.querySelector('[aria-modal="true"]')) return;
    document.querySelector<HTMLElement>(`[data-flip="${id.replace(/["\\]/g, "\\$&")}"] > button`)?.focus();
  }, 30);

/** `store` and `sharing` override the signed-in member's Supabase stores (dev preview, tests). */
export function TripPlanner({ store: override, sharing: sharingOverride }: { store?: TripStore | null; sharing?: SharingStore | null }) {
  const userStore = useTripStore();
  const store = override === undefined ? userStore : override;
  const userSharing = useSharingStore();
  const sharingStore = sharingOverride === undefined ? userSharing : sharingOverride;
  const { state: data, persist, reload, retry, dismissSyncError } = useTrips(store);
  const { user } = useAuth();
  const me = user?.id ?? null;
  // Numbers for the Trips tile on the home page, kept on this device.
  useEffect(() => {
    if (override === undefined && data.status === "ready") rememberSummary(user?.id, "trips", tripsSummary(data.trips));
  }, [override, data.status, data.trips, user?.id]);
  const isMobile = useIsMobile(TRIPS_MOBILE_QUERY);
  const [nav, setNav] = useNav();
  const [modal, setModal] = useState<CardModal | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [tripModal, setTripModal] = useState<TripModal | null>(null);
  const [delTrip, setDelTrip] = useState<{ id: string; name: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareNotice, setShareNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [undo, setUndo] = useState<{ id: number; label: string; before: Partial<TripData> } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [liveMsg, setLiveMsg] = useState("");
  const [poolFilter, setPoolFilter] = useState("all");
  const [compare, setCompare] = useState<CompareState>({ on: false, open: [], min: false, h: null, zoom: 1 });
  const [touring, setTouring] = useState(false);

  const trip = (nav.view === "board" && data.trips.find((t) => t.id === nav.tripId)) || null;
  const cards = useMemo(() => tripCards(data.cards, trip?.id ?? null), [data.cards, trip?.id]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // The first trip opened on this device starts the tour (once per page load at most).
  const autoTour = useRef(false);
  useEffect(() => {
    if (autoTour.current || data.status !== "ready" || !trip || nav.viewCard || tourSeen()) return;
    autoTour.current = true;
    setTouring(true);
  }, [data.status, trip, nav.viewCard]);

  const openEdit = useCallback((id: string) => {
    const c = data.cards.find((x) => x.id === id);
    if (!c) return;
    setConfirmDel(false);
    setModal({ ...c, tags: [...(c.tags || [])], tagInput: "", price: (c.price == null ? "" : String(c.price)) as never });
  }, [data.cards]);

  const offerUndo = useCallback((label: string, before: Partial<TripData>) => {
    clearTimeout(undoTimer.current);
    setUndo({ id: Date.now(), label, before });
    undoTimer.current = setTimeout(() => setUndo(null), 8000);
  }, []);

  const access = useCallback(
    (tripId: string): TripAccess => {
      const people = data.people.filter((p) => p.trip === tripId).sort((a, b) => +(b.role === "owner") - +(a.role === "owner"));
      const owner = people.find((p) => p.role === "owner");
      return { owner: !owner || owner.user === me, people };
    },
    [data.people, me],
  );

  const ctx = useMemo<TripCtx>(
    () => ({
      data, me, access, isMobile, trip, cards, nav, persist, poolFilter, setPoolFilter, compare,
      openShare: () => {
        setShareNotice(null);
        setSharing(true);
      },
      startTour: () => setTouring(true),
      setCompare: (fn) => setCompare(fn),
      setTab: (boardTab) => setNav({ boardTab }),
      openTrip: (id) => {
        setPoolFilter("all");
        setCompare((c) => ({ ...c, open: [] }));
        setNav({ view: "board", tripId: id, boardTab: "cards" });
      },
      goHome: () => {
        setCompare((c) => ({ ...c, open: [] }));
        setNav({ view: "home", tripId: null });
      },
      openCard: (id) => (compare.on ? setCompare((c) => openInCompare(c, id)) : setNav({ viewCard: id })),
      openEdit,
      newCard: (seed) => {
        if (!trip) return;
        setConfirmDel(false);
        setModal({ ...blankCard(trip.id), ...seed, price: "" as never, tagInput: "", __new: true });
      },
      newTrip: () => setTripModal({ ...blankTrip(), budget: "" as never, __new: true }),
      editTrip: (id) => {
        const t = data.trips.find((x) => x.id === id);
        if (t) setTripModal({ ...t, budget: (t.budget == null ? "" : String(t.budget)) as never, __new: false });
      },
      moveDay: (id, dir) => {
        const r = moveCardDay(data.cards, id, dir, trip?.dayCount || 0);
        if (!r) return;
        void persist({ cards: r.cards });
        setLiveMsg(r.message);
        refocusCard(id);
      },
      moveOrder: (id, dir) => {
        const r = moveCardOrder(data.cards, id, dir);
        if (!r) return;
        void persist({ cards: r.cards });
        setLiveMsg(r.message);
        refocusCard(id);
      },
      moveCard: (id, day) => {
        const c = data.cards.find((x) => x.id === id);
        if (!c || (c.day ?? null) === day) return;
        void persist({ cards: setCardDay(data.cards, id, day) });
        setLiveMsg((c.title || "Card") + " moved to " + (day == null ? "the pool" : "day " + day));
        refocusCard(id);
      },
      offerUndo,
      announce: setLiveMsg,
    }),
    [data, me, access, isMobile, trip, cards, nav, persist, poolFilter, compare, setNav, openEdit, offerUndo],
  );

  const saveCard = (m: CardModal) => {
    const { __new, ...draft } = m;
    const clean = cleanCard(draft);
    void persist({ cards: __new ? [...data.cards, clean] : data.cards.map((c) => (c.id === clean.id ? clean : c)) });
    setModal(null);
  };

  const deleteCard = (m: CardModal) => {
    if (!confirmDel) return setConfirmDel(true);
    const before = data.cards;
    void persist({ cards: before.filter((c) => c.id !== m.id) });
    setModal(null);
    setConfirmDel(false);
    offerUndo((m.title || "Card") + " deleted", { cards: before });
  };

  const saveTrip = async (d: TripModal) => {
    const { __new, invites = [], ...rest } = d;
    const clean = cleanTrip(rest);
    setTripModal(null);
    if (!__new) return void persist({ trips: data.trips.map((x) => (x.id === clean.id ? clean : x)) });
    const saved = persist({ trips: [...data.trips, clean] });
    ctx.openTrip(clean.id);
    if (!invites.length || !store) return;
    // Invites need the trip stored first (only its owner can share it).
    await saved;
    const results = await Promise.all(invites.map((email) => store.share(clean.id, email).catch((): ShareResult | "error" => "error")));
    await reload();
    setShareNotice(inviteNotice(invites, results));
    setSharing(true);
  };

  const confirmDeleteTrip = (id: string) => {
    void persist({ trips: data.trips.filter((x) => x.id !== id), cards: data.cards.filter((c) => c.trip !== id) });
    setDelTrip(null);
    setTripModal(null);
    ctx.goHome();
  };

  const share = async (tripId: string, email: string): Promise<ShareResult> => {
    if (!store) return "not_owner";
    const r = await store.share(tripId, email);
    if (r === "ok") await reload();
    return r;
  };

  const unshare = async (tripId: string, userId: string) => {
    if (!store) return;
    await store.unshare(tripId, userId);
    if (userId === me) {
      setSharing(false);
      ctx.goHome();
    }
    await reload();
  };

  const viewed = nav.viewCard ? data.cards.find((c) => c.id === nav.viewCard) : undefined;

  let body: ReactNode;
  if (data.status === "loading") body = <LoadingHome />;
  else if (data.status === "error")
    body = (
      <Centered>
        <div role="alert" className="flex max-w-sm flex-col items-center gap-3">
          <div className="text-base font-bold text-text">Could not load your trips</div>
          <div className="text-13 text-muted">{data.loadError}</div>
          <Button variant="primary" onClick={retry}>
            Retry
          </Button>
        </div>
      </Centered>
    );
  else if (nav.view === "board" && !trip)
    body = (
      <Centered>
        <div className="flex max-w-sm flex-col items-center gap-3">
          <div className="text-base font-bold text-text">This trip isn’t here</div>
          <div className="text-13 text-muted">It may have been deleted, or the link is from another account.</div>
          <Button variant="primary" onClick={ctx.goHome}>
            See all trips
          </Button>
        </div>
      </Centered>
    );
  else body = trip ? <TripBoard /> : <TripsHome />;

  return (
    <Ctx.Provider value={ctx}>
      <div className="tp-root min-h-dvh bg-bg text-text">
        <a href="#tp-main" className="tp-skip">
          Skip to content
        </a>
        {data.syncError && (
          <div role="alert" className="fixed top-3 left-1/2 z-[var(--z-toast)] flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-[10px] border border-[color-mix(in_srgb,var(--neg)_40%,transparent)] bg-[color-mix(in_srgb,var(--neg)_14%,var(--surface))] px-3.5 py-2 text-13 text-text shadow-[var(--shadow-float)]">
            <span>Some changes were not saved: {data.syncError}. Showing what is stored now.</span>
            <Button size="sm" variant="ghost" onClick={dismissSyncError}>
              Dismiss
            </Button>
          </div>
        )}
        {body}

        {viewed && <CardViewDialog card={viewed} onClose={() => setNav({ viewCard: null })} onEdit={() => { setNav({ viewCard: null }); openEdit(viewed.id); }} />}
        {modal && (
          <CardEditorDialog
            modal={modal}
            setModal={setModal}
            confirmDel={confirmDel}
            onSave={saveCard}
            onDelete={deleteCard}
            onClose={() => {
              setModal(null);
              setConfirmDel(false);
            }}
          />
        )}
        {tripModal && (
          <TripEditorDialog
            modal={tripModal}
            setModal={setTripModal}
            onSave={saveTrip}
            onClose={() => setTripModal(null)}
            onDelete={access(tripModal.id).owner ? () => setDelTrip({ id: tripModal.id, name: tripModal.name || "Untitled trip" }) : undefined}
          />
        )}
        {sharing && trip && (
          <ShareTripDialog
            trip={trip}
            me={me}
            access={access(trip.id)}
            notice={shareNotice}
            sharing={sharingStore}
            onVisibility={(v) => void persist({ trips: data.trips.map((x) => (x.id === trip.id ? { ...x, visibility: v } : x)) })}
            onShare={(email) => share(trip.id, email)}
            onRemove={(userId) => unshare(trip.id, userId)}
            onClose={() => setSharing(false)}
          />
        )}
        {touring && trip && <TripTour onClose={() => setTouring(false)} />}
        {delTrip && <DeleteTripDialog name={delTrip.name} onCancel={() => setDelTrip(null)} onConfirm={() => confirmDeleteTrip(delTrip.id)} />}

        <div aria-live="polite" className="sr-only">
          {liveMsg}
        </div>

        {undo && (
          <div
            key={undo.id}
            role="status"
            className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+24px)] left-1/2 z-[var(--z-toast)] flex w-max max-w-[calc(100vw-24px)] items-center gap-3 overflow-hidden rounded-xl border border-wh bg-card py-2 pr-2 pl-4 shadow-[var(--shadow-pop)] [animation:gtoast_260ms_var(--ease-out)_both]"
            style={{ transform: "translateX(-50%)" }}
          >
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent opacity-55 [animation:gdrain_8s_linear_both]" />
            <span className="text-13 text-text2">{undo.label}</span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                clearTimeout(undoTimer.current);
                void persist(undo.before);
                setUndo(null);
              }}
            >
              Undo
            </Button>
            <IconButton
              aria-label="Dismiss"
              onClick={() => {
                clearTimeout(undoTimer.current);
                setUndo(null);
              }}
            >
              <CloseIcon size={13} />
            </IconButton>
          </div>
        )}

        {compare.on && <CompareDrawer />}
        {!compare.on && <LibraryFab current="trips" />}
      </div>
    </Ctx.Provider>
  );
}

/** "Invited a@x. No account uses b@y." for the invites sent with a new trip. */
function inviteNotice(emails: string[], results: (ShareResult | "error")[]) {
  const by = (r: ShareResult | "error") => emails.filter((_, i) => results[i] === r);
  const parts = [
    by("ok").length && "Invited " + by("ok").join(", ") + ".",
    by("not_found").length && "No account uses " + by("not_found").join(", ") + ". They need to sign up first.",
    by("self").length && "You don’t need to invite yourself.",
    (by("error").length || by("not_owner").length) && "Couldn’t invite " + [...by("error"), ...by("not_owner")].join(", ") + ". Try again from here.",
  ].filter(Boolean);
  return { text: parts.join(" "), error: results.some((r) => r !== "ok") };
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-6 text-center">{children}</div>;
}

/** Placeholder trip tiles while the trips load. */
function LoadingHome() {
  return (
    <div role="status" aria-label="Loading your trips" className="mx-auto max-w-[1080px] px-4 pt-20 tp:px-7">
      <div className="tp-skeleton mb-3 h-9 w-56 rounded-lg" />
      <div className="tp-skeleton mb-8 h-4 w-16 rounded" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-[18px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="overflow-hidden rounded-2xl border border-wf bg-card">
            <div className="tp-skeleton h-24" />
            <div className="space-y-2.5 p-4">
              <div className="tp-skeleton h-5 w-3/5 rounded" />
              <div className="tp-skeleton h-3.5 w-2/5 rounded" />
              <div className="tp-skeleton mt-4 h-1.5 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
