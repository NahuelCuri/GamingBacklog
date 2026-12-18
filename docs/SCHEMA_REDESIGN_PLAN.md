# Plan: relational schema redesign

Status: design. Nothing implemented yet.

## Why

Every collection and trip table has the same shape: `id`, `user_id` (or `added_by`), and a `data jsonb` column holding the whole item. Postgres is used as a document store:

- No types or constraints. A score of `"9"`, a date of `"soon"` or a missing title are all accepted.
- Filters, sorting and RLS go through `data->>'field'` (`trip_cards.trip_id` is a generated column for this reason).
- No foreign keys between items (a card's trip is a string inside JSON).
- The main tables were created in the dashboard. Only `goals.sql` and the trip-sharing scripts are in git, so the database can't be rebuilt from the repo.

The goal is a schema an employer would recognise: typed columns, constraints, foreign keys, indexes, versioned migrations, generated types, and RLS tested against real columns. It stays on Postgres and Supabase.

## Backups

| Date | Where | Contents |
|---|---|---|
| 2026-12-08 | `C:\Users\Nahuel\Documents\Backups\backlog\2026-12-08_1939\` | Before the redesign. 276 games, 76 books, 152 movies, 163 expenses, 8 wines, 1 trip, 97 trip cards, 3 users |

- Make a new one with `scripts/backup-db.ps1`. It needs the Session pooler connection string and the database password, and saves into `Documents\Backups\backlog\<date-time>\`.
- Each backup has three files: `full.dump` restores everything with `pg_restore`, while `schema.sql` and `data.sql` are readable SQL.
- **Keep these files private.** Besides emails, they hold login sessions and refresh tokens.
- To restore one table without touching the rest: `pg_restore -d <url> -t games --data-only full.dump`. Restore into a local or scratch database first, never straight over production.

## Where the code touches the database

All of it goes through three files, which keeps the change contained:

| File | What it does |
|---|---|
| `lib/data/store.ts` | Collections: load, month range on `data->>date`, upsert, delete, wines realtime |
| `lib/trips/store.ts` | Trips and cards: load, upsert, delete, `share_trip` / `trip_people` RPCs, realtime |
| `supabase/functions/_shared/backlog-tools.ts` | MCP tools: same reads and writes, range filters on `data->>field` |

The UI works with `Item` / `Trip` / `TripCard` objects and never sees rows. So the components shouldn't change: the stores map rows to objects (snake_case → camelCase) and back.

## Design decisions

1. **One table per collection, with real columns.** Keep `games`, `books`, `movies`, `wines` and `expenses` as separate tables, not one generic `items` table. Each collection has different fields, and separate tables give each column a real type and constraint. The cost is one mapper per collection, which the configs in `config/collections/*.ts` already describe.
2. **A small `extra jsonb` column per table.** It holds fields that don't deserve a column yet, so a new form field doesn't need a migration on day one. Anything you filter, sort, secure or join on is a column.
3. **Statuses use `text` plus a `CHECK` constraint,** not Postgres `enum` types. A `CHECK` is easier to change when a status is added.
4. **Tags stay `text[]` with a GIN index.** A `tags` + `item_tags` join table is the textbook design, but it costs a lot for a personal app. Note the trade-off and move tags to a join table later if tags become shared or need renaming everywhere.
5. **Money uses `numeric(12,2)`** and dates use `date` (the UI already uses `YYYY-MM-DD`). Timestamps use `timestamptz`.
6. **IDs stay `text`** (the client generates them today), so existing links and MCP references keep working.
7. **Every table gets `created_at` / `updated_at`,** with `updated_at` set by a shared trigger.

## Target schema (sketch)

The exact columns come from the data audit in step 1. This is the shape:

```sql
create table public.games (
  id             text primary key,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title          text not null check (length(title) between 1 and 300),
  status         text not null check (status in ('playing', 'played', 'backlog')),
  score          numeric(3,1) check (score between 0 and 10),
  hours          numeric(6,1) check (hours >= 0),
  hltb           numeric(6,1) check (hltb >= 0),
  platform_id    smallint references public.platforms(id),
  source         text check (source in ('Bought', 'Game Pass', 'Free', 'Pirated')),
  owned          boolean not null default false,
  price          numeric(12,2) check (price >= 0),
  purchase_date  date,
  release_date   date,
  year_completed smallint check (year_completed between 1970 and 2200),
  review         text,
  tags           text[] not null default '{}',
  igdb_id        bigint,        -- SOCIAL_IGDB_PLAN
  cover_id       text,          -- IGDB image_id: covers cost no storage
  visibility     text not null default 'private' check (visibility in ('private', 'friends', 'public')),
  extra          jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index games_user_status on public.games (user_id, status);
create index games_tags on public.games using gin (tags);
```

The other collections follow the same pattern:

- **books:** author, series, volume, genres `text[]`, language, pages, pub_year, isbn, score, status, started, finished, date_added, review.
- **movies:** type, director, creator, studio, cast `text[]`, genres `text[]`, year, runtime, seasons, episodes, ep_length, imdb, rt, rating, watched_on, status, date_added, finished, awards, notes.
- **wines:** winery, region, grape `text[]`, vintage, aging, storage, pairings `text[]`, status, awards, notes. The shared cellar becomes a real `cellars` table plus `cellar_members(cellar_id, user_id, role)`, and `wines.cellar_id` references it. This replaces the hard-coded shared table.
- **expenses:** date `date not null`, type (`expense` / `income` / `transfer`), amount `numeric(12,2) not null`, category, account, notes, with an index on `(user_id, date)`. The month view becomes a real date range on an indexed column.

Trips:

- **trips:** owner_id, name, subtitle, start_date, end_date (`check (end_date >= start_date)`), day_count, budget `numeric(12,2)`, currency `char(3)`, cover, companions `jsonb` (a display-only list), visibility.
- **trip_cards:** `trip_id text not null references trips(id) on delete cascade`, a real foreign key that replaces the generated column and the `trips_delete_cards` trigger. Plus title, type, status, priority, tags `text[]`, price, region, country, notes, source, start_time `time`, duration, day, `sort_order`, lat/lng `double precision` (both set or both null, enforced with a `CHECK`), and added_by.
- **trip_shares:** unchanged.

## ER diagrams

There are two diagrams: the data itself, and the sharing layer on top of it. Only keys and the columns that matter for relationships are shown. `auth.users` belongs to Supabase, and everything hangs off it. GitHub renders these diagrams, as does VS Code with a Mermaid extension.

### Data

```mermaid
erDiagram
  AUTH_USERS ||--o{ GAMES : owns
  AUTH_USERS ||--o{ BOOKS : owns
  AUTH_USERS ||--o{ MOVIES : owns
  AUTH_USERS ||--o{ EXPENSES : owns
  AUTH_USERS ||--o{ GOALS : sets
  AUTH_USERS ||--o{ CELLAR_MEMBERS : "belongs to"
  CELLARS ||--o{ CELLAR_MEMBERS : has
  CELLARS ||--o{ WINES : holds
  PLATFORMS ||--o{ GAMES : "played on"
  AUTH_USERS ||--o{ TRIPS : owns
  TRIPS ||--o{ TRIP_CARDS : contains
  TRIPS ||--o{ TRIP_SHARES : "co-edited via"
  AUTH_USERS ||--o{ TRIP_SHARES : "invited to"

  AUTH_USERS {
    uuid id PK
    text email
  }
  GAMES {
    text id PK
    uuid user_id FK
    text title
    text status
    numeric score
    numeric hours
    smallint platform_id FK
    text source
    text tags "array"
    bigint igdb_id
    text visibility
  }
  PLATFORMS {
    smallint id PK
    text name UK
    text family
    smallint sort_order
  }
  BOOKS {
    text id PK
    uuid user_id FK
    text title
    text author
    text status
    text visibility
  }
  MOVIES {
    text id PK
    uuid user_id FK
    text title
    text type
    text status
    text visibility
  }
  EXPENSES {
    text id PK
    uuid user_id FK
    date date
    text type
    numeric amount
    text category
  }
  GOALS {
    uuid user_id PK, FK
    text collection PK
    int year PK
    int target
  }
  CELLARS {
    uuid id PK
    text name
  }
  CELLAR_MEMBERS {
    uuid cellar_id PK, FK
    uuid user_id PK, FK
    text role
  }
  WINES {
    text id PK
    uuid cellar_id FK
    text title
    int vintage
    text status
  }
  TRIPS {
    text id PK
    uuid owner_id FK
    text name
    date start_date
    date end_date
    text visibility
  }
  TRIP_CARDS {
    text id PK
    text trip_id FK
    text title
    text type
    int day
    float lat
    float lng
  }
  TRIP_SHARES {
    text trip_id PK, FK
    uuid user_id PK, FK
    text role
  }
```

### Sharing

```mermaid
erDiagram
  AUTH_USERS ||--o| PROFILES : has
  AUTH_USERS ||--o{ FRIENDSHIPS : "user_a / user_b"
  AUTH_USERS ||--o{ LIBRARY_SETTINGS : configures
  AUTH_USERS ||--o{ LIBRARY_SHARE_RULES : sets
  SHAREABLE_FIELDS ||--o{ LIBRARY_SHARE_RULES : "allowed field"
  SHAREABLE_FIELDS ||--o{ TRIP_SHARE_RULES : "allowed field"
  TRIPS ||--o{ TRIP_SHARE_RULES : has
  TRIPS ||--o{ TRIP_SHARE_SETTINGS : has

  PROFILES {
    uuid user_id PK, FK
    citext handle UK
    text display_name
    boolean is_public
  }
  FRIENDSHIPS {
    uuid user_a PK, FK
    uuid user_b PK, FK
    uuid requested_by
    text status
  }
  SHAREABLE_FIELDS {
    text scope PK
    text field PK
    boolean locked
    boolean default_friends
    boolean default_public
  }
  LIBRARY_SETTINGS {
    uuid user_id PK, FK
    text collection PK
    text default_visibility
  }
  LIBRARY_SHARE_RULES {
    uuid user_id PK, FK
    text collection PK, FK
    text audience PK
    text field PK, FK
  }
  TRIP_SHARE_RULES {
    text trip_id PK, FK
    text audience PK
    text scope PK, FK
    text field PK, FK
  }
  TRIP_SHARE_SETTINGS {
    text trip_id PK, FK
    text audience PK
    text date_mode
    text hidden_card_types "array"
  }
  TRIPS {
    text id PK
    text visibility
  }
```

## Sharing: friends and public

This replaces phase 0 of `SOCIAL_IGDB_PLAN.md`. Its one-way `access_grants` become mutual friendships.

The user has full control, and everything is closed by default. Three layers decide what someone sees:

| Layer | Where it lives | Example |
|---|---|---|
| Profile | `profiles.is_public` | Master switch for anything public. Off hides every public item immediately |
| Item | `visibility`: `private` / `friends` / `public` on every item and trip | "Hide *this* game from everyone" sets it to `private` |
| Field | Rules per user, per library, per audience | "Friends see my hours, the public only sees my score" |

Decisions:
- Friends and the public get **separate field lists**.
- Field rules are **per library** for collections and **per trip** for trips. Per-item field exceptions come later (see below).
- Sharing is **live**: edits appear on the shared page immediately. Because fields are opt-in, a note added later to a public game stays hidden unless notes are shown.
- **No row means hidden.** If a user never configures sharing, nothing leaks. The settings screen pre-fills checkboxes from defaults, and rows are written only when the user confirms.
- People who co-edit a trip (`trip_shares`) keep seeing everything. That's collaboration, not visibility.

```sql
create table profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  handle       citext not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name text,
  is_public    boolean not null default false
);

-- Mutual friends, one row per pair (user_a is always the smaller id).
create table friendships (
  user_a       uuid not null references auth.users on delete cascade,
  user_b       uuid not null references auth.users on delete cascade,
  requested_by uuid not null,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b),
  check (requested_by in (user_a, user_b))
);

-- Fixed list of fields that can be shared, filled by a migration.
-- locked = always shown (title). Fields that must never leave (owned,
-- the 'Pirated' platform value) are simply not listed.
create table shareable_fields (
  scope           text not null,   -- 'games', 'books', …, 'trips', 'trip_cards'
  field           text not null,
  locked          boolean not null default false,
  default_friends boolean not null default false,
  default_public  boolean not null default false,
  primary key (scope, field)
);

-- One row = one field visible to that audience, for that user's library.
create table library_share_rules (
  user_id    uuid not null references auth.users on delete cascade,
  collection text not null,
  audience   text not null check (audience in ('friends', 'public')),
  field      text not null,
  primary key (user_id, collection, audience, field),
  foreign key (collection, field) references shareable_fields (scope, field)
);

-- What new items start as.
create table library_settings (
  user_id            uuid not null references auth.users on delete cascade,
  collection         text not null,
  default_visibility text not null default 'private' check (default_visibility in ('private', 'friends', 'public')),
  primary key (user_id, collection)
);

-- Trips: rules per trip.
create table trip_share_rules (
  trip_id  text not null references trips on delete cascade,
  audience text not null check (audience in ('friends', 'public')),
  scope    text not null check (scope in ('trips', 'trip_cards')),
  field    text not null,
  primary key (trip_id, audience, scope, field),
  foreign key (scope, field) references shareable_fields (scope, field)
);

-- Settings that aren't on/off.
create table trip_share_settings (
  trip_id           text not null references trips on delete cascade,
  audience          text not null check (audience in ('friends', 'public')),
  date_mode         text not null default 'hidden' check (date_mode in ('exact', 'month', 'duration', 'hidden')),
  hidden_card_types text[] not null default '{lodging}',  -- no hotel pins on the map
  primary key (trip_id, audience)
);
```

The rules are rows rather than a `text[]` column so that the foreign key to `shareable_fields` makes the database reject a misspelled field name.

### How others read it

The owner reads the real tables. Everyone else, including signed-out visitors (`anon`), reads views: `games_shared`, `trips_shared`, `trip_cards_shared`, and so on. `anon` has no grant on the base tables.

- `viewer_audience(owner, visibility)` returns `'friends'` if the viewer is an accepted friend and the item isn't `private`. It returns `'public'` if the item and the owner's profile are both public. Otherwise it returns null, and the row is left out.
- The view returns each field only if it's in that audience's rules, and `null` otherwise. Hidden values never reach the browser.
- Trip views also round dates according to `date_mode` (cards keep "Day N") and drop cards whose type is in `hidden_card_types`.
- A "Preview as friend / as visitor" button renders the page from the same views.

```sql
select g.id, g.user_id, g.title,
       case when 'score' = any(r.fields) then g.score end as score,
       case when 'hours' = any(r.fields) then g.hours end as hours,
       …
from games g
cross join lateral (select viewer_audience(g.user_id, g.visibility) as aud) a
cross join lateral (
  select array_agg(field) as fields
  from library_share_rules
  where user_id = g.user_id and collection = 'games' and audience = a.aud
) r
where a.aud is not null;
```

### Later: per-item field exceptions
Add `item_share_overrides(collection, item_id, audience, field, visible)`. The views check it before the library rules, and nothing else changes.

## Indexes, functions and triggers

Sized for "many users, a few thousand items each". The rule: add only what a known query needs, then confirm with `EXPLAIN ANALYZE` and Supabase's query performance page (`pg_stat_statements`) before adding more.

### Indexes

Primary keys and `UNIQUE` columns get an index automatically. **Foreign keys don't**, so each one below gets an index, usually combined with the column the query sorts or filters by.

| Index | Serves |
|---|---|
| `games/books/movies (user_id, status)` | Library by status, RLS `user_id = auth.uid()` |
| `games/books/movies (user_id, updated_at desc)` | "Recently changed", sync |
| `expenses (user_id, date)` | Month view, MCP date ranges |
| `wines (cellar_id, status)` | Shared cellar |
| `trips (owner_id)` · `trip_shares (user_id)` | My trips, trips shared with me |
| `trip_cards (trip_id, sort_order)` | Board order |
| `friendships (user_b)` | The PK covers `user_a` lookups, this covers the other side |
| `games/books/movies (user_id) where visibility <> 'private'` | Partial index: only shared rows, for profile pages |
| GIN on `tags` / `genres` | "Everything tagged RPG" |
| GIN trigram (`pg_trgm`) on `title` | Server-side search and duplicate check, once libraries are too big to search in the browser |
| `profiles (handle)` | Already unique; profile URLs `/u/<handle>` |

**RLS performance.** Write policies as `user_id = (select auth.uid())`, not `user_id = auth.uid()`. The subquery runs once per query instead of once per row, which is Supabase's own recommendation, and it matters at scale.

### Functions

Use a function when something must be **atomic** (several writes that succeed or fail together) or must **check permissions** that RLS alone can't express. Plain inserts, updates and selects stay as normal queries.

| Function | Why it's a function |
|---|---|
| `viewer_audience(owner, visibility)` | Sharing: decides `friends` / `public` / none. Used by every `*_shared` view. `stable`, `security definer` |
| `are_friends(a, b)` | Used by `viewer_audience` and policies |
| `request_friend(handle)` · `respond_friend(user, accept)` · `remove_friend(user)` | Keeps the `user_a < user_b` ordering and the "only the other person can accept" rule in one place |
| `set_share_rules(collection, audience, fields[])` | Replaces a rule set in one transaction, so a half-saved settings screen can't leave rules in between |
| `set_visibility(collection, ids[], visibility)` | Bulk publish or unpublish |
| `share_trip` · `trip_people` | Already exist |
| `library_stats(collection, year)` | Later: moves the MCP's stats into SQL once libraries are large |

No **procedures**. In Postgres they're for batch jobs that commit partway through, and nothing here needs that.

### Triggers

Keep them few, and only for rules that must hold however the row is written (app, MCP, SQL editor):

| Trigger | Does |
|---|---|
| `set_updated_at` (one shared function, on every table) | Sets `updated_at = now()` |
| `keep_owner` (generalizes today's `trips_keep_owner`) | `user_id` / `owner_id` can't change after insert |
| `on_auth_user_created` on `auth.users` | Creates the private profile (handle `user_<6 chars>`, which the user can rename) and default library settings |
| Temporary `sync_from_data` (migration step 2) | Fills the new columns from `data`. Removed in step 4 |

Things that would be triggers today but aren't needed:
- Deleting cards with their trip is handled by `on delete cascade` on the foreign key.
- Counters such as "games played" are counted on read, and stored only if a page gets slow.

### Later, if it grows
- **Paging.** Profile pages get keyset paging (`where (updated_at, id) < (…) order by … limit 50`). The owner's own library can keep loading everything until it reaches thousands of rows.
- **Realtime.** Keep it to shared things (cellar, trips). The free plan limits concurrent connections.

## Migration strategy: expand → migrate → contract

This is the standard way to change a live schema without downtime or data loss.

### Step 0: tooling, before touching the schema ✅ (2026-12-08)
Done: Supabase CLI 3.5 as a dev dependency, `supabase/config.jsonc`, baseline `supabase/migrations/20261209021938_remote_schema.sql` (recorded as applied in production), `lib/db/types.ts`, and the scripts `db:start`, `db:stop`, `db:reset`, `db:types` and `dev:local` (Next against the local stack; plain `npm run dev` still uses production). Notes: CLI 3.x commands target the local stack by default, so production needs `--remote`. Commands that write to production ask for confirmation and must be run by you in a terminal. If Docker Desktop crashes on start with "The file cannot be accessed by the system", quit it and rename `%LOCALAPPDATA%\Docker\run` and `%LOCALAPPDATA%\docker-secrets-engine` (sockets left from the previous run can't be deleted on this Windows build).

The original checklist:
1. Install the Supabase CLI. `supabase init`, `supabase link`, then `supabase db pull` captures today's production schema (including the dashboard-made tables) as the first file in `supabase/migrations/`. From then on, the repo is the source of truth.
2. Run Supabase locally (`supabase start`, needs Docker) and point `npm run dev` at it. Today local dev writes to production. Migrations are tested locally first, then applied with `supabase db push`.
3. Run `supabase gen types typescript` into `lib/db/types.ts`, plus a `npm run db:types` script. The stores use these types, so a renamed column fails to compile.
4. Back up first with `scripts/backup-db.ps1`: roles, schema and data of production, saved to `Documents\Backups\backlog\`, outside the repo. Run it again right before each migration.

### Step 1: data audit ✅ (2026-12-08, run on the backup)
This step checks what's actually in `data`: key names, value types per key, and odd values. It decides the column list and the cleaning rules.

**Overall the data is clean.** All 773 rows are valid JSON, every `data.id` matches its row `id`, every non-empty date is a real `YYYY-MM-DD` date, every status is one the config allows, and scores sit within 0–10.

**Mechanical cleaning** (no decision needed; the backfill does it):
- **Empty strings become `null`.** This affects most text fields, e.g. `platform` is `''` in 160 of 276 games, and `purchaseDate` in 176 of 180.
- **Years stored as text become `smallint`:** `games.yearCompleted`, `books.pubYear` (1938–2025), `movies.year`, `wines.vintage`.
- **Numbers that are already numbers keep their type** (`hours` up to 778.5, `pages` up to 3000, `amount` up to 23,476,290 ARS). `amount` goes to `numeric(12,2)`, which handles float noise like `10.81` → `10.81`.
- **`books.isbn`:** 19 are bare digits and 5 have a hyphen. Store them as `text` with the hyphens removed, never as a number, since an ISBN can end in `X`.
- **`trip_cards.loc`** is always `{lat, lng}`, so it becomes two columns. `trips.companions` is `[{initial, color}]` and stays `jsonb`.

**Dead keys to drop** (after checking the backup holds them):
- `games.pirated` (15 rows) and `games.gamepass` (14 rows) are always `false`. They're replaced by `source` (`Bought` / `Game Pass` / `Pirated` / `Free`).
- `books.rereads` is always `null` (27 rows).
- `books.notes` exists on 27 rows but only 1 is non-empty. Merge that one into `review`.
- `trip_cards.duration` and `startTime` are always empty, and `day` is always `null`. Keep them as nullable columns because the UI uses them.

**Decisions** (2026-12-08):
1. **Currency:** `trips.currency` `'$'` becomes `'USD'`, and the column defaults to `'USD'` (`char(3)`, ISO 4217).
2. **Books `tags`:** these are hidden legacy data. The books form only shows `genres`, so 27 books (from 2 accounts) carry a `tags` list nobody can see or edit. **Dropped**: they are not migrated. The 2026-12-08 backup keeps a copy.
3. **Language:** normalize to ISO 639-1 (`en`, `es`) with `CHECK (language ~ '^[a-z]{2}$')`. The UI shows the name.
4. **Platform vs source:** platform is *where you play*, source is *how you got it*. Platforms become a lookup table, `platforms(id, name, family, sort_order)`, and `games.platform_id` references it, so `Epic` vs `Epic Games` can't happen again. `family` is the device: `pc`, `xbox`, `playstation`, `nintendo` or `mobile`.
   - **PC** (where the current data lives): Steam, Epic Games, GOG, Xbox app (PC), EA app, Ubisoft Connect, Battle.net, itch.io, Other PC.
   - **Consoles** (new): Xbox Series X|S, Xbox One, PlayStation 5, PlayStation 4, Nintendo Switch 2, Nintendo Switch.
   - **Mobile:** iOS, Android.
   - Migration: `Epic` → Epic Games; Game Pass → platform `Xbox app (PC)` (family `pc`, since it is played on PC) plus `source = Game Pass`. Empty platform → `null`.
   - The table is shared by everyone and read-only to users (RLS: select for all, no writes). New platforms are added by a migration. The form groups the dropdown by family.
5. **Game prices:** USD. `games.price` is documented as USD; no currency column.

### Step 2: expand
Progress: **games** done locally (`20261209231424_games_expand.sql`): platforms table, typed columns, sync trigger, `migration_rejects`, shared helpers in the `private` schema, `set_updated_at`. Tested on a local copy of the backup: 276/276 rows converted, 0 rejects, and a game added through the app fills its columns. **books** done locally (`20261209231807_books_expand.sql`): 76/76 rows, 0 rejects; language mapped to ISO codes (unknown names kept in `extra`), ISBN stored without hyphens, `notes` merged into `review`, `tags` and `rereads` dropped. **movies** done locally (`20261209232046_movies_expand.sql`): 152/152 rows, 0 rejects; adds the missing `updated_at`, and a shared `private.num_in` range helper. List columns keep their original order (cast billing, tags as entered). The three migrations replay cleanly from the baseline on a fresh copy of the data. **expenses** done locally (`20261209232902_expenses_expand.sql`): 163/163 rows, 0 rejects, totals match to the cent; indexes on `(user_id, date desc)` and `(user_id, category)`; no `visibility` (expenses are never shared). **wines** done locally (`20261209233436_wines_expand.sql`): 8/8 rows, 0 rejects. New `cellars` + `cellar_members` (owner / editor / viewer), seeded with one "Shared cellar" from `wine_members` (the member who added the wines is owner); `wines.cellar_id` is backfilled and new wines go into the writer's cellar. Members can read their cellar and its members; outsiders and anon see nothing. The current wines policy and `wine_members` stay until step 3/4, so until then a new member must be added to both. Non-year vintages such as `NV` are kept in `extra`. All five migrations replay cleanly from the baseline. **trips + trip cards** done locally (`20261209233729_trips_expand.sql`): 1/1 trips, 97/97 cards. `trip_cards.trip_id` is no longer generated: it's a real column with a foreign key to trips (`on delete cascade`), filled by the trigger; the old `trips_delete_cards` trigger goes in step 4. Currency symbols become ISO codes (`$` → `USD`), start times become `time`, `loc` becomes `lat`/`lng`. One reject: card `c1785092233417` ("sad") points at trip `t1`, which doesn't exist; it is kept, unlinked, with `t1` in `extra` (decide in step 4 whether to delete it). Access checked: a shared editor can add cards, an outsider sees and adds nothing, deleting a trip removes its cards. The app's sample trip, created through the UI on `dev:local`, fills every column.

**Step 2 is live on production** (2026-12-10). Backup first: `Documents\Backups\backlog\2026-12-10_0939`. After `db push --remote`, every row has its typed columns (games 278, books 76, movies 152, expenses 164, wines 8, trips 1, trip cards 97); the only reject is the orphan card. The app and the MCP keep working unchanged. Next: step 3.

One migration per table:
- Add the typed columns, nullable, with no constraints yet.
- Backfill from `data` with cleaning (`nullif(data->>'score', '')::numeric`, and so on). Rows that can't be cast go into a `migration_rejects` table instead of failing the whole migration.
- Add a temporary trigger that fills the columns from `data` on every write. The current client and MCP keep working unchanged.
- Add the constraints as `NOT VALID`, fix the rejects, then `VALIDATE CONSTRAINT`.

### Step 3: switch the code

**Survey (2026-12-10).** Every database read and write is in the three files above; no page or component calls Supabase directly (besides `goals` and the `admin_usage` RPC, which don't touch these tables). The pages work on `Item` objects keyed by the config field names (`releaseDate`, `epLength`, `watchedOn`…), and so do export/import, the starter seeds and the MCP. So the plan is: **keep `Item` / `Trip` / `TripCard` exactly as they are and convert at the store boundary.** Pages only change where a column holds a value in a different form than the object did.

#### 3a. Row mappers (one shared module)
- `supabase/functions/_shared/rows.ts`: plain TypeScript, no imports, so the app (Node/Next) and the Edge Function (Deno) both use it, like `collections.json`.
- Per table, a column map `field → column` (`releaseDate → release_date`, `startTime → start_time`, `order → sort_order`, `trip → trip_id`, `loc → lat`/`lng`…).
- `toItem(row)`: columns → fields, `null` → left out, `extra` spread back in. `fromItem(item)`: fields → columns, `""` → `null`, numbers parsed, any field with no column → `extra`. So unknown keys survive a round trip and old backups still import unchanged.
- Value conversions that need lookups:
  - **games.platform**: the object keeps the platform *name*; the mapper writes `platform_id`. Names, aliases (`Epic` → Epic Games, `Xbox` → Xbox app (PC), `PS5`…) and ids come from the `platforms` table, loaded once per session (17 rows) and cached.
  - **books.language**: stored as an ISO code (`en`); see 3c.
  - **books.isbn**: digits only; the lookup already works with that.
  - **trips.currency**: symbols → ISO (`$` → `USD`), same table as `private.currency_code`.
- Tests: round-trip every seed (`public/seeds/*.json`) and a sample of the backup's shapes through `fromItem` → `toItem` and compare; one case per conversion above.

#### 3b. Stores
- `lib/data/store.ts`: `select("*")` + `toItem`; upsert `fromItem` rows (no `data`); `loadMonth` filters the `date` column. Wines: drop `added_by`/`updated_at` from the payload (the trigger sets the cellar, `set_updated_at` the time); the realtime handler maps `payload.new` with `toItem`.
- `lib/trips/store.ts`: same for trips and cards; realtime through the mapper. Card `addedBy` (a display initial, "Me") is not the `added_by` user id: it stays a field and goes to `extra` unless we add a column.
- `backlog-tools.ts` (`supabaseRows`): same; range filters become `.gte(field column, …)`. The `DERIVE` for games goes away (the database derived `source` already); keep the in-memory version for tests.
- Games `derive` in `config/collections/games.ts`: can stay for imported old backups; harmless.
- Use the generated `lib/db/types.ts` for the row types.

#### 3c. Pages that change
| Page / part | Change |
|---|---|
| Games, modal "Platform" | Options come from the `platforms` table, grouped PC / Xbox / PlayStation / Nintendo / mobile (adds consoles). The old short names stop being offered; stored ones already map. |
| Games, stats "Platforms" and the share card | Show the full name; nothing else. |
| Books, modal "Language" | A picker of languages instead of free text, shown in the UI language (`Intl.DisplayNames`), stored as the code. Table, detail, search and the "Languages" stat show the name. |
| Books, `tags` / `notes` / `rereads` | Already not in the config; nothing to do (`notes` is part of `review` now). |
| Wines | Nothing visible. Access moves from `wine_members` to the cellar (3d). |
| Expenses | Nothing visible; month loading uses the column. |
| Movies | Nothing visible. |
| Trips | Nothing visible if the mapper is right; most risk is here (`loc`, `order`, `startTime`, `currency`, card ↔ trip link), so it gets the most tests: the sample trip and the backup's trip round-trip exactly. |
| Settings, export all | Unchanged (goes through `load`); exported JSON keeps today's shape. |
| Home picker, goals, admin usage | Unchanged. |

#### 3d. Database changes for step 3 (one migration)
- The sync triggers must not undo code writes: an `insert … on conflict` fires `BEFORE INSERT`, which would refill the columns from `data`. Make `data` default `'{}'` and nullable, and have each trigger copy only when `data` carries values.
- The other way round, until step 4: a trigger fills `data` from the columns when the code didn't send it. Old open tabs, a not-yet-deployed MCP and a rollback to the previous build keep working.
- Wines policy: replace `wines_member_all` (via `wine_members`) with cellar policies (`is_cellar_member`; editors and owners write, viewers read).

#### 3e. Order and rollout
1. Migration 3d, local; run the current app against it to confirm nothing changes.
2. Mappers + tests (3a).
3. Stores + MCP (3b), with `tsc`, vitest and the MCP tests.
4. Page changes (3c).
5. Check on `dev:local` with the backup copy: every library, add/edit/delete, wines live sync between two accounts, the trip planner (drag, itinerary, map, share), export then re-import with no diff.
6. Production: backup, `db push` (the user), then deploy the app and the MCP Edge Function together; check counts and `migration_rejects` again.

Progress (2026-12-10), all local:
- **Migration** `20261210142225_code_switch.sql`: `data` defaults to `'{}'`; the sync triggers run only when a write carries `data`; new `<table>_to_data` triggers rebuild `data` from the columns on every write (removed in step 4); `wines_default_cellar` puts a new wine in the writer's cellar; wines policies are by cellar (`is_cellar_member` reads, new `can_edit_cellar` writes). Checked as an authenticated user: column-only upserts keep their values and fill `data`, old `data` writes still fill the columns, an outsider sees no wines and can't add one.
- **Mappers** `supabase/functions/_shared/rows.ts` (`toObj`, `fromObj`, `selectList`, `columnOf`, `loadPlatforms`), tests in `tests/rows.test.ts`. On all the backup's rows, `fromObj(data)` gives the same columns as the step 2 triggers (the only differences: rounding the database does, and the orphan card).
- **Stores and MCP** switched: `lib/data/store.ts`, `lib/trips/store.ts`, `backlog-tools.ts`. Games read `platforms` once per client. `tsconfig` gets `allowImportingTsExtensions` (the MCP imports `./rows.ts`, as Deno needs).
- **Pages**: the games Platform picker lists the 17 platforms (consoles included); books Language is a field with suggestions, stored as the ISO code and shown as the English name (the plan's "UI language" names are left for later). Trip money shows `$` for `USD`. A card's `addedBy` label ("Me") is no longer kept.
- **Checked** on `dev:local` with a test account holding a copy of the backup: games, books, movies, expenses (by month), wines, trips (cards, itinerary, map) load; edits and adds save to the columns and read back (platform → PlayStation 5, a book in "Japonés" → `ja` / Japanese, a card with day and start time, a wine saved as a cellar editor). The MCP storage was run against the same database. `tsc`, lint and 27 test files / 333 tests pass.
- **Not checked**: wines live sync between two signed-in accounts, export → re-import, and `next build` (fails locally before and after these changes, in webpack's hashing on Node 24; CI builds on Node 22).
- **Rollout order**: `db push` first is safe on its own (the current app and MCP keep writing `data`, which still fills the columns), then the app (merge to `main`) and `supabase functions deploy mcp --no-verify-jwt`.

**Step 3 is live on production** (checked 2026-12-12): all 8 migrations applied remotely, the code on `main` (CI build and deploy green), the `mcp` function at version 7 answering on the typed columns.

**Checks before step 4** (2026-12-12), instead of waiting a week (two users don't exercise much in a week):
- `next build`: green in CI on every merge to `main` since step 3.
- Production, read-only: in every table `data` is never empty and agrees with the columns. The only mismatch is the orphan card `c1785092233417`, and `migration_rejects` holds only that card. Rows written since the switch: games 1, books 1, movies 13, expenses 1.
- Wines live sync, local, two accounts: a cellar member gets insert, update and delete; a non-member gets only deletes, which carry just the id (Supabase doesn't filter deletes by RLS). Shared trip cards behave the same.
- Export → re-import, local, through `supabaseStore` + `toExportJson` / `parseImport` / `putAll`: games 173, books 35, wines 8, movies 18, expenses 149, all unchanged.

### Step 4: contract [opus] ✅ (2026-12-13)

Production: backup `2026-12-13_2205`, then `db push --linked` (CLI 3.5's plain `db push` targets the local stack). Checked read-only after: migration listed on remote; counts unchanged except trip_cards 97 → 96 (the orphan); no `data` column; old tables gone; the 10 `NOT NULL`s present; only `*_set_updated_at`, `trips_keep_owner` and `wines_default_cellar` triggers remain; MCP `list_items` reads fine. Not done: adding an item through the app and the MCP on production.

Local: `20261213213945_contract.sql` applied with `migration up`, written by the `implementer` at the user's request (trigger names and signatures checked against `pg_trigger`/`pg_proc`). `tsc`, `npm test` (334), `test:db` (58) and lint pass; the round trip shows every item unchanged. `trips_delete_cards` was redundant: `trip_cards_trip_fk` is `on delete cascade`. Not done: the `dev:local` UI smoke test. Production: backup, then `db push`, then the checks below.

**Goal:** remove the JSON side of the schema (`data`, its triggers and helpers, the old membership and reject tables) and add the `NOT NULL`s the data already meets. One migration, applied locally first, then on production.

**[opus] because:** it drops columns and tables on production, and the only way back is a backup restore. The main session does it; the user runs `db push`.

**Survey (2026-12-12, production read-only unless noted)**
- **Keys in `data` that no column or `extra` holds**: all are ones that earlier steps decided to drop, so nothing is lost.

  | Table | Key | Rows | Why it can go |
  |---|---|---|---|
  | books | `tags` | 27 | Hidden legacy data, dropped in step 1 |
  | books | `notes` | 27, 1 non-empty | Merged into `review`; checked, that one is in `review` |
  | books | `rereads` | 27, all empty | Dropped in step 2 |
  | games | `gamepass` / `pirated` | 14 each, all `false` | Legacy flags, now `source` |
  | trip_cards | `addedBy` | 97 | Display label ("Me"), dropped in step 3 |

- **Constraints**: none left `NOT VALID`, neither locally nor on production. Nothing to validate.
- **Nulls**: none in `title`/`name`, `status`, `movies.type`, the expenses columns or `wines.cellar_id`. The one exception is the orphan card's `trip_id`.
- **Code**: no app, MCP or test code reads or writes `data`, `wine_members`, `migration_rejects` or the triggers. `selectList` already leaves `data` out. `lib/db/types.ts` is stale: it still has `data` and `wine_members`.
- **Triggers** (local, same as production):
  - `*_sync_from_data` and `*_to_data` on the 7 tables;
  - `trips_delete_cards`.
- **Functions in `private` used only by the expand migrations' backfills and sync triggers**:
  - `reject`, `blank_null`, `try_numeric`, `try_bool`, `try_date`, `try_time`, `text_array`, `num_in`, `platform_id`, `language_code`, `currency_code`;
  - the 14 trigger functions.

  `private.wines_default_cellar` stays.

**Decisions**
- **Delete the orphan card** `c1785092233417`. Its `trip_id` is null, so `can_read_trip` hides it from everyone: nobody can see or edit it. The 2026-12-08 backup keeps a copy. *(User OK'd, 2026-12-13.)*
- **Drop `migration_rejects`.** Its only row is that card.
- **`NOT NULL` only where both the app and the MCP always send a value:**
  - `title` on games, books, movies, expenses, wines and trip_cards;
  - `trips.name`;
  - `expenses.amount`;
  - `wines.cellar_id` (the trigger fills it; a null would fail RLS anyway);
  - `trip_cards.trip_id`.
- **Not `NOT NULL` yet:**
  - `status`, `movies.type`, `expenses.type` / `date`. The MCP's `add_*` tools require only `title` (plus `amount` for expenses), so a null there must keep working until each gets a column default or the MCP requires it.
  - The plan's target schema still wants these; that's a later change.
- **No down migration.** The rollback is restoring the backup taken just before.

**Files**
- `supabase/migrations/<timestamp>_contract.sql`: new, created with `npx supabase migration new contract`.
- `lib/db/types.ts`: regenerated with `npm run db:types`.
- `tests/db/misc.db.test.ts`: remove the `migration_rejects` case.

**Migration, in this order (one transaction)**
1. `delete from public.trip_cards where id = 'c1785092233417';`
2. Drop triggers:
   - `<t>_sync_from_data` and `<t>_to_data` on games, books, movies, expenses, wines, trips and trip_cards;
   - `trips_delete_cards` on trips.
3. Drop functions:
   - the 14 `private.<t>_sync_from_data()` / `private.<t>_to_data()`;
   - `public.trips_delete_cards()`;
   - the 11 `private` helpers listed above, with their exact argument types from the expand migrations.
4. `alter table … drop column data` on the 7 tables.
5. `drop table public.wine_members;` and `drop table public.migration_rejects;`
6. `alter table … alter column … set not null` for the columns listed under Decisions.

**Don't**
- Drop `trip_shares`, `trips_keep_owner`, `set_updated_at`, `wines_default_cellar` or `extra`.
- Drop the `private` schema.
- Add column defaults or other `NOT NULL`s in this migration.
- Use `cascade` on the drops. A drop that fails because something still depends on it is information.

**Verify**
1. **Local** (backup copy, no reset):
   - `npx supabase migration up` applies it.
   - `npm run db:types`, then `tsc --noEmit`, `npm test`, `npm run test:db` and lint all pass.
   - The export → re-import round trip (the 2026-12-12 check above) still shows every item unchanged.
   - Smoke test on `dev:local`: add, edit and delete a game, an expense, a wine and a trip card.
   - The MCP storage tests pass.
2. **Production**:
   - The user runs `scripts/backup-db.ps1`.
   - The user runs `npx supabase db push`.
   - Read-only checks: row counts equal the pre-push counts (minus the orphan card); no `data` column remains; the app and MCP read and add one item each.
   - Old browser tabs from before step 3 would fail on save: reload.

### Step 5: RLS tests ✅ (2026-12-11)

Done: `npm run test:db`, 4 files, 59 tests, all passing on the local stack; no RLS holes found. Implemented by the `implementer` subagent from this spec, with two minor deviations: the `platforms` insert omits `id` (an identity column, which otherwise gives `428C9` instead of `42501`), and `trip_people` rows are filtered to trip T before counting.

**Goal:** an automated suite, run against the local Supabase stack, proving what each role can read and write in every table the app uses, as RLS stands after step 3.

Do it before step 4: the suite then guards the contract. It doesn't depend on `data` or `wine_members`, which step 4 removes. The "friend" and "public visitor" roles come with the sharing plan, and their tests come with it; this step covers the access that exists today.

**Decisions**
- **Vitest + supabase-js, one client per role, not pgTAP.** It goes through PostgREST like the app does, so it checks grants and policies together. No new dependency, and no SQL test framework to learn.
- **Its own command, `npm run test:db`.** `npm test` stays fast and doesn't need Docker.
- **Fresh users per run** (`rls-<label>-<runId>@example.test`) created with the service role and deleted at the end. The suite never reads or writes existing rows, so it can run on the local copy of the backup. Never `db reset` for it.

**Files**

| File | |
|---|---|
| `vitest.db.config.mts` | new: same plugins as `vitest.config.mts`; `include: ["tests/db/**/*.db.test.ts"]`, `fileParallelism: false`, `testTimeout: 30_000` |
| `vitest.config.mts` | add `"tests/db/**"` to `exclude` |
| `package.json` | script `"test:db": "vitest run --config vitest.db.config.mts"` |
| `tests/db/helpers.ts` | new: stack, clients, users, assertions |
| `tests/db/personal.db.test.ts` | new: games, books, movies, expenses, goals |
| `tests/db/trips.db.test.ts` | new: trips, trip_cards, trip_shares, `share_trip`, `trip_people` |
| `tests/db/wines.db.test.ts` | new: wines, cellars, cellar_members |
| `tests/db/misc.db.test.ts` | new: platforms, migration_rejects, `admin_usage` |

**`tests/db/helpers.ts`**
- `stack()`: runs `npx supabase status -o json` (as `scripts/dev-local.mjs` does), returns `{ url: API_URL, anonKey: PUBLISHABLE_KEY ?? ANON_KEY, serviceKey: SECRET_KEY ?? SERVICE_ROLE_KEY }`. If it fails, throw `Local Supabase is not running. Start it with: npm run db:start`. Never read `.env.local` (it points at production).
- Every client: `createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })`.
- `admin()`: service-role client. `anon()`: anon-key client, not signed in.
- `runId = Date.now().toString(36)`. `tid(prefix)` returns a unique text id, `${prefix}-${runId}-${n}`.
- `createUser(label)`: `admin().auth.admin.createUser({ email, password, email_confirm: true })` with a random password, then a new anon-key client signs in with it. Returns `{ id, email, client }`.
- `deleteUsers(users)`: `admin().auth.admin.deleteUser(id)` for each. Foreign keys cascade their rows.
- `expectDenied(res)`: `expect(res.error?.code).toBe("42501")`.
- `expectNoRows(res)`: `expect(res.error).toBeNull(); expect(res.data).toEqual([])`.

**How a denial shows up through PostgREST** (assert exactly this):
- Blocked **insert** → error code `42501`.
- Blocked **select** → no error, no rows.
- Blocked **update/delete** → no error, 0 rows. Always chain `.select()` so the affected rows come back, assert `[]`, then re-read the row with the service role to prove it is unchanged or still there.
- A **function revoked from anon** → error `42501`.

**Minimum rows** (owner columns have no default on the personal tables, so send `user_id`):
- games `{ id, user_id, title: "RLS game", status: "backlog" }`
- books `{ id, user_id, title, status: "backlog" }`
- movies `{ id, user_id, title, type: "Movie", status: "backlog" }`
- expenses `{ id, user_id, title, type: "expense", amount: 1, date: "2026-01-01" }`
- goals `{ user_id, collection: "games", year: 2026, target: 5 }`; its key is `(user_id, collection, year)`, there is no `id`
- trips `{ id, name }`; `owner_id` defaults to the caller
- trip_cards `{ id, trip_id, title }`
- wines `{ id, cellar_id, title, status: "cellar" }`

**`personal.db.test.ts`**: `describe.each` over games, books, movies, expenses and goals. Users: owner `A`, stranger `S`, plus `anon()`. `A` inserts one row in `beforeAll`.

| Case | A | S | anon |
|---|---|---|---|
| select A's row | sees it | no rows | no rows |
| insert a row with `user_id = A` | ok | 42501 | 42501 |
| A inserts with `user_id = S` | 42501 | | |
| update A's row | 1 row | 0 rows, unchanged | 0 rows, unchanged |
| A updates its row's `user_id` to S | 42501 | | |
| delete A's row | 1 row (run last) | 0 rows, still there | 0 rows, still there |

**`trips.db.test.ts`**. Users: owner `O`, editor `E`, viewer `V`, stranger `S`, plus `anon()`.
- Setup:
  - `O` inserts trip `T` with two cards.
  - `O` calls `rpc("share_trip", { p_trip: T, p_email: E.email })`, which gives editor.
  - The service role inserts `trip_shares { trip_id: T, user_id: V.id, role: "viewer" }`, because `share_trip` only gives editor.

| Case | O | E | V | S | anon |
|---|---|---|---|---|---|
| select trip T | yes | yes | yes | no rows | no rows |
| update T's name | 1 row | 1 row | 0 rows | 0 rows | 0 rows |
| delete T | (last test) | 0 rows | 0 rows | 0 rows | 0 rows |
| select T's cards | 2 | 2 | 2 | no rows | no rows |
| insert a card into T | ok | ok | 42501 | 42501 | 42501 |
| update a card of T | 1 row | 1 row | 0 rows | 0 rows | 0 rows |
| delete a card of T | | 1 row (its own new card) | 0 rows | 0 rows | |
| select trip_shares of T | E and V | only its own | only its own | no rows | no rows |
| insert into trip_shares directly | 42501 | | | 42501 | |

Also:
- `O` updates T's `owner_id` to `E.id`: no error, but the service role still reads `owner_id = O.id` (the `trips_keep_owner` trigger).
- `S` inserts a trip with `owner_id: O.id`: 42501.
- `share_trip`:
  - `S` on T returns `"not_owner"`.
  - `O` with an unknown email returns `"not_found"`.
  - `O` with its own email returns `"self"`.
  - `anon` gets 42501.
- `trip_people`:
  - `O` gets 3 rows for T (owner, editor, viewer).
  - `S` gets none for T.
  - `anon` gets 42501.
- Leaving a trip: `E` deletes its own `trip_shares` row (1 row). Afterwards `E` gets no rows when selecting T.
- Last test: `O` deletes T (1 row), and the service role finds no cards left for T.

**`wines.db.test.ts`**. Users: cellar owner `CO`, editor `CE`, viewer `CV`, non-member `N`, plus `anon()`.
- Setup:
  - The service role inserts cellar `C` (`name: "RLS cellar <runId>"`, `created_by: CO.id`).
  - It inserts three `cellar_members` rows for C, with roles owner, editor and viewer.
  - `CO` inserts one wine in C.

| Case | CO | CE | CV | N | anon |
|---|---|---|---|---|---|
| select C's wine | yes | yes | yes | no rows | no rows |
| insert with `cellar_id: C` | ok | ok | 42501 | 42501 | 42501 |
| update C's wine | 1 row | 1 row | 0 rows | 0 rows | 0 rows |
| delete a wine in C | | 1 row (its own) | 0 rows | 0 rows | |
| select cellar C | yes | yes | yes | no rows | no rows |
| select C's members | 3 rows | 3 rows | 3 rows | no rows | no rows |
| insert into cellars | 42501 | | | 42501 | |

Also:
- `CE` inserts a wine without `cellar_id`: it lands in C (the `wines_default_cellar` trigger).
- `N` inserts a wine without `cellar_id`: 42501.
- Privilege escalation:
  - `N` inserts itself into `cellar_members` for C: 42501.
  - `CV` updates its own member row to `role: "editor"`: 0 rows, still viewer.
- Cleanup (`afterAll`): the service role deletes cellar C (wines cascade), then the users.

**`misc.db.test.ts`**
- `platforms`: `anon` and a signed-in user both read more than 0 rows. A signed-in user's insert gets 42501.
- `migration_rejects`: a signed-in user and `anon` both get no rows or 42501 (either passes).
- `admin_usage`: a test user gets an error whose message contains `not authorized`. `anon` gets an error.

**Don't**
- Change migrations, policies or functions. If a test exposes a real hole, don't weaken the assertion: stop and report the failing case.
- Add a dependency, use pgTAP, or put these tests in `npm test`.
- Touch production, read `.env.local`, or run `supabase db reset`.
- Read or write rows that the run's own users didn't create.
- Test `wine_members`, `data` or realtime.

**Verify**
1. `npm run db:start` (Docker Desktop running). Prerequisite only.
2. `npm run test:db`: every test passes.
3. Run `npm run test:db` a second time: it passes again, which shows cleanup and unique ids work.
4. Check the tests can fail: temporarily expect `S` to see A's game, confirm that test fails, then revert.
5. `npm test`: passes, with no `tests/db` files in its output. `npm run lint`: clean.

## Order relative to the other plans

1. This plan, steps 0–4.
2. Sharing: profiles, friendships, rules and `*_shared` views (above). It replaces phase 0 of the social plan. Steps in `SHARING_PLAN.md`.
3. IGDB catalog (`igdb_id` / `cover_id` columns already exist).
4. Images: trip photos in object storage (Supabase Storage or S3 with presigned URLs) and a `trip_photos(id, trip_id, path, width, height, taken_at)` table.

## Free-plan check

There are no new services, the row count is the same, and typed columns are usually smaller than JSON. Local Supabase runs on your machine and doesn't count against the free quota.

## Open questions

- Use an ORM (Drizzle) or stay on supabase-js with generated types? Recommended: supabase-js plus generated types first. An ORM is a separate thing to learn and doesn't fit RLS-from-the-browser as well.
- Tags as `text[]` or a join table? Recommended: `text[]` now.
