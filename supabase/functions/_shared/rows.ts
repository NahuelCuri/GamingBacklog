// Database rows <-> the objects the app and the MCP work with (`Item`, `Trip`,
// `TripCard`). The objects keep the field names and shapes they always had
// (`releaseDate`, `loc: {lat, lng}`…), so pages, export/import and the seeds
// don't change; only this file knows the columns. See docs/SCHEMA_REDESIGN_PLAN.md, step 3.
//
// Plain TypeScript with no imports, so the Next app, the Node MCP server and the
// Deno Edge Function all load it (like collections.json).
//
// Writing never fails on a bad value: a value that doesn't fit its column (a
// date that isn't one, an unknown platform) is left out of the column and kept
// in `extra` under its field name, so nothing is lost and the object reads back
// the same. The same rules as the step 2 sync triggers, so both paths agree.

export type Row = Record<string, unknown>;
export type Obj = Record<string, unknown> & { id: string };

export interface Platform {
  id: number;
  name: string;
  family: string;
}

export interface RowCtx {
  /** The `platforms` table. Needed to read and write games. */
  platforms?: Platform[];
}

export type Table = "games" | "books" | "movies" | "expenses" | "trips" | "trip_cards";

// ---------------------------------------------------------------- lookups

/** Where a game is played, in the order the `platforms` table is seeded (games_expand.sql). */
export const PLATFORMS: { name: string; family: string }[] = [
  { name: "Steam", family: "pc" },
  { name: "Epic Games", family: "pc" },
  { name: "GOG", family: "pc" },
  { name: "Xbox app (PC)", family: "pc" },
  { name: "EA app", family: "pc" },
  { name: "Ubisoft Connect", family: "pc" },
  { name: "Battle.net", family: "pc" },
  { name: "itch.io", family: "pc" },
  { name: "Other PC", family: "pc" },
  { name: "Xbox Series X|S", family: "xbox" },
  { name: "Xbox One", family: "xbox" },
  { name: "PlayStation 5", family: "playstation" },
  { name: "PlayStation 4", family: "playstation" },
  { name: "Nintendo Switch 2", family: "nintendo" },
  { name: "Nintendo Switch", family: "nintendo" },
  { name: "iOS", family: "mobile" },
  { name: "Android", family: "mobile" },
];

/** Older names and the old form's options (private.platform_id). Plain "Xbox" is the Xbox app on PC. */
const PLATFORM_ALIASES: Record<string, string> = {
  epic: "Epic Games",
  ea: "EA app",
  origin: "EA app",
  xbox: "Xbox app (PC)",
  gamepass: "Xbox app (PC)",
  "game pass": "Xbox app (PC)",
  playstation: "PlayStation 5",
  ps5: "PlayStation 5",
  ps4: "PlayStation 4",
  switch: "Nintendo Switch",
};

/** The platform's canonical name for a typed or legacy one, or null if unknown. */
export function platformName(v: string): string | null {
  const t = v.trim().toLowerCase();
  const name = PLATFORM_ALIASES[t] ?? v.trim();
  return PLATFORMS.find((p) => p.name.toLowerCase() === name.toLowerCase())?.name ?? null;
}

