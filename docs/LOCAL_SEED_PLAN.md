# Plan: a populated local database

Status: done 2026-12-19 (L1, L2). Local only: nothing here runs against production.

**Goal:** `npm run db:seed` fills local Supabase with about 20 fake people, so sharing (People tab, profiles, search, cards) can be judged as if many people used the app. You sign in as a demo account that already has friends, pending requests and strangers to find.

**Decisions (2026-12-19, with the user)**
- **Opt-in script, not `supabase/seed.sql`.** `seed.sql` runs on every `db:reset`, and the RLS tests expect a clean database. The seed runs only when asked.
- **Repeatable.** The same data on every run (a seeded PRNG, fixed names). Running it again deletes the seeded users (their rows cascade) and recreates them. Other local users, such as the `LOCAL_TESTING.md` account and `verify`'s throwaway user, are left alone.
- **Local only, enforced.** The script refuses any Supabase URL whose host isn't local, the same rule as `scripts/verify.mjs`. It never reads `.env.local`, which points at production.
- **Real data shapes.** Items come from the starter seeds (`public/seeds/*.json`) and are turned into rows by `fromObj` (`supabase/functions/_shared/rows.ts`), the same mapping the app and the MCP use. No hand-written column lists for items.
- **One known password for every seeded user,** documented in `docs/LOCAL_TESTING.md` like the existing test account. It's a local test value, not a secret.

| Step | What | Who |
|---|---|---|
| L1 | Pure builder: `buildSeed()` returns every user, profile and row; unit tests | implementer |
| L2 | Writer: `npm run db:seed` (local check, delete, create users, insert); docs | implementer |

L2 depends on L1.

**Survey (2026-12-19)**
- **Tables the seed writes:** `profiles`, `friendships`, `library_settings`, `library_share_rules`, `games`, `books`, `movies`, `profile_cards`, `trips`, `trip_cards`, `trip_share_rules`, `trip_share_settings`.
- **Constraints worth knowing:**
  - `profiles.handle` must match `^[a-z0-9_]{3,20}$`, and `display_name` is at most 50 characters.
  - `friendships` needs `user_a < user_b` and `requested_by in (user_a, user_b)`, with `status` either `pending` or `accepted`.
  - Item primary keys are `(user_id, id)`, so two people can reuse the same seed ids.
  - Statuses: games `playing|played|backlog`; books `reading|finished|backlog|paused|dropped`; movies `watching|completed|backlog|dropped`.
  - `visibility` must be `private|friends|public`.
  - `profile_cards`: `stats` holds at most 4 keys, and the featured item must be the owner's (trigger, error `23503`).
- **Triggers:** `<c>_default_visibility` fills `visibility` from `library_settings` when a row has none. The seed always sets it explicitly.
  - `trips_keep_owner` keeps `owner_id` from changing. Insert trips with `owner_id` and `added_by` set.
- **Share rules:** `library_share_rules (user_id, collection, audience, field)` lists the fields shared per audience. Valid fields are the `shareable_fields` rows with `scope = collection`. Locked ones (title and the like) are always shown and need no rule.
  - For games, `status`, `score`, `hours`, `hltb`, `platform_id`, `tags`, `review`, `year_completed` and `release_date` are not locked. Status isn't locked either, so a person who doesn't share it has no "current" item.
  - Read the real list from `shareable_fields` at runtime; don't hard-code it.
- **Trip sharing:** `trip_share_rules (trip_id, audience, scope, field)` and `trip_share_settings (trip_id, audience, date_mode, hidden_card_types)`. See `docs/SHARING_PLAN.md` S7 for the meaning of each.
- **Card stat keys** are `statKey(spec)` from `lib/sharing/cards.ts`: `count:`, `statusCount:played`, `sum:hours`, `avg:score`, `completion:played`, and so on.
- **Seeds available:** games 148, books 10, movies 15. That's enough for games; for books and movies people reuse the same pool with different statuses and scores.
- **Running TypeScript scripts:** `vite-node --config vitest.config.mts scripts/<x>.ts`, as `districts` and `mcp:schemas` do. It resolves `@/` and imports `_shared/rows.ts`.
- **The service key and URL** come from `npx supabase status -o json` (`API_URL`, `SECRET_KEY ?? SERVICE_ROLE_KEY`), as in `verify.mjs`. The service key bypasses RLS, which a seed needs (it writes for 20 people), but triggers and constraints still run.

