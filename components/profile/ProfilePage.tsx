"use client";

// /u/?h=<handle>: someone's shared games, books and movies, read-only. Works signed out.
// The owner sees their own page as a friend or a visitor would (built in the browser from
// their own items and rules, since the views never show the owner their own friends view).
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { SharedLibrary } from "@/components/profile/SharedLibrary";
import { SharedTrips } from "@/components/profile/SharedTrips";
import { useShell } from "@/components/shell/ShellProvider";
import { TopBar } from "@/components/shell/TopBar";
import { useCollectionTheme } from "@/components/shell/useCollectionTheme";
import { accentButton, dangerButton, secondaryButton } from "@/components/ui/Pills";
import { LIBRARIES } from "@/config/libraries";
import { useAuth } from "@/lib/auth";
import type { CollectionStore } from "@/lib/data/store";
import { useStore } from "@/lib/data/useStore";
import { useSearchParam } from "@/lib/hooks/useSearchParam";
import { withBase } from "@/lib/paths";
import { previewShared, previewSharedTrips } from "@/lib/sharing/preview";
import { SHARED_COLLECTIONS, type ProfileReader, type SharedCollection, type SharedItem, type SharedTrip, type SharingStore } from "@/lib/sharing/store";
import type { TripStore } from "@/lib/trips/store";
import { useTripStore } from "@/lib/trips/useTrips";
import { useFriends, useOwnPreview, useProfileReader, useSharedProfile, useSharingStore } from "@/lib/sharing/useSharing";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const chip = "cursor-pointer rounded-[7px] border border-wd bg-topchip px-2.5 py-[7px] text-xs text-muted hover:text-text";
const small = " px-3 py-1.5 text-xs";

type Stores = Record<SharedCollection, CollectionStore | null>;

/** The route: reads the handle and the viewer, then hands everything to ProfilePage. */
export function ProfileRoute() {
  const handle = useSearchParam("h");
  const { status, user } = useAuth();
  const reader = useProfileReader();
  const sharing = useSharingStore();
  const games = useStore("games");
  const books = useStore("books");
  const movies = useStore("movies");
  const stores = useMemo<Stores>(() => ({ games, books, movies }), [games, books, movies]);
  const trips = useTripStore();
  // The first query must already know the viewer.
  if (handle === undefined || status === "loading") return null;
  return <ProfilePage handle={handle} reader={reader} viewerId={user?.id ?? null} sharing={sharing} stores={stores} trips={trips} />;
}

interface Props {
  handle: string | null;
  reader: ProfileReader | null;
  viewerId: string | null;
  sharing: SharingStore | null;
  stores: Stores;
  /** The owner's trip store, for their own preview. */
  trips?: TripStore | null;
}

export function ProfilePage({ handle, reader, viewerId, sharing, stores, trips = null }: Props) {
  const [reloadKey, setReloadKey] = useState(0);
  const state = useSharedProfile(reader, handle, viewerId, reloadKey);
  const profile = state.status === "ready" ? state.profile : null;
  const isOwner = !!profile && viewerId === profile.userId;
  const [mode, setMode] = useState<"friend" | "visitor">("friend");
  const own = useOwnPreview(sharing, stores, isOwner, trips);
  // `&t=<collection>` opens that tab (People cards link here).
  const t = useSearchParam("t");
  const initialTab = SHARED_COLLECTIONS.find((c) => c === t) ?? (t === "trips" ? "trips" : null);
  const fromPeople = useSearchParam("from") === "people";

  const shared = useMemo<{ items: Record<SharedCollection, SharedItem[]>; trips: SharedTrip[] } | null>(() => {
    if (state.status !== "ready") return null;
    if (!isOwner) return { items: state.items, trips: state.trips };
    if (!own.data) return null;
    const audience = mode === "friend" ? "friends" : "public";
    const d = own.data;
    const build = (c: SharedCollection) => previewShared(d[c].items, d[c].fields, d[c].sharing, audience, state.profile.isPublic);
    const t = d.trips;
    return {
      items: { games: build("games"), books: build("books"), movies: build("movies") },
      trips: t ? previewSharedTrips(t.trips, t.cards, t.fields, t.sharing, audience, state.profile.isPublic) : [],
    };
  }, [state, isOwner, own.data, mode]);

  let body;
  if (!reader) body = <div className="text-xs text-dim">Profiles need Supabase.</div>;
  else if (state.status === "loading" || (state.status === "ready" && !shared && !own.error)) body = <Loading />;
  else if (state.status === "error") body = <div className={errorBox}>{state.error}</div>;
  else if (state.status === "missing") {
    body = (
      <div>
        <div className="mb-3 text-sm text-text2">No profile here. It may not exist, or it isn&apos;t shared with you.</div>
        {!viewerId && (
          <a href={withBase("/")} className="text-xs text-accent hover:underline">
            Back to Backlog
          </a>
        )}
      </div>
    );
  } else if (own.error) body = <div className={errorBox}>{own.error}</div>;
  else if (state.status === "ready" && shared) {
    body = (
      <Ready
        profile={state.profile}
        shared={shared.items}
        trips={shared.trips}
        initialTab={initialTab}
        isOwner={isOwner}
        mode={mode}
        setMode={setMode}
        viewerId={viewerId}
        sharing={sharing}
        onChanged={() => setReloadKey((k) => k + 1)}
      />
    );
  }

  return (
    <div className="min-h-dvh">
      {viewerId ? <TopBar kicker="// profile" /> : <SignedOutHeader />}
      <main className="mx-auto max-w-[1100px] px-[22px] pb-16">
        {viewerId && <BackLink tab={initialTab} fromPeople={fromPeople} />}
        {body}
      </main>
    </div>
  );
}

