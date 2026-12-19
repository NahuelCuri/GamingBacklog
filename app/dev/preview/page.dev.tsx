"use client";

// Development-only: a collection UI running on its starter seed in memory,
// without signing in or touching Supabase. /dev/preview/?c=books
// (?c=trips shows the Trip Planner on its example trip; ?c=home the library
// picker with sample numbers; ?c=profile a public profile page, ?h= picks the handle.)
import { useEffect, useState } from "react";
import { CollectionBody } from "@/components/collection/CollectionPage";
import { ProfilePage } from "@/components/profile/ProfilePage";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { TopBar } from "@/components/shell/TopBar";
import { useCollectionTheme } from "@/components/shell/useCollectionTheme";
import { COLLECTIONS, isCollectionKey } from "@/config/collections";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { memoryStore, type CollectionStore } from "@/lib/data/store";
import { memoryGoalStore } from "@/lib/goals";
import {
  memoryProfileReader, memorySharingStore, SHARED_COLLECTIONS,
  type MemorySharingState, type ProfileReader, type SharedCollection, type SharedItem, type SharedTrip,
} from "@/lib/sharing/store";
import { withBase } from "@/lib/paths";
import { LibraryPicker } from "@/components/home/LibraryPicker";
import { TripPlanner } from "@/components/trips/TripPlanner";
import { ADMIN_UID } from "@/config/libraries";
import { PreviewAuthProvider } from "@/lib/auth";
import { rememberLast, rememberSummary } from "@/lib/home";
import { seedTrips } from "@/lib/trips/model";
import { memoryTripStore } from "@/lib/trips/store";
import { useSearchParam } from "@/lib/hooks/useSearchParam";

const IS_DEV = process.env.NODE_ENV === "development";

/** The 17 `shareable_fields` rows S7a seeds for trips and their cards (`lat` stands for the location, key `loc`). */
const tripField = (field: string, kind: "locked" | "friends" | "both" | "none", key = field) => ({
  field,
  key,
  locked: kind === "locked",
  defaultFriends: kind !== "none",
  defaultPublic: kind === "locked" || kind === "both",
});
const TRIP_FIELDS: MemorySharingState["tripFields"] = {
  trips: [tripField("name", "locked"), tripField("subtitle", "both"), tripField("cover", "both")],
  trip_cards: [
    tripField("title", "locked"), tripField("type", "locked"), tripField("sort_order", "locked", "order"),
    tripField("status", "friends"), tripField("priority", "friends"), tripField("tags", "both"), tripField("region", "both"),
    tripField("country", "both"), tripField("lat", "friends", "loc"), tripField("notes", "none"), tripField("source", "friends"),
    tripField("start_time", "friends", "startTime"), tripField("duration", "both"), tripField("day", "both"),
  ],
};

export default function PreviewPage() {
  // Nothing until the URL is read on the client; then ?c=, games by default.
  const c = useSearchParam("c");
  const key: CollectionKey | "trips" | "home" | "profile" | "settings" | null =
    c === undefined ? null : c === "trips" || c === "home" || c === "profile" || c === "settings" || (c !== null && isCollectionKey(c)) ? c : "games";
  if (!IS_DEV) return <p className="p-8 text-muted">Only available in development.</p>;
  if (key === "settings") return <SettingsPreview />;
  if (key === "trips") return <TripsPreview />;
  if (key === "home") return <HomePreview />;
  if (key === "profile") return <ProfilePreview />;
  return key ? <Preview collection={key} /> : null;
}

const PREVIEW_USER = { id: ADMIN_UID, email: "preview@localhost" };

function HomePreview() {
  const [ready] = useState(() => {
    const u = PREVIEW_USER.id;
    rememberSummary(u, "games", { metrics: [{ value: "148", label: "games" }, { value: "6", label: "playing", accent: true }, { value: "58", label: "played" }] });
    rememberSummary(u, "books", { metrics: [{ value: "64", label: "books" }, { value: "3", label: "reading", accent: true }] });
    rememberSummary(u, "movies", { metrics: [{ value: "212", label: "titles" }, { value: "2", label: "watching", accent: true }] });
    rememberSummary(u, "expenses", { metrics: [{ value: "$1,624", label: "spent", accent: true }, { value: "$1,026", label: "saved" }], note: "September 2026" });
    rememberSummary(u, "trips", { metrics: [{ value: "2", label: "trips", accent: true }], note: "Next: Japan in 23 days" });
    if (!new URLSearchParams(location.search).has("keep")) rememberLast(u, "games");
    return true;
  });
  return ready ? (
    <PreviewAuthProvider user={PREVIEW_USER}>
      <LibraryPicker />
    </PreviewAuthProvider>
  ) : null;
}