## The people

Email for everyone: `<handle>@seed.test`. "Libraries" lists games / books / movies counts. "Rules" means what that person shares with friends: **all** = every non-locked field, **default** = the `shareable_fields` defaults for friends, or the listed exceptions. Public-audience rules are the `default_public` defaults unless noted. Card stats are `statKey`s. "auto" means no featured item (the card picks one).

| Handle | Display name | Public | Relation to `demo` | Libraries | Item visibility | Rules (friends) | Card |
|---|---|---|---|---|---|---|---|
| `demo` | Demo Seed | no | (you) | 40 / 8 / 10 | 30% private, 60% friends, 10% public | default | games: featured a `played` game with score ≥ 8; stats `statusCount:played`, `statusCount:playing`, `sum:hours`, `avg:score`. Books and movies: none |
| `ana_g` | Ana García | yes | friend | 35 / 6 / 8 | all friends | all | games: featured; `statusCount:played`, `sum:hours`, `avg:score`, `completion:played` |
| `ben` | Ben | no | friend | 20 / 0 / 5 | all friends | default | none (automatic) |
| `carla_m` | Carla Méndez | no | friend | 25 / 4 / 4 | all friends | all **except `hours`** | games: auto; stats `sum:hours`, `avg:score` (Hours must drop out) |
| `dario` | Darío | no | friend | 15 / 2 / 6 | all friends | all **except `status`** | none (no current item; status stats drop out) |
| `eli_r` | Eli R. | no | friend | 12 / 3 / 3 | **all private** | default | games: featured a (private) item (falls back; nothing visible) |
| `fede_rdlf` | Federico Alejandro Rodríguez de la Fuente | yes | friend | **148** / 10 / 15 | 90% friends, 10% public | all | games: `count:`, `statusCount:played`, `sum:hours`, `completion:played` |
| `gabi_x` | *(none)* | no | friend | 18 / 5 / 5 | 70% friends, 30% private | default | games: featured a **private** game (falls back to automatic) |
| `hugo_lee` | Hugo Lee | no | friend | 3 / 10 / 15 | all friends | all | books: featured; `statusCount:finished`, `statusCount:reading`, `avg:score`. Movies: featured; defaults |
| `ivan_p` | Iván Pérez | yes | **incoming** request (ivan → demo) | 10 / 2 / 2 | all friends | default | none |
| `julia_s` | Julia S. | yes | **outgoing** request (demo → julia) | 10 / 2 / 2 | all friends | default | none |
| `kai` | Kai | yes | stranger | 20 / 3 / 3 | 50% public, 50% friends | default | games: auto |
| `lola_v` | Lola Vega | yes | stranger | 15 / 5 / 5 | all public | all (both audiences) | games: featured |
| `mateo_ana` | Mateo | yes | stranger | 10 / 0 / 0 | all public | default | none |
| `nina_k` | Nina K. | yes | stranger | 8 / 8 / 8 | all public | default | none |
| `omar_t` | Omar Torres | yes | stranger | 25 / 0 / 4 | all public | default | games: featured |
| `pablo_h` | Pablo H. | **no** | stranger | 10 / 0 / 0 | all friends | default | none (search must not find him) |
| `quinn` | Quinn | **no** | stranger | 5 / 5 / 5 | all friends | default | none (search must not find them) |
| `ana_b` | Ana Bell | yes | stranger | 12 / 2 / 2 | all public | default | none (searching "ana" finds `ana_g` the friend, `ana_b`, and `mateo_ana`) |
| `rosa_long` | Rosa María Fernández-Castellanos y Ortega | yes | stranger | 5 / 1 / 1 | all public | default | none (long name in search results) |

