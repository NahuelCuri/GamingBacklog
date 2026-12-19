// The pure half of `npm run db:seed`: decides every row the seed writes (docs/LOCAL_SEED_PLAN.md).
// No I/O: users, field lists and the starter seeds come in through `input`, so the rules
// (valid handles, ordered friendships, valid card keys, featured items that exist) are unit-tested.
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { statKey } from "@/lib/sharing/cards";
import type { Audience, SharedCollection, Visibility } from "@/lib/sharing/store";
import type { Trip, TripCard } from "@/lib/trips/model";

export const SEED_DOMAIN = "seed.test";

const COLLECTION_LIST: readonly SharedCollection[] = ["games", "books", "movies"];
const VISIBILITIES: readonly Visibility[] = ["private", "friends", "public"];

export type Relation = "self" | "friend" | "incoming" | "outgoing" | "stranger";
export type Featured = "played-top" | "private" | "first" | null;
export type RuleSet = "default" | "all";

export interface PersonSpec {
  handle: string;
  displayName: string | null;
  isPublic: boolean;
  relation: Relation;
  counts: Record<SharedCollection, number>;
  /** Fractions of the person's items per visibility (they sum to 1). */
  visibility: Record<Visibility, number>;
  /** Friends-rule fields (column names) to leave out. */
  except?: Partial<Record<SharedCollection, string[]>>;
  rules: RuleSet;
  publicRules?: RuleSet;
  cards: Partial<Record<SharedCollection, { featured: Featured; stats: string[] }>>;
}

const vis = (p: number, f: number, u: number): Record<Visibility, number> => ({ private: p, friends: f, public: u });
const counts = (games: number, books: number, movies: number) => ({ games, books, movies });