function SettingsPreview() {
  const [sharing] = useState(() =>
    memorySharingStore({
      profile: { userId: "me", handle: "preview_me", displayName: "Preview Me", isPublic: true },
      friends: [
        { userId: "u-ana", handle: "ana_g", displayName: "Ana G", status: "accepted", incoming: false },
        { userId: "u-leo", handle: "leo_m", displayName: null, status: "pending", incoming: true },
      ],
    }),
  );
  return (
    <PreviewAuthProvider user={PREVIEW_USER}>
      <div className="min-h-dvh">
        <TopBar kicker="// settings" />
        <SettingsPage sharing={sharing} />
      </div>
    </PreviewAuthProvider>
  );
}

const PREVIEW_OWNER = "preview-owner";
const PREVIEW_SIZE: Record<SharedCollection, number> = { games: 14, books: 6, movies: 5 };

/** One trip shared with friends: three cards over two days, one with a location. */
const PREVIEW_TRIP: SharedTrip & { ownerId: string } = {
  ownerId: PREVIEW_OWNER,
  audience: "friends",
  dateMode: "exact",
  trip: { id: "pt1", name: "Kyoto in spring", subtitle: "Temples and food", start: "2027-05-03", end: "2027-05-12", dayCount: 10 },
  cards: [
    { id: "pc1", trip: "pt1", title: "Fushimi Inari", type: "place", status: "confirmed", priority: "must", region: "Fushimi", country: "jp", loc: { lat: 34.9671, lng: 135.7727 }, day: 1, order: 0 },
    { id: "pc2", trip: "pt1", title: "Nishiki Market lunch", type: "food", status: "idea", tags: ["street food"], day: 1, order: 1 },
    { id: "pc3", trip: "pt1", title: "Day trip to Nara", type: "activity", status: "booked", startTime: "09:00", duration: "6h", day: 2, order: 2 },
  ],
};

/** The item with only the `keep` fields. */
function pick(item: Item, keep: Set<string>): Item {
  const out: Item = { id: item.id };
  for (const [k, v] of Object.entries(item)) if (keep.has(k)) out[k] = v;
  return out;
}

/** A public profile built from each starter seed, keeping a few fields per item. */
function ProfilePreview() {
  const h = useSearchParam("h");
  const [reader, setReader] = useState<ProfileReader | null>(null);
  useEffect(() => {
    Promise.all(
      SHARED_COLLECTIONS.map((c) =>
        fetch(withBase(`/seeds/${c}.json`))
          .then((r) => r.json())
          .then((list: Item[]) => {
            const cfg = COLLECTIONS[c];
            const keep = new Set(["id", cfg.detail.reviewField, ...cfg.table.columns.flatMap((col) => (col.of ? [col.key, col.of] : [col.key]))]);
            return list.slice(0, PREVIEW_SIZE[c]).map((item): SharedItem & { ownerId: string; collection: SharedCollection } => ({
              audience: "public",
              ownerId: PREVIEW_OWNER,
              collection: c,
              item: pick(item, keep),
            }));
          }),
      ),
    )
      .then((lists) =>
        setReader(
          memoryProfileReader({
            profiles: [{ userId: PREVIEW_OWNER, handle: "preview_friend", displayName: "Preview Friend", isPublic: true }],
            items: { all: lists.flat() },
            trips: [PREVIEW_TRIP],
          }),
        ),
      )
      .catch((e: unknown) => console.error("Could not load the seeds", e)); // fails npm run verify
  }, []);
  if (!reader || h === undefined) return null;
  return <ProfilePage handle={h ?? "preview_friend"} reader={reader} viewerId={null} sharing={null} stores={{ games: null, books: null, movies: null }} />;
}

function TripsPreview() {
  useCollectionTheme("trips");
  const [store] = useState(() => memoryTripStore(seedTrips(), { users: { "friend@example.com": "u-friend" } }));
  const [sharing] = useState(() => memorySharingStore({ tripFields: TRIP_FIELDS }));
  return <TripPlanner store={store} sharing={sharing} />;
}

function Preview({ collection }: { collection: CollectionKey }) {
  useCollectionTheme(collection);
  const [store, setStore] = useState<CollectionStore | null>(null);
  // The seed's books were finished in 2022–23, so those years have goals to look back on.
  const [goalStore] = useState(() => memoryGoalStore({ books: { [new Date().getFullYear()]: 24, 2023: 6, 2022: 2 } }));
  useEffect(() => {
    fetch(withBase(`/seeds/${collection}.json`))
      .then((r) => r.json())
      .then((items) => setStore(memoryStore(items)))
      .catch((e: unknown) => console.error(`Could not load the ${collection} seed`, e)); // fails npm run verify
  }, [collection]);
  return store ? <CollectionBody collection={collection} store={store} goalStore={goalStore} /> : null;
}