/** Common ISO 639-1 codes: the language picker's suggestions and the names it understands. */
export const LANGUAGE_CODES = [
  "en", "es", "pt", "fr", "de", "it", "ja", "ru", "zh", "ko", "nl", "pl", "sv", "no", "da", "fi",
  "ca", "eu", "gl", "el", "tr", "ar", "he", "hi", "uk", "cs", "hu", "ro", "la", "eo",
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

let names: { en: Intl.DisplayNames; es: Intl.DisplayNames } | null = null;
const displayNames = () => (names ??= { en: new Intl.DisplayNames(["en"], { type: "language" }), es: new Intl.DisplayNames(["es"], { type: "language" }) });

let byName: Map<string, string> | null = null;
function languageIndex() {
  if (byName) return byName;
  const d = displayNames();
  byName = new Map<string, string>();
  for (const c of LANGUAGE_CODES) {
    byName.set(fold(d.en.of(c) ?? c), c);
    byName.set(fold(d.es.of(c) ?? c), c);
  }
  // Spellings found in the data (private.language_code).
  for (const [k, c] of Object.entries({ "epañol": "es", castellano: "es", "português": "pt", "français": "fr", deutsch: "de", italiano: "it" })) byName.set(fold(k), c);
  return byName;
}

/** ISO 639-1 code for a language name in English or Spanish, or a code; null if unknown. */
export function languageCode(v: string): string | null {
  const t = v.trim().toLowerCase();
  if (/^[a-z]{2}$/.test(t)) return t;
  return languageIndex().get(fold(v)) ?? null;
}

/** English name for a code ("ja" → "Japanese"); the code itself if there's none. */
export function languageName(code: string): string {
  try {
    const n = displayNames().en.of(code);
    return n && n !== code ? n : code;
  } catch {
    return code;
  }
}

const CURRENCY_SYMBOLS: Record<string, string> = { "$": "USD", "US$": "USD", "U$S": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "円": "JPY" };

/** ISO 4217 code for a code or a symbol ("$" → "USD"); null if unknown. */
export function currencyCode(v: string): string | null {
  const t = v.trim();
  if (/^[a-z]{3}$/i.test(t)) return t.toUpperCase();
  return CURRENCY_SYMBOLS[t] ?? null;
}

// ---------------------------------------------------------------- column specs

/** A value that doesn't fit its column: kept in `extra` instead. */
const BAD = Symbol("bad");
type Out = Record<string, unknown>;

interface Col {
  /** Object field. */
  f: string;
  /** Columns it reads from (for the select list). */
  cols: string[];
  /** Sets the columns; returns BAD when the value doesn't fit. */
  write(v: unknown, out: Out, ctx: RowCtx): typeof BAD | void;
  /** The field's value from the row; undefined leaves it out. */
  read(row: Row, ctx: RowCtx): unknown;
}

const blank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

const text = (f: string, c = f, max = 100000): Col => ({
  f, cols: [c],
  write(v, out) {
    if (blank(v)) return void (out[c] = null);
    if (typeof v !== "string" && typeof v !== "number") return BAD;
    out[c] = String(v).trim().slice(0, max);
  },
  read: (r) => r[c] ?? undefined,
});

const num = (f: string, c: string, min: number, max: number, int = false): Col => ({
  f, cols: [c],
  write(v, out) {
    out[c] = null;
    if (blank(v)) return;
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN;
    if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) return BAD;
    out[c] = n;
  },
  read: (r) => (r[c] == null ? undefined : Number(r[c])),
});