export const PEOPLE: PersonSpec[] = [
  {
    handle: "demo", displayName: "Demo Seed", isPublic: false, relation: "self",
    counts: counts(40, 8, 10), visibility: vis(0.3, 0.6, 0.1), rules: "default",
    cards: { games: { featured: "played-top", stats: ["statusCount:played", "statusCount:playing", "sum:hours", "avg:score"] } },
  },
  {
    handle: "ana_g", displayName: "Ana García", isPublic: true, relation: "friend",
    counts: counts(35, 6, 8), visibility: vis(0, 1, 0), rules: "all",
    cards: { games: { featured: "played-top", stats: ["statusCount:played", "sum:hours", "avg:score", "completion:played"] } },
  },
  {
    handle: "ben", displayName: "Ben", isPublic: false, relation: "friend",
    counts: counts(20, 0, 5), visibility: vis(0, 1, 0), rules: "default", cards: {},
  },
  {
    handle: "carla_m", displayName: "Carla Méndez", isPublic: false, relation: "friend",
    counts: counts(25, 4, 4), visibility: vis(0, 1, 0), rules: "all", except: { games: ["hours"] },
    cards: { games: { featured: null, stats: ["sum:hours", "avg:score"] } },
  },
  {
    handle: "dario", displayName: "Darío", isPublic: false, relation: "friend",
    counts: counts(15, 2, 6), visibility: vis(0, 1, 0), rules: "all", except: { games: ["status"], books: ["status"], movies: ["status"] },
    cards: {},
  },
  {
    handle: "eli_r", displayName: "Eli R.", isPublic: false, relation: "friend",
    counts: counts(12, 3, 3), visibility: vis(1, 0, 0), rules: "default",
    cards: { games: { featured: "private", stats: [] } },
  },
  {
    handle: "fede_rdlf", displayName: "Federico Alejandro Rodríguez de la Fuente", isPublic: true, relation: "friend",
    counts: counts(148, 10, 15), visibility: vis(0, 0.9, 0.1), rules: "all",
    cards: { games: { featured: null, stats: ["count:", "statusCount:played", "sum:hours", "completion:played"] } },
  },
  {
    handle: "gabi_x", displayName: null, isPublic: false, relation: "friend",
    counts: counts(18, 5, 5), visibility: vis(0.3, 0.7, 0), rules: "default",
    cards: { games: { featured: "private", stats: [] } },
  },
  {
    handle: "hugo_lee", displayName: "Hugo Lee", isPublic: false, relation: "friend",
    counts: counts(3, 10, 15), visibility: vis(0, 1, 0), rules: "all",
    cards: {
      books: { featured: "played-top", stats: ["statusCount:finished", "statusCount:reading", "avg:score"] },
      movies: { featured: "first", stats: [] },
    },
  },
  {
    handle: "ivan_p", displayName: "Iván Pérez", isPublic: true, relation: "incoming",
    counts: counts(10, 2, 2), visibility: vis(0, 1, 0), rules: "default", cards: {},
  },
  {
    handle: "julia_s", displayName: "Julia S.", isPublic: true, relation: "outgoing",
    counts: counts(10, 2, 2), visibility: vis(0, 1, 0), rules: "default", cards: {},
  },
  {
    handle: "kai", displayName: "Kai", isPublic: true, relation: "stranger",
    counts: counts(20, 3, 3), visibility: vis(0, 0.5, 0.5), rules: "default",
    cards: { games: { featured: null, stats: [] } },
  },
  {
    handle: "lola_v", displayName: "Lola Vega", isPublic: true, relation: "stranger",
    counts: counts(15, 5, 5), visibility: vis(0, 0, 1), rules: "all", publicRules: "all",
    cards: { games: { featured: "first", stats: [] } },
  },
  {
    handle: "mateo_ana", displayName: "Mateo", isPublic: true, relation: "stranger",
    counts: counts(10, 0, 0), visibility: vis(0, 0, 1), rules: "default", cards: {},
  },
  {
    handle: "nina_k", displayName: "Nina K.", isPublic: true, relation: "stranger",
    counts: counts(8, 8, 8), visibility: vis(0, 0, 1), rules: "default", cards: {},
  },
  {
    handle: "omar_t", displayName: "Omar Torres", isPublic: true, relation: "stranger",
    counts: counts(25, 0, 4), visibility: vis(0, 0, 1), rules: "default",
    cards: { games: { featured: "first", stats: [] } },
  },
  {
    handle: "pablo_h", displayName: "Pablo H.", isPublic: false, relation: "stranger",
    counts: counts(10, 0, 0), visibility: vis(0, 1, 0), rules: "default", cards: {},
  },
  {
    handle: "quinn", displayName: "Quinn", isPublic: false, relation: "stranger",
    counts: counts(5, 5, 5), visibility: vis(0, 1, 0), rules: "default", cards: {},
  },
  {
    handle: "ana_b", displayName: "Ana Bell", isPublic: true, relation: "stranger",
    counts: counts(12, 2, 2), visibility: vis(0, 0, 1), rules: "default", cards: {},
  },
  {
    handle: "rosa_long", displayName: "Rosa María Fernández-Castellanos y Ortega", isPublic: true, relation: "stranger",
    counts: counts(5, 1, 1), visibility: vis(0, 0, 1), rules: "default", cards: {},
  },
];

export interface ExtraFriendship { a: string; b: string; status: "pending" | "accepted"; requestedBy: string }

/** Friendships that don't involve `demo` (they matter when you sign in as someone else). */
export const EXTRA_FRIENDSHIPS: ExtraFriendship[] = [
  { a: "ana_g", b: "ben", status: "accepted", requestedBy: "ana_g" },
  { a: "ana_g", b: "fede_rdlf", status: "accepted", requestedBy: "fede_rdlf" },
  { a: "carla_m", b: "kai", status: "accepted", requestedBy: "carla_m" },
  { a: "lola_v", b: "ana_g", status: "pending", requestedBy: "lola_v" },
];

export interface TripSpec {
  id: string;
  owner: string;
  name: string;
  subtitle: string;
  visibility: Visibility;
  start: string;
  end: string;
  /** Share settings per audience; an audience that isn't listed gets rules for the visibility only. */
  dateModes: Partial<Record<Audience, "exact" | "month" | "duration" | "hidden">>;
  cards: { type: string; title: string; status: string; day: number | null; region?: string; country?: string }[];
}