/** Back to where the address says the viewer came from. */
function BackLink({ tab, fromPeople }: { tab: SharedCollection | "trips" | null; fromPeople: boolean }) {
  const label = LIBRARIES.find((l) => l.key === tab)?.label ?? "Libraries";
  const href = !tab ? "/" : `/${tab}/${fromPeople && tab !== "trips" ? "?view=people" : ""}`;
  return (
    <Link href={href} className="mb-2 inline-block font-mono text-[12px] text-dim hover:text-text">
      ← {label}
    </Link>
  );
}

function SignedOutHeader() {
  return (
    <header className="mx-auto max-w-[1100px] flex flex-wrap items-center gap-2.5 px-[22px] py-[18px]">
      <a href={withBase("/")} className="flex items-baseline gap-2.5" title="Backlog">
        <span translate="no" className="text-lg font-bold tracking-[-.02em] text-text">
          Backlog
        </span>
        <span className="font-mono text-[11px] text-accent">{"// profile"}</span>
      </a>
      <div className="flex-1" />
      <a href={withBase("/")} className={chip}>
        Sign in
      </a>
    </header>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="flex flex-col items-center justify-center gap-2 py-24">
      <span translate="no" className="text-lg font-bold tracking-[-.02em] text-text2 motion-safe:animate-pulse">
        Backlog
      </span>
      <span className="font-mono text-xs text-dim">loading…</span>
    </div>
  );
}

/** Applies the selected collection's palette while it's mounted. */
function Theme({ collection }: { collection: SharedCollection | "trips" }) {
  useCollectionTheme(collection);
  return null;
}

interface ReadyProps {
  profile: { userId: string; handle: string; displayName: string | null; isPublic: boolean };
  shared: Record<SharedCollection, SharedItem[]>;
  trips: SharedTrip[];
  /** The tab to open first, when it has something to show. */
  initialTab: SharedCollection | "trips" | null;
  isOwner: boolean;
  mode: "friend" | "visitor";
  setMode(m: "friend" | "visitor"): void;
  viewerId: string | null;
  sharing: SharingStore | null;
  onChanged(): void;
}