const bool = (f: string, c = f): Col => ({
  f, cols: [c],
  write(v, out) {
    out[c] = v === true || v === "true" || v === 1 || v === "1" || v === "yes";
  },
  read: (r) => !!r[c],
});

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const isDate = (s: string) => {
  const m = DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

const date = (f: string, c = f): Col => ({
  f, cols: [c],
  write(v, out) {
    out[c] = null;
    if (blank(v)) return;
    if (typeof v !== "string" || !isDate(v.trim())) return BAD;
    out[c] = v.trim();
  },
  read: (r) => (r[c] == null ? undefined : String(r[c]).slice(0, 10)),
});

/** Text list; trimmed, blanks and repeats dropped, order kept. */
const list = (f: string, c = f): Col => ({
  f, cols: [c],
  write(v, out) {
    out[c] = [];
    if (blank(v)) return;
    if (!Array.isArray(v)) return BAD;
    out[c] = [...new Set(v.filter((x) => typeof x === "string" || typeof x === "number").map((x) => String(x).trim()).filter(Boolean))];
  },
  read: (r) => (Array.isArray(r[c]) ? r[c] : []),
});

/** One of `values`. With a fallback, anything else becomes it (like the triggers' default status). */
const oneOf = (f: string, c: string, values: string[], fallback?: string): Col => ({
  f, cols: [c],
  write(v, out) {
    const s = blank(v) ? null : String(v).trim();
    if (s != null && values.includes(s)) return void (out[c] = s);
    out[c] = fallback ?? null;
    if (s != null && fallback == null) return BAD;
  },
  read: (r) => r[c] ?? undefined,
});

const custom = (f: string, cols: string[], write: Col["write"], read: Col["read"]): Col => ({ f, cols, write, read });

const VISIBILITY = ["private", "friends", "public"];
const visibility = (): Col => custom(
  "visibility", ["visibility"],
  // Only a valid value is sent. Anything else leaves the key out, so the stored
  // value is kept (upsert) or the library default applies (insert).
  (v, out) => { if (typeof v === "string" && VISIBILITY.includes(v)) out.visibility = v; },
  (r) => r.visibility ?? undefined,
);

const platforms = (ctx: RowCtx) => {
  if (!ctx.platforms) throw new Error("Platforms aren't loaded yet.");
  return ctx.platforms;
};

interface Spec {
  cols: Col[];
  /** Fields no longer kept anywhere. */
  drop?: string[];
  /** Fills in what older objects don't have yet, before writing. */
  pre?(o: Obj): Obj;
  /** Checks across columns, after they're set. Returns fields to move to `extra`. */
  post?(out: Out): string[];
}

const YEAR_MAX = 2200;

/**
 * Games: "how I got it" used to be the Pirated / GamePass platforms and flags.
 * The collection config's `derive` and the MCP do the same when reading.
 */
export function deriveGame<T extends Obj>(g: T): T {
  if (g.source) return g;
  if (g.platform === "Pirated") return { ...g, source: "Pirated", platform: "" };
  if (g.platform === "GamePass") return { ...g, source: "Game Pass", platform: "" };
  if (g.pirated === true) return { ...g, source: "Pirated" };
  if (g.gamepass === true) return { ...g, source: "Game Pass" };
  if (g.owned || Number(g.price) > 0) return { ...g, source: "Bought" };
  return g;
}

/** "How I got it", in the order the form lists it. Same values as games_source_check. */
export const SOURCES = ["Bought", "Game Pass", "Family Sharing", "Pirated", "Gift", "Free"];

/** The ones that come from a person, kept in `sourceFrom`. */
export const SOURCES_FROM = ["Gift", "Family Sharing"];

export const SPECS: Record<Table, Spec> = {
  games: {
    // Game Pass with no platform is the Xbox app on PC (every such game was played on PC).
    pre(g) {
      const d = deriveGame(g);
      return d.source === "Game Pass" && blank(d.platform) ? { ...d, platform: "Xbox app (PC)" } : d;
    },
    drop: ["gamepass", "pirated"],
    cols: [
      text("title", "title", 300),
      oneOf("status", "status", ["playing", "played", "backlog"], "backlog"),
      num("score", "score", 0, 10),
      num("hours", "hours", 0, 999999),
      num("hltb", "hltb", 0, 99999),
      custom(
        "platform", ["platform_id"],
        (v, out, ctx) => {
          out.platform_id = null;
          if (blank(v)) return;
          const name = typeof v === "string" ? platformName(v) : null;
          const p = name ? platforms(ctx).find((x) => x.name === name) : undefined;
          if (!p) return BAD;
          out.platform_id = p.id;
        },
        (r, ctx) => (r.platform_id == null ? undefined : platforms(ctx).find((p) => p.id === r.platform_id)?.name),
      ),
      oneOf("source", "source", SOURCES),
      text("sourceFrom", "source_from", 100),
      bool("owned"),
      num("price", "price", 0, 9999999999.99),
      date("purchaseDate", "purchase_date"),
      date("releaseDate", "release_date"),
      num("yearCompleted", "year_completed", 1970, YEAR_MAX, true),
      text("review"),
      list("tags"),
      visibility(),
    ],
    // Who it's from only means something for a gift or a shared game.
    post(out) {
      if (!SOURCES_FROM.includes(String(out.source))) out.source_from = null;
      return [];
    },
  },

  books: {
    // `notes` joined the review; tags and rereads were dropped (step 2).
    pre(b) {
      const notes = typeof b.notes === "string" ? b.notes.trim() : "";
      if (!notes) return b;
      const review = typeof b.review === "string" ? b.review.trim() : "";
      return { ...b, review: review && review !== notes ? review + "\n\n" + notes : notes, notes: undefined };
    },
    drop: ["notes", "tags", "rereads"],
    cols: [
      text("title", "title", 300),
      text("author"),
      text("series"),
      num("volume", "volume", 0, 9999),
      num("pages", "pages", 1, 2147483647, true),
      num("pubYear", "pub_year", -3000, YEAR_MAX, true),
      oneOf("status", "status", ["reading", "finished", "backlog", "paused", "dropped"], "backlog"),
      num("score", "score", 0, 10),
      custom(
        "language", ["language"],
        (v, out) => {
          out.language = null;
          if (blank(v)) return;
          const c = typeof v === "string" ? languageCode(v) : null;
          if (!c) return BAD;
          out.language = c;
        },
        (r) => (r.language ? languageName(String(r.language).trim()) : undefined),
      ),
      date("started"),
      date("finished"),
      custom(
        "isbn", ["isbn"],
        (v, out) => {
          out.isbn = null;
          if (blank(v)) return;
          const s = String(v).replace(/[\s-]/g, "").toUpperCase();
          if (!/^(\d{9}[\dX]|\d{13})$/.test(s)) return BAD;
          out.isbn = s;
        },
        (r) => r.isbn ?? undefined,
      ),
      list("genres"),
      date("dateAdded", "date_added"),
      text("synopsis"),
      text("review"),
      visibility(),
    ],
  },

  movies: {
    cols: [
      text("title", "title", 300),
      oneOf("type", "type", ["Movie", "Series", "Mini-series", "Documentary", "Anime"]),
      oneOf("status", "status", ["watching", "completed", "backlog", "dropped"], "backlog"),
      text("director"),
      text("creator"),
      text("studio"),
      list("cast"),
      list("genres"),
      num("year", "year", 1870, YEAR_MAX, true),
      num("runtime", "runtime", 1, 32000, true),
      num("seasons", "seasons", 0, 1000, true),
      num("episodes", "episodes", 0, 32000, true),
      num("epLength", "ep_length", 0, 32000, true),
      num("imdb", "imdb", 0, 10),
      num("rt", "rt", 0, 100, true),
      num("rating", "rating", 0, 10),
      oneOf("watchedOn", "watched_on", ["Home", "Cinema"]),
      date("dateAdded", "date_added"),
      date("finished"),
      text("awards"),
      text("notes"),
      visibility(),
    ],
  },

  expenses: {
    cols: [
      text("title", "title", 300),
      oneOf("type", "type", ["expense", "income", "transfer"], "expense"),
      num("amount", "amount", 0, 9999999999.99),
      date("date"),
      text("category"),
      text("account"),
      text("notes"),
    ],
  },

  trips: {
    cols: [
      text("name", "name", 200),
      text("subtitle"),
      date("start", "start_date"),
      date("end", "end_date"),
      num("dayCount", "day_count", 1, 3650, true),
      num("budget", "budget", 0, 9999999999.99),
      custom(
        "currency", ["currency"],
        (v, out) => {
          out.currency = "USD";
          if (blank(v)) return;
          const c = typeof v === "string" ? currencyCode(v) : null;
          if (!c) return BAD;
          out.currency = c;
        },
        (r) => (r.currency ? String(r.currency).trim() : undefined),
      ),
      text("cover"),
      custom(
        "companions", ["companions"],
        (v, out) => {
          out.companions = [];
          if (blank(v)) return;
          if (!Array.isArray(v)) return BAD;
          out.companions = v;
        },
        (r) => (Array.isArray(r.companions) ? r.companions : []),
      ),
      visibility(),
    ],
    // An end before the start is kept aside, as the trigger did.
    post: (out) => (out.start_date && out.end_date && String(out.end_date) < String(out.start_date) ? (out.end_date = null, ["end"]) : []),
  },

  trip_cards: {
    // `addedBy` was a display label ("Me"); the row's `added_by` says who.
    drop: ["addedBy"],
    cols: [
      text("trip", "trip_id"),
      text("title", "title", 300),
      oneOf("type", "type", ["place", "food", "activity", "lodging", "transport", "watch", "research", "todo", "important"], "place"),
      oneOf("status", "status", ["idea", "researched", "confirmed", "booked"], "idea"),
      oneOf("priority", "priority", ["must", "nice", "backup"]),
      list("tags"),
      num("price", "price", 0, 9999999999.99),
      text("region"),
      custom(
        "country", ["country"],
        (v, out) => {
          out.country = null;
          if (blank(v)) return;
          const s = String(v).trim().toLowerCase();
          if (!/^[a-z]{2}$/.test(s)) return BAD;
          out.country = s;
        },
        (r) => r.country ?? undefined,
      ),
      text("notes"),
      text("source"),
      custom(
        "startTime", ["start_time"],
        (v, out) => {
          out.start_time = null;
          if (blank(v)) return;
          const m = /^(\d{1,2}):(\d{2})$/.exec(String(v).trim());
          if (!m || +m[1] > 23 || +m[2] > 59) return BAD;
          out.start_time = m[1].padStart(2, "0") + ":" + m[2];
        },
        (r) => (r.start_time ? String(r.start_time).slice(0, 5) : undefined),
      ),
      text("duration"),
      num("day", "day", 0, 3650, true),
      num("order", "sort_order", -2147483648, 2147483647, true),
      custom(
        "loc", ["lat", "lng"],
        (v, out) => {
          out.lat = out.lng = null;
          if (blank(v)) return;
          const l = v as { lat?: unknown; lng?: unknown };
          const lat = Number(l?.lat), lng = Number(l?.lng);
          if (typeof v !== "object" || l.lat == null || l.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return BAD;
          if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return BAD;
          out.lat = lat;
          out.lng = lng;
        },
        (r) => (r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : undefined),
      ),
    ],
  },
};

// ---------------------------------------------------------------- mapping

const quote = (c: string) => (c === "cast" ? '"cast"' : c);

/** The columns to select for `table` (not `data`, which goes away in step 4). */
export function selectList(table: Table, more: string[] = []): string {
  return ["id", ...SPECS[table].cols.flatMap((c) => c.cols), "extra", ...more].map(quote).join(",");
}

/** A row as the object the app uses. */
export function toObj<T extends Obj = Obj>(table: Table, row: Row, ctx: RowCtx = {}): T {
  const extra = row.extra && typeof row.extra === "object" && !Array.isArray(row.extra) ? (row.extra as Row) : {};
  const o: Row = { ...extra, id: row.id };
  for (const c of SPECS[table].cols) {
    const v = c.read(row, ctx);
    if (v !== undefined && v !== null) o[c.f] = v;
  }
  return o as T;
}

/**
 * The columns for an object, plus `extra` with every field that has no column
 * or whose value doesn't fit one. Ownership columns (user_id, added_by) are the
 * caller's.
 */
export function fromObj(table: Table, obj: Obj, ctx: RowCtx = {}): Row {
  const spec = SPECS[table];
  const o = spec.pre ? spec.pre(obj) : obj;
  const out: Out = { id: o.id };
  const extra: Row = {};
  const known = new Set(["id", ...spec.cols.map((c) => c.f), ...(spec.drop ?? [])]);
  for (const c of spec.cols) {
    if (c.write(o[c.f], out, ctx) === BAD) extra[c.f] = o[c.f];
  }
  for (const f of spec.post?.(out) ?? []) extra[f] = o[f];
  for (const [k, v] of Object.entries(o)) {
    if (!known.has(k) && v !== undefined) extra[k] = v;
  }
  out.extra = extra;
  return out;
}

/**
 * Rows grouped so each upsert sends the same columns: rows that set `visibility`
 * and rows that don't. Sending null instead would let the insert trigger replace
 * a stored visibility with the library default (docs/SHARING_PLAN.md, S3).
 */
export function splitByVisibility<T extends Row>(rows: T[]): T[][] {
  const withIt = rows.filter((r) => "visibility" in r);
  const without = rows.filter((r) => !("visibility" in r));
  return [withIt, without].filter((g) => g.length > 0);
}

/** The column a field is stored in, for filters (`releaseDate` → `release_date`). */
export function columnOf(table: Table, field: string): string {
  const c = SPECS[table].cols.find((x) => x.f === field);
  if (!c || c.cols.length !== 1) throw new Error(`"${field}" can't be filtered on in ${table}.`);
  return c.cols[0];
}

/** The `platforms` table, read once per client. */
const platformCache = new WeakMap<object, Promise<Platform[]>>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadPlatforms(sb: { from(t: string): any }): Promise<Platform[]> {
  let p = platformCache.get(sb);
  if (!p) {
    p = Promise.resolve(sb.from("platforms").select("id,name,family").order("id")).then(({ data, error }: { data: Platform[] | null; error: unknown }) => {
      if (error) throw error;
      return data ?? [];
    });
    platformCache.set(sb, p);
    p.catch(() => platformCache.delete(sb));
  }
  return p;
}

/** Platform rows for tests and offline use: the seeded table, ids in seed order. */
export const SEEDED_PLATFORMS: Platform[] = PLATFORMS.map((p, i) => ({ id: i + 1, ...p }));
