// The libraries on the home picker (Backlog.dc.html LIB_DEFS / PALETTES) and
// who may see the private ones. Access to data is enforced server-side by RLS;
// these lists only decide what the UI shows.

export type LibraryKey = "games" | "books" | "movies" | "expenses" | "trips";

export interface LibraryDef {
  key: LibraryKey;
  label: string;
  desc: string;
}

export const LIBRARIES: LibraryDef[] = [
  { key: "games", label: "Games", desc: "Backlog, stats & roulette" },
  { key: "books", label: "Books", desc: "Reading list, stats & roulette" },
  { key: "movies", label: "Movies", desc: "Watchlist, stats & roulette" },
  { key: "expenses", label: "Expenses", desc: "Transactions, months & stats" },
  { key: "trips", label: "Trips", desc: "Research & itinerary planning" },
];

export const LIBRARY_KEYS = LIBRARIES.map((d) => d.key);

export const ADMIN_UID = "8ca752c7-962b-4bcf-98a6-392d168b6481";

export const isAdmin = (uid: string | null | undefined) => uid === ADMIN_UID;