function Ready({ profile, shared, trips, initialTab, isOwner, mode, setMode, viewerId, sharing, onChanged }: ReadyProps) {
  const { openSettings } = useShell();
  const [picked, setPicked] = useState<SharedCollection | "trips" | null>(initialTab);
  const withItems: (SharedCollection | "trips")[] = [...SHARED_COLLECTIONS.filter((c) => shared[c].length > 0), ...(trips.length > 0 ? (["trips"] as const) : [])];
  const selected = picked && withItems.includes(picked) ? picked : (withItems[0] ?? null);
  const toFriends = SHARED_COLLECTIONS.some((c) => shared[c].some((x) => x.audience === "friends")) || trips.some((t) => t.audience === "friends");
  const items = selected && selected !== "trips" ? shared[selected].map((x) => x.item) : [];

  return (
    <div>
      {selected && <Theme collection={selected} />}
      <div className="mb-6 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-bold tracking-[-.02em]">{profile.displayName || "@" + profile.handle}</h1>
          <div className="font-mono text-xs text-dim">@{profile.handle}</div>
          <div className="mt-1 text-[11.5px] text-muted">{toFriends ? "Shared with friends" : "Public profile"}</div>
        </div>
        {viewerId && !isOwner && sharing && <FriendButton profile={profile} sharing={sharing} onChanged={onChanged} />}
        {isOwner && <CopyLink handle={profile.handle} />}
      </div>

      {isOwner && (
        <div className="mb-5 flex items-center gap-3">
          <span className="text-[11.5px] text-muted">Preview as</span>
          <div role="group" aria-label="Preview as" className="flex shrink-0 gap-[3px] rounded-[9px] border border-wd bg-inset p-[3px]">
            {(["friend", "visitor"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className="cursor-pointer rounded-md px-[14px] py-1.5 text-[12.5px] font-semibold text-muted transition-colors duration-200 not-aria-pressed:hover:bg-wc not-aria-pressed:hover:text-text aria-pressed:bg-accent aria-pressed:text-on-accent"
              >
                {m === "friend" ? "Friend" : "Visitor"}
              </button>
            ))}
          </div>
        </div>
      )}

      {isOwner && mode === "visitor" && !profile.isPublic && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-wd bg-card px-[14px] py-3 text-[13px] text-text2">
          <span>Your profile is private, so visitors see nothing. Make it public in Settings.</span>
          <button type="button" onClick={() => openSettings("profile")} className={accentButton + small}>
            Open Settings
          </button>
        </div>
      )}

      {withItems.length === 0 ? (
        !(isOwner && mode === "visitor" && !profile.isPublic) && <div className="text-sm text-dim">Nothing shared yet.</div>
      ) : (
        <>
          <div role="tablist" aria-label="Collections" className="mb-4 flex gap-2">
            {withItems.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={c === selected}
                onClick={() => setPicked(c)}
                className="cursor-pointer rounded-[9px] border border-wf bg-chip px-3.5 py-1.5 text-[13px] font-semibold text-text2 aria-selected:border-transparent aria-selected:bg-accent aria-selected:text-on-accent"
              >
                {LIBRARIES.find((l) => l.key === c)?.label ?? c} <span className="font-mono text-[11.5px] opacity-80">{c === "trips" ? trips.length : shared[c].length}</span>
              </button>
            ))}
          </div>
          {selected === "trips" && <SharedTrips key="trips" trips={trips} />}
          {selected && selected !== "trips" && <SharedLibrary key={selected} collection={selected} items={items} />}
        </>
      )}
    </div>
  );
}

function FriendButton({ profile, sharing, onChanged }: { profile: ReadyProps["profile"]; sharing: SharingStore; onChanged(): void }) {
  const { friends, error, request, respond, remove } = useFriends(sharing);
  const [armed, setArmed] = useState(false);
  const entry = friends?.find((f) => f.userId === profile.userId);
  if (!friends) return null;
  let button;
  if (!entry) {
    button = (
      <button
        type="button"
        onClick={() => {
          void request(profile.handle).then((r) => {
            if (r === "pending" || r === "accepted") onChanged();
          });
        }}
        className={accentButton + small}
      >
        Add friend
      </button>
    );
  } else if (entry.status === "accepted") {
    button = (
      <div className="flex items-center gap-2.5">
        <span className="text-xs text-muted">Friends</span>
        <button
          type="button"
          onClick={() => {
            if (armed) {
              setArmed(false);
              void remove(profile.userId).then(onChanged);
            } else setArmed(true);
          }}
          onBlur={() => setArmed(false)}
          className={dangerButton(armed) + " rounded-[9px]" + small}
        >
          {armed ? "Remove?" : "Remove friend"}
        </button>
      </div>
    );
  } else if (entry.incoming) {
    button = (
      <button
        type="button"
        onClick={() => {
          void respond(profile.userId, true).then(onChanged);
        }}
        className={accentButton + small}
      >
        Accept
      </button>
    );
  } else {
    button = (
      <button type="button" disabled className={secondaryButton + small}>
        Request sent
      </button>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1.5">
      {button}
      {error && <div className={errorBox}>{error}</div>}
    </div>
  );
}

function CopyLink({ handle }: { handle: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () => {
    void navigator.clipboard.writeText(location.origin + withBase("/u/?h=" + handle)).then(() => {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button type="button" onClick={copy} className={secondaryButton + small}>
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}