export const TRIPS: TripSpec[] = [
  {
    id: "seed-demo-patagonia", owner: "demo", name: "Patagonia", subtitle: "Two weeks south", visibility: "friends",
    start: "2027-02-06", end: "2027-02-19", dateModes: { friends: "month" },
    cards: [
      { type: "transport", title: "Flight to El Calafate", status: "booked", day: 1, region: "Santa Cruz", country: "ar" },
      { type: "lodging", title: "Hostel in El Calafate", status: "booked", day: 1, region: "Santa Cruz", country: "ar" },
      { type: "place", title: "Perito Moreno Glacier", status: "confirmed", day: 2, region: "Santa Cruz", country: "ar" },
      { type: "activity", title: "Ice trekking", status: "researched", day: 2, region: "Santa Cruz", country: "ar" },
      { type: "transport", title: "Bus to El Chaltén", status: "idea", day: 4, region: "Santa Cruz", country: "ar" },
      { type: "activity", title: "Laguna de los Tres hike", status: "confirmed", day: 5, region: "Santa Cruz", country: "ar" },
      { type: "food", title: "Dinner at La Cervecería", status: "idea", day: 5, region: "Santa Cruz", country: "ar" },
      { type: "place", title: "Torres del Paine day trip", status: "researched", day: 8, region: "Magallanes", country: "cl" },
      { type: "todo", title: "Check passport validity", status: "idea", day: null },
    ],
  },
  {
    id: "seed-demo-tokyo", owner: "demo", name: "Tokyo", subtitle: "Someday", visibility: "private",
    start: "2027-10-02", end: "2027-10-12", dateModes: {},
    cards: [
      { type: "transport", title: "Flights to Narita", status: "idea", day: 1, region: "Chiba", country: "jp" },
      { type: "lodging", title: "Hotel in Shinjuku", status: "researched", day: 1, region: "Tokyo", country: "jp" },
      { type: "place", title: "Senso-ji", status: "idea", day: 2, region: "Tokyo", country: "jp" },
      { type: "food", title: "Tsukiji outer market breakfast", status: "idea", day: 3, region: "Tokyo", country: "jp" },
      { type: "activity", title: "teamLab Planets", status: "researched", day: 4, region: "Tokyo", country: "jp" },
      { type: "watch", title: "Studio Ghibli Museum", status: "idea", day: 5, region: "Tokyo", country: "jp" },
      { type: "research", title: "Day trip to Nikko or Hakone", status: "idea", day: null },
    ],
  },
  {
    id: "seed-ana-lisboa", owner: "ana_g", name: "Lisboa", subtitle: "Long weekend", visibility: "public",
    start: "2027-05-14", end: "2027-05-18", dateModes: { friends: "exact", public: "exact" },
    cards: [
      { type: "transport", title: "Flight to Lisbon", status: "booked", day: 1, region: "Lisboa", country: "pt" },
      { type: "lodging", title: "Apartment in Alfama", status: "booked", day: 1, region: "Lisboa", country: "pt" },
      { type: "food", title: "Pastéis de Belém", status: "idea", day: 2, region: "Lisboa", country: "pt" },
      { type: "place", title: "Miradouro da Senhora do Monte", status: "confirmed", day: 2, region: "Lisboa", country: "pt" },
      { type: "activity", title: "Tram 28 ride", status: "researched", day: 3, region: "Lisboa", country: "pt" },
      { type: "place", title: "Sintra day trip", status: "researched", day: 4, region: "Sintra", country: "pt" },
      { type: "food", title: "Fado dinner in Bairro Alto", status: "idea", day: 4, region: "Lisboa", country: "pt" },
      { type: "important", title: "Buy the Viva Viagem card", status: "idea", day: 1, region: "Lisboa", country: "pt" },
    ],
  },
  {
    id: "seed-fede-ruta40", owner: "fede_rdlf", name: "Roadtrip Ruta 40", subtitle: "North to south", visibility: "friends",
    start: "2027-01-09", end: "2027-01-30", dateModes: {},
    cards: [
      { type: "transport", title: "Rent a pickup in Salta", status: "booked", day: 1, region: "Salta", country: "ar" },
      { type: "place", title: "Quebrada de Cafayate", status: "confirmed", day: 2, region: "Salta", country: "ar" },
      { type: "lodging", title: "Cabin in Cafayate", status: "booked", day: 2, region: "Salta", country: "ar" },
      { type: "food", title: "Empanadas in Cachi", status: "idea", day: 3, region: "Salta", country: "ar" },
      { type: "place", title: "Cuesta del Obispo", status: "researched", day: 3, region: "Salta", country: "ar" },
      { type: "activity", title: "Wine tasting in Tafí del Valle", status: "idea", day: 5, region: "Tucumán", country: "ar" },
      { type: "place", title: "Talampaya National Park", status: "researched", day: 8, region: "La Rioja", country: "ar" },
      { type: "todo", title: "Spare tyre and fuel plan", status: "idea", day: null },
      { type: "research", title: "Gas stations south of Los Antiguos", status: "idea", day: null },
      { type: "important", title: "Cash for the Ruta 40 villages", status: "idea", day: null },
    ],
  },
];

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, so each handle seeds its own stream. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function shuffle<T>(xs: readonly T[], next: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface ShareableFieldRow { scope: string; field: string; locked: boolean; default_friends: boolean; default_public: boolean }

export interface SeedItem { userId: string; item: Item }
export interface SeedTrip { ownerId: string; trip: Trip }
export interface SeedTripCard { ownerId: string; card: TripCard }

export interface SeedPlan {
  profiles: { user_id: string; handle: string; display_name: string | null; is_public: boolean }[];
  friendships: { user_a: string; user_b: string; requested_by: string; status: "pending" | "accepted" }[];
  librarySettings: { user_id: string; collection: SharedCollection; default_visibility: Visibility }[];
  libraryShareRules: { user_id: string; collection: SharedCollection; audience: Audience; field: string }[];
  games: SeedItem[];
  books: SeedItem[];
  movies: SeedItem[];
  profileCards: { user_id: string; collection: SharedCollection; featured_id: string | null; stats: string[] }[];
  trips: SeedTrip[];
  tripCards: SeedTripCard[];
  tripShareRules: { trip_id: string; audience: Audience; scope: "trips" | "trip_cards"; field: string }[];
  tripShareSettings: { trip_id: string; audience: Audience; date_mode: "exact" | "month" | "duration" | "hidden"; hidden_card_types: string[] }[];
}

export interface SeedInput {
  ids: Record<string, string>;
  fields: ShareableFieldRow[];
  pools: Record<SharedCollection, Item[]>;
  /** The people to build; `PEOPLE` when left out (tests pass a changed list). */
  people?: readonly PersonSpec[];
}

/** Share of each status among a person's items; every key must be a status of the collection. */
const STATUS_WEIGHTS: Record<SharedCollection, Record<string, number>> = {
  games: { played: 0.5, playing: 0.1, backlog: 0.4 },
  books: { finished: 0.5, reading: 0.15, backlog: 0.2, paused: 0.075, dropped: 0.075 },
  movies: { completed: 0.5, watching: 0.1, backlog: 0.3, dropped: 0.1 },
};
const DONE_STATUS: Record<SharedCollection, string> = { games: "played", books: "finished", movies: "completed" };
const SCORE_FIELD: Record<SharedCollection, string> = { games: "score", books: "score", movies: "rating" };
/** Completion dates the starter seeds carry; kept only on completed items. */
const DONE_DATES: Record<SharedCollection, string[]> = { games: ["yearCompleted"], books: ["finished"], movies: ["finished"] };

function pick(weights: Record<string, number>, x: number): string {
  const entries = Object.entries(weights);
  let acc = 0;
  for (const [k, w] of entries) {
    acc += w;
    if (x < acc) return k;
  }
  return entries[entries.length - 1][0];
}

/** Splits `n` by fractions, keeping the total exact (largest remainder), and never zero for a used visibility. */
function splitCounts(n: number, fractions: Record<Visibility, number>): Record<Visibility, number> {
  const raw = VISIBILITIES.map((v) => ({ v, exact: n * fractions[v] }));
  const out: Record<Visibility, number> = { private: 0, friends: 0, public: 0 };
  for (const r of raw) out[r.v] = Math.floor(r.exact);
  let left = n - VISIBILITIES.reduce((s, v) => s + out[v], 0);
  const byRemainder = [...raw].sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)));
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left--) out[byRemainder[i].v]++;
  if (n > 0 && fractions.private > 0 && out.private === 0) {
    const biggest = VISIBILITIES.reduce((a, b) => (out[b] > out[a] ? b : a));
    out[biggest]--;
    out.private++;
  }
  return out;
}