**Friendships besides demo's** (they matter when you sign in as someone else):
- `ana_g`–`ben` accepted.
- `ana_g`–`fede_rdlf` accepted.
- `carla_m`–`kai` accepted.
- `lola_v` → `ana_g` pending.

**Trips** (each with 6–12 `trip_cards` of mixed types; dates in 2027):
- `demo`: "Patagonia" (friends), with `trip_share_settings` for friends `date_mode: "month"`. Also "Tokyo" (private).
- `ana_g`: "Lisboa" (public), with `date_mode: "exact"`.
- `fede_rdlf`: "Roadtrip Ruta 40" (friends).

## Steps

#### L1: the pure builder ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. 18 tests in `scripts/seed-local/build.test.ts`; `npm run check` 547.
- **Shapes L2 relies on:**
  - Simple tables come out as snake_case rows, ready to insert.
  - Items are `{ userId, item }`.
  - Trips are `{ ownerId, trip }`; trip cards are `{ ownerId, card }`, with `card.trip` set to the trip id.
  - Trip and card ids are global (`seed-<owner>-<name>`, `<tripId>-c<n>`), since `trips` and `trip_cards` are keyed by `id` alone.
- **Choices where the plan was silent:**
  - Statuses are drawn from fixed weights per collection. Only completed items get a score (5–10); only played or playing games get hours (2–80).
  - `dario` hides status in all three libraries.
  - `except` touches friends rules only.
  - Trip rules use the `shareable_fields` defaults: friends trips get friends rules, public trips get both. Settings rows exist only where a date mode is listed, with `hidden_card_types: ["lodging"]`.
  - Every person gets a `library_settings` row per collection; the default visibility is their largest fraction.
- **Fixed in review:**
  - Tests swapped people by editing the exported `PEOPLE`. Now `buildSeed` takes an optional `people`.
  - Everyone with the same count got the same first pool items. Now the whole pool is shuffled before picking.
  - Completion dates from the starter seeds (`yearCompleted`, `finished`) stayed on items that aren't completed. They're now dropped, and a test covers it.

**Goal:** one pure, tested function decides everything the seed writes. It does no I/O, so its rules (valid handles, ordered friendships, valid card keys, featured items that exist) are checked by unit tests rather than by running the seed.

**Files**
- `scripts/seed-local/build.ts` (new)
- `scripts/seed-local/build.test.ts` (new)

**Changes**

`scripts/seed-local/build.ts`:
- `export const SEED_DOMAIN = "seed.test"`.
- `export const PEOPLE: PersonSpec[]`: the table above as data. One entry per row, with fields:
  - `handle`, `displayName: string | null`, `isPublic`, `relation`;
  - `counts: { games; books; movies }`;
  - `visibility: { private: number; friends: number; public: number }` (fractions);
  - `except?: Partial<Record<SharedCollection, string[]>>` (friends-rule fields to leave out);
  - `rules: "default" | "all"`;
  - `publicRules?: "default" | "all"`;
  - `cards: Partial<Record<SharedCollection, { featured: "played-top" | "private" | "first" | null; stats: string[] }>>`.
- `export const EXTRA_FRIENDSHIPS` and `export const TRIPS`: the lists above as data.
- `export function rng(seed: number): () => number`: mulberry32.
- `export function buildSeed(input: { ids: Record<string, string>; fields: ShareableFieldRow[]; pools: { games: Item[]; books: Item[]; movies: Item[] } }): SeedPlan`.
  - `ids` maps handle → auth user id (L2 creates the users first). `fields` are the `shareable_fields` rows. `pools` are the starter seeds.
  - `SeedPlan` holds the rows per table: `profiles`, `friendships`, `librarySettings`, `libraryShareRules`, `games`, `books`, `movies` (as **objects** in the app's `Item` shape, plus `userId`; L2 turns them into rows with `fromObj`), `profileCards`, `trips`, `tripCards`, `tripShareRules`, `tripShareSettings`.
  - Each person gets the first `counts[c]` items of the pool, shuffled with `rng(hash(handle))`. Statuses and scores also come from that rng, using only valid values; `hours` is set for played and playing games.
  - **Visibility:** assigned by the person's fractions in shuffled order, with rounding that keeps the totals exact. A person whose fractions include private always has at least one private item when they have any items.
  - **Friendships:** `user_a`/`user_b` ordered by id string, `requested_by` the requester, `status` as in the table.
  - **Share rules:** `"all"` = every non-locked field of that scope; `"default"` = the `default_friends` (or `default_public`) ones; then remove the person's `except` fields.
  - **Featured item:** `"played-top"` = their highest-scored `played` / `finished` / `completed` item that friends can see. `"private"` = one of their private items. `"first"` = their first friends-visible item. `null` = no `featured_id`. A `"private"` choice for someone with no private item is a build error (throw), not a silent fallback.
  - **Card stats** are copied as given. Every key must be a `statKey` of that collection's `cfg.stats.summary` (`config/collections`); otherwise throw.
- No imports from `lib/data`, `lib/storage` or supabase-js. It may import `@/config/collections`, `@/lib/sharing/cards` (`statKey`), `@/lib/collection/types` and `@/lib/sharing/store` (types only).

`scripts/seed-local/build.test.ts`, with fake ids (`"00000000-…-<n>"`), a `fields` fixture shaped like `shareable_fields`, and the real `public/seeds` pools (`tests/seeds.ts`):
- Every handle matches `^[a-z0-9_]{3,20}$` and is unique; every display name is ≤ 50 characters.
- Friendships: `user_a < user_b`, `requested_by` is one of the two, no duplicate pair; demo has 8 accepted friends, 1 incoming and 1 outgoing request.
- Items: counts per person match `PEOPLE`; ids are unique per person and collection; statuses are valid for their collection; every visibility is one of the three. `eli_r` has only private items, and `gabi_x` has at least one private game.
- Rules: `carla_m` has no `hours` rule for games; `dario` has no `status` rule; `ana_g` has every non-locked field.
- Cards: every featured id is one of that owner's items; `gabi_x`'s featured game is private; every stat key is a valid `statKey`; no card has more than 4 stats.
- Two calls with the same input give deep-equal output (repeatable).
- A person whose card asks for `"private"` but who has no private item makes `buildSeed` throw.

**Don't**
- Write to anything or read files other than through `input`.
- Hard-code `shareable_fields` lists or item column names.
- Use casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `npx vitest run scripts/seed-local` passes.

#### L2: the writer ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. `npm run check` 547, `test:db` 137 after seeding (no isolation problem), `verify --db` passes. The seed prints 20 people, 14 friendships (11 accepted), 446 games / 76 books / 103 movies, 11 cards, 4 trips (34 cards), the same on every run.
- **Checked on `dev:local` as `demo@seed.test`:**
  - Carla's card has no Hours.
  - Darío's has no current item and no status stats.
  - Eli's card is empty.
  - Gabi's private featured game falls back to the automatic pick.
  - "ana" finds `ana_b`, `ana_g` (Friend) and `mateo_ana`; "pablo" finds nobody.
  - Fede's profile lists 148 games.
- **Deviations accepted:**
  - `profiles` is upserted on `user_id`, because the `on_auth_user_created` trigger already makes a bare profile for each new user.
  - `shareable_fields` and `platforms` are read by two typed helpers, not one generic select.
- **Fixed in review:** old seeded users were deleted while paging through `listUsers`, which skips users once a deletion shifts the pages. The script now collects the ids first, then deletes.
- **Note:** `docs/LOCAL_TESTING.md` is gitignored, so its new section stays on this machine. The password's default is also in `scripts/seed-local/index.ts` and `.env.example`.
- **Seen while checking:** an empty card (Eli, who shares nothing) is a blank box. A line such as "Nothing shared yet" would read better. That's a People tab change, not a seed one.

**Goal:** `npm run db:seed` writes `buildSeed`'s plan into local Supabase, safely and repeatably, and prints how to sign in.

**Files**
- `scripts/seed-local/index.ts` (new)
- `package.json` (one script)
- `.env.example` (one commented line)
- `docs/LOCAL_TESTING.md` (a section)

**Changes**

`scripts/seed-local/index.ts`:
1. **Local check:** read `npx supabase status -o json`. If it fails: "Local Supabase is not running. Start it with: npm run db:start", exit 1. If `new URL(API_URL).hostname` doesn't match `/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/`: refuse and exit 1. Use only `API_URL` and the service key from that output; never read `.env.local` or `process.env.NEXT_PUBLIC_*`.
2. **Password:** `process.env.LOCAL_SEED_PASSWORD ?? "seed-local-only"`.
3. **Delete old seeded users:** list auth users with the admin API (`auth.admin.listUsers`, paging until done) and delete every one whose email ends in `@seed.test`. Their rows cascade. Touch no other user.
4. **Create users:** one per `PEOPLE` entry with `email_confirm: true` and the password; collect `ids`.
5. **Read inputs:**
   - `shareable_fields` (select all) and `platforms` (for `RowCtx`);
   - the pools from `public/seeds/{games,books,movies}.json`.
6. **Build:** call `buildSeed({ ids, fields, pools })`.
7. **Insert, in this order, with the service-role client:**
   1. `profiles`, `friendships`, `library_settings`, `library_share_rules`;
   2. `games`, `books` and `movies` as rows: `{ ...fromObj(c, x.item, { platforms }), user_id: x.userId }`, in batches of 200;
   3. `profile_cards`;
   4. `trips` as `{ ...fromObj("trips", x.trip), owner_id: x.ownerId, added_by: x.ownerId }`; then `trip_cards` as `{ ...fromObj("trip_cards", x.card), added_by: x.ownerId }` (the table has no `owner_id`; check that `fromObj` maps `card.trip` to `trip_id`); then `trip_share_rules`, `trip_share_settings`.

   Any error stops the script with the table name and the Postgres message. No partial retries: running again starts over from step 3.
8. **Print** a summary: people, friendships, items per collection, cards, trips. Then: "Sign in as demo@seed.test (password: see docs/LOCAL_TESTING.md)". Don't print the password.

`package.json`: `"db:seed": "vite-node --config vitest.config.mts scripts/seed-local/index.ts"`.

`.env.example`: add `# LOCAL_SEED_PASSWORD=   (optional; npm run db:seed, local only)`.

`docs/LOCAL_TESTING.md` (Spanish, like the rest of the file): a section "Base local con gente (npm run db:seed)". It covers:
- what the seed creates;
- signing in as `demo@seed.test` with password `seed-local-only`;
- that it only runs against local Supabase;
- that running it again resets the seeded people;
- that `db:reset` deletes them.

**Don't**
- Add `supabase/seed.sql` or change `supabase/config.jsonc`.
- Read `.env.local`, or accept a URL from arguments or the environment.
- Delete users outside `@seed.test`, or truncate tables.
- Use casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes.
2. With local Supabase running:
   - `npm run db:seed` prints the summary.
   - A second run prints the same counts, and `select count(*) from profiles` is unchanged between the two runs (the seed is repeatable and doesn't pile up).
3. `npm run test:db` still passes after seeding. If a test fails only because seeded rows exist, stop and report it: that's a test isolation problem to decide on, not something to fix inside the seed.
4. `npm run verify -- --db --path "/games/?view=people"` still passes. Its throwaway user isn't a seeded user and has no friends.
5. The main session then signs in as `demo@seed.test` on `dev:local` and checks:
   - the People tab in Games, Books and Movies;
   - searching "ana" finds three people, and searching "pablo" finds none;
   - Fede's 148-game profile;
   - Carla's card shows no Hours;
   - Gabi's card falls back to the automatic pick.