const canSee = (item: Item): boolean => item.visibility === "friends" || item.visibility === "public";

function ruleFields(fields: ShareableFieldRow[], scope: string, set: RuleSet, audience: Audience): string[] {
  return fields
    .filter((f) => f.scope === scope && !f.locked && (set === "all" || (audience === "friends" ? f.default_friends : f.default_public)))
    .map((f) => f.field);
}

function buildItems(spec: PersonSpec, c: SharedCollection, pool: Item[], next: () => number, userId: string): SeedItem[] {
  const want = spec.counts[c];
  if (want > pool.length) throw new Error(`${spec.handle}: wants ${want} ${c} but the pool has ${pool.length}`);
  const cfg = COLLECTIONS[c];
  const statuses = new Set(cfg.statuses.map((s) => s.value));
  for (const k of Object.keys(STATUS_WEIGHTS[c])) if (!statuses.has(k)) throw new Error(`${c}: "${k}" is not a status`);

  // Shuffle the whole pool before taking `want`, so two people with the same count don't get the same items.
  const picked = shuffle(pool, next).slice(0, want);
  const split = splitCounts(want, spec.visibility);
  const visibilities = shuffle(VISIBILITIES.flatMap((v) => Array.from({ length: split[v] }, () => v)), next);
  const scoreField = SCORE_FIELD[c];

  return picked.map((base, i) => {
    const status = pick(STATUS_WEIGHTS[c], next());
    const done = status === DONE_STATUS[c];
    const score = 5 + Math.floor(next() * 6);
    const hours = 2 + Math.floor(next() * 79);
    const drop = new Set<string>([scoreField, ...(c === "games" ? ["hours"] : []), ...(done ? [] : DONE_DATES[c])]);
    const item: Item = { ...Object.fromEntries(Object.entries(base).filter(([k]) => !drop.has(k))), id: base.id, status, visibility: visibilities[i] };
    if (done) item[scoreField] = score;
    if (c === "games" && (status === "played" || status === "playing")) item.hours = hours;
    return { userId, item };
  });
}

export function buildSeed(input: SeedInput): SeedPlan {
  const { ids, fields, pools, people = PEOPLE } = input;
  const idOf = (handle: string): string => {
    const id = ids[handle];
    if (!id) throw new Error(`No user id for "${handle}"`);
    return id;
  };
  const plan: SeedPlan = {
    profiles: [], friendships: [], librarySettings: [], libraryShareRules: [], games: [], books: [], movies: [],
    profileCards: [], trips: [], tripCards: [], tripShareRules: [], tripShareSettings: [],
  };

  const friendship = (x: string, y: string, status: "pending" | "accepted", requester: string) => {
    const a = idOf(x), b = idOf(y);
    plan.friendships.push({ user_a: a < b ? a : b, user_b: a < b ? b : a, requested_by: idOf(requester), status });
  };

  for (const spec of people) {
    const userId = idOf(spec.handle);
    plan.profiles.push({ user_id: userId, handle: spec.handle, display_name: spec.displayName, is_public: spec.isPublic });
    if (spec.relation === "friend") friendship("demo", spec.handle, "accepted", spec.handle);
    if (spec.relation === "incoming") friendship("demo", spec.handle, "pending", spec.handle);
    if (spec.relation === "outgoing") friendship("demo", spec.handle, "pending", "demo");

    const next = rng(hash(spec.handle));
    const mostly = VISIBILITIES.reduce((a, b) => (spec.visibility[b] > spec.visibility[a] ? b : a));
    for (const c of COLLECTION_LIST) {
      plan.librarySettings.push({ user_id: userId, collection: c, default_visibility: mostly });
      const except = new Set(spec.except?.[c] ?? []);
      for (const field of ruleFields(fields, c, spec.rules, "friends")) {
        if (!except.has(field)) plan.libraryShareRules.push({ user_id: userId, collection: c, audience: "friends", field });
      }
      for (const field of ruleFields(fields, c, spec.publicRules ?? "default", "public")) {
        plan.libraryShareRules.push({ user_id: userId, collection: c, audience: "public", field });
      }

      const items = buildItems(spec, c, pools[c], next, userId);
      plan[c].push(...items);

      const card = spec.cards[c];
      if (!card) continue;
      const cfg = COLLECTIONS[c];
      const valid = new Set(cfg.stats.summary.map(statKey));
      for (const key of card.stats) if (!valid.has(key)) throw new Error(`${spec.handle}: "${key}" is not a ${c} stat`);
      if (card.stats.length > 4) throw new Error(`${spec.handle}: a ${c} card holds at most 4 stats`);

      const mine = items.map((x) => x.item);
      const scoreField = SCORE_FIELD[c];
      let featuredId: string | null = null;
      if (card.featured === "private") {
        const found = mine.find((x) => x.visibility === "private");
        if (!found) throw new Error(`${spec.handle}: the ${c} card wants a private item but there is none`);
        featuredId = found.id;
      } else if (card.featured === "first") {
        const found = mine.find(canSee);
        if (!found) throw new Error(`${spec.handle}: the ${c} card wants a visible item but there is none`);
        featuredId = found.id;
      } else if (card.featured === "played-top") {
        const done = mine.filter((x) => canSee(x) && x.status === DONE_STATUS[c]);
        if (!done.length) throw new Error(`${spec.handle}: the ${c} card wants a completed visible item but there is none`);
        const score = (x: Item): number => {
          const v = x[scoreField];
          return typeof v === "number" ? v : -1;
        };
        featuredId = done.reduce((a, b) => (score(b) > score(a) ? b : a)).id;
      }
      plan.profileCards.push({ user_id: userId, collection: c, featured_id: featuredId, stats: [...card.stats] });
    }
  }

  for (const f of EXTRA_FRIENDSHIPS) friendship(f.a, f.b, f.status, f.requestedBy);

  for (const t of TRIPS) {
    const ownerId = idOf(t.owner);
    const days = Math.round((Date.parse(t.end) - Date.parse(t.start)) / 86_400_000) + 1;
    plan.trips.push({
      ownerId,
      trip: { id: t.id, name: t.name, subtitle: t.subtitle, start: t.start, end: t.end, dayCount: days, currency: "USD", visibility: t.visibility },
    });
    t.cards.forEach((c, i) => {
      const card: TripCard = { id: `${t.id}-c${i + 1}`, trip: t.id, title: c.title, type: c.type, status: c.status, day: c.day, order: i };
      if (c.region) card.region = c.region;
      if (c.country) card.country = c.country;
      plan.tripCards.push({ ownerId, card });
    });
    const audiences: Audience[] = t.visibility === "public" ? ["friends", "public"] : t.visibility === "friends" ? ["friends"] : [];
    for (const audience of audiences) {
      for (const scope of ["trips", "trip_cards"] as const) {
        for (const field of ruleFields(fields, scope, "default", audience)) plan.tripShareRules.push({ trip_id: t.id, audience, scope, field });
      }
      const mode = t.dateModes[audience];
      if (mode) plan.tripShareSettings.push({ trip_id: t.id, audience, date_mode: mode, hidden_card_types: ["lodging"] });
    }
  }
  return plan;
}
