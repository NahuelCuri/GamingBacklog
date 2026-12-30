# Plan: sharing with friends and the public

Status: S1–S7 done and on production (S1, S2 since 2026-12-15; S7a database since 2026-12-19; S3–S7d app released 2026-12-19 as `175cacd`, MCP redeployed the same day). S8 (People tab and profile cards) on production 2026-12-19 (`d0b33e0`). S9 (moving the sharing settings) on production 2026-12-21 (`1f6e06f`).

The design (three layers: profile, item `visibility`, field rules; the tables; the `*_shared` views) is in `SCHEMA_REDESIGN_PLAN.md`, section "Sharing: friends and public". This plan turns it into steps. Where the two differ, this plan wins: it was written later, against the schema as it stands after the redesign's step 4.

## Scope

- **Collections shared:** games, books, movies.
- **Not shared:**
  - **Expenses:** never shared.
  - **Wines:** they belong to a cellar, not to one person, so "whose wine is it" has no answer yet. They come later, if ever.
  - **Trips:** they get their own step (S7), after collections work end to end.
- **Users:** a handful (the owner and their brother). Design for many, but no paging, search index or rate limits yet.
- **The app is a static export** (GitHub Pages). There are no server routes, so a profile page is `/u/?h=<handle>`, read in the browser.

## What exists already (2026-12-13)

- `visibility text not null default 'private'` with a `CHECK` (`private` / `friends` / `public`) on games, books, movies, wines and trips. Every row on production is `private`.
- `rows.ts` doesn't map `visibility`, so the app never sends it, and an upsert leaves it as it is.
- RLS on games, books and movies: one policy, `own rows`, for `ALL` with `auth.uid() = user_id`.
- Extensions: `pgcrypto`, `uuid-ossp`. No `citext`.
- No `profiles` table. Trip sharing finds people by email (`share_trip(p_trip, p_email)`).

## Decisions made while planning (differences from the design)

- **`handle` is `text`, not `citext`.** The `CHECK` already forces lowercase (`^[a-z0-9_]{3,20}$`), and functions lowercase their input. That avoids a new extension.
- **Field names in `shareable_fields` are column names** (`release_date`, not `releaseDate`), because the views are SQL.
- **Fields that are never shared aren't listed:** games `owned`, `price`, `purchase_date`, `source` (it holds "Pirated"); books/movies `date_added`; `extra` everywhere. Since a rule's foreign key points at `shareable_fields`, they can never be switched on.
- **Locked fields** (always shown to anyone who can see the item, never get rule rows): `title` everywhere; `igdb_id`, `cover_id` on games; `type` on movies.
- **Default visibility for new items is applied by the database**, so the MCP's adds follow it too. A `BEFORE INSERT` trigger fills `visibility` from `library_settings` when the insert didn't set it, otherwise `private`. For the trigger to tell "not set" from `'private'`, the column default is dropped. `NOT NULL` stays: the trigger always fills it.
- **Profiles aren't a public directory.** A signed-in user can read their own profile, their friends' and pending requests', and any public one. Finding someone by handle goes through `request_friend(handle)`, which doesn't list anyone.
- **Every user gets a profile on sign-up** (trigger on `auth.users`), private, with handle `user_<8 hex chars of their id>`. Existing users get one in the migration.

## Steps

| Step | What | Who |
|---|---|---|
| S1 | Database: profiles, friendships, share settings, functions, triggers, tests | [opus] |
| S2 | Database: `viewer_audience` and the `games_shared` / `books_shared` / `movies_shared` views, tests | [opus] |
| S3 | Client data layer: `lib/sharing/store.ts`; map `visibility` in `rows.ts` | implementer |
| S4 | UI: Settings → Profile and friends (handle, display name, public switch, requests) | implementer |
| S5 | UI: per-library sharing settings (fields per audience, default visibility); visibility on the item modal and in bulk | implementer |
| S6 | UI: read-only profile page `/u/?h=<handle>` built from the views; "Preview as friend / visitor" | implementer |
| S7 | Trips: per-trip rules and settings, `trips_shared` / `trip_cards_shared` with date rounding (S7a–d, see S7) | [opus] for S7a, the DB part |
| S8 | People: a People tab in each library listing friends as cards each person sets up; search public profiles (S8a–d, see S8) | [opus] for S8a, the DB part |
| S9 | Where sharing lives: set-once rules in Settings → Sharing; card, visibility and friends in the People tab (S9a–c, see S9) | implementer |

Each step is expanded in full just before it is done. S1 is expanded below; the rest are one-liners until then.

Each DB step goes to production the same way as the redesign's step 4: run locally, all checks, then the user runs `scripts/backup-db.ps1` and `npx supabase db push --linked` (CLI 3.5's plain `db push` targets the local stack).

### S1: profiles, friendships and share settings [opus] ✅ (2026-12-14)

Production: backup `2026-12-13_2240`, then `db push --linked`. Checked read-only after:
- the migration is listed on remote;
- 3 profiles for 3 users, none public; no friendships or rules;
- 47 shareable fields;
- RLS on all 5 tables;
- the 4 new triggers exist, and `visibility` has no default on games, books and movies;
- library row counts are unchanged.

Local: `20261214011944_sharing_base.sql` (written by the main session) applied with `migration up`. `tests/db/sharing.db.test.ts` (26 tests, by the `implementer`) brings `test:db` to 84, all passing; `tsc`, `npm test` (334) and lint pass. The migration fails itself if a seeded field isn't a real column.

**Goal:** the tables, policies and functions that let users find each other, become friends, and choose what each audience may see. Nothing is visible to anyone else yet: that is S2's views.

**[opus] because:** RLS and `security definer` functions on a production database.

**Files**
- `supabase/migrations/<timestamp>_sharing_base.sql`: new, from `npx supabase migration new sharing_base`.
- `lib/db/types.ts`: regenerated with `npm run db:types`.
- `tests/db/sharing.db.test.ts`: new.
- `tests/db/helpers.ts`: only if a helper is missing (for example one that calls an RPC and returns the error code).

**Migration, in this order (one transaction, `begin; … commit;`)**

1. **`profiles`**
   ```sql
   create table public.profiles (
     user_id      uuid primary key references auth.users on delete cascade,
     handle       text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
     display_name text check (length(display_name) <= 50),
     is_public    boolean not null default false,
     created_at   timestamptz not null default now(),
     updated_at   timestamptz not null default now()
   );
   ```
   - Trigger `profiles_set_updated_at` using the existing `public.set_updated_at()`.
   - Backfill one row per existing `auth.users` row, with the handle rule below.

2. **`friendships`**: exactly as in the design (`user_a < user_b`, `requested_by in (user_a, user_b)`, `status` `pending` / `accepted`, `created_at`), plus `index friendships_user_b on friendships (user_b)`.

3. **`shareable_fields`**: as in the design. Seed it with:

   | scope | locked | default_friends + default_public | default_friends only |
   |---|---|---|---|
   | games | `title`, `igdb_id`, `cover_id` | `status`, `score`, `year_completed`, `release_date`, `platform_id` | `hours`, `hltb`, `tags`, `review` |
   | books | `title` | `author`, `status`, `score`, `genres`, `pub_year` | `series`, `volume`, `pages`, `language`, `started`, `finished`, `isbn`, `synopsis`, `review` |
   | movies | `title`, `type` | `status`, `rating`, `year`, `genres`, `director`, `creator` | `studio`, `cast`, `runtime`, `seasons`, `episodes`, `ep_length`, `imdb`, `rt`, `watched_on`, `finished`, `awards`, `notes` |

   Locked rows have both defaults `true`. Before writing the seed, check every name against `information_schema.columns`: a typo would only show up in S2.

4. **`library_share_rules`** and **`library_settings`**: as in the design, with `collection` checked `in ('games', 'books', 'movies')` on both. Locked fields are kept out of `library_share_rules` by `set_share_rules` (below), not by a trigger.

5. **Default visibility**
   - `alter table public.<t> alter column visibility drop default` on games, books and movies.
   - `private.apply_default_visibility()`: `security definer`, `set search_path = ''`. If `new.visibility is null`, set it to the owner's `library_settings.default_visibility` for `tg_table_name`, else `'private'`.
   - `before insert` trigger `<t>_default_visibility` on games, books and movies.
   - Leave wines and trips alone (they keep their `'private'` default).

6. **Sign-up trigger**
   - `private.handle_new_user()`: `security definer`, `set search_path = ''`, inserts the profile with handle `'user_' || left(replace(new.id::text, '-', ''), 8)`. On `unique_violation`, retry with 15 hex characters.
   - `create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();`
   - Use the same expression for the backfill in step 1.

7. **Functions** (all `set search_path = ''`, fully qualified names):

   | Function | Kind | Does |
   |---|---|---|
   | `public.are_friends(a uuid, b uuid) returns boolean` | `stable`, `security definer` | An `accepted` row exists for the ordered pair |
   | `public.request_friend(p_handle text) returns text` | `security definer` | Finds the profile by `lower(trim(p_handle))`. Errors: not found → `raise exception 'no such user' using errcode = 'P0002'`; yourself → `errcode = '22023'`. No row → insert `pending`, return `'pending'`. Pending from the other person → accept it, return `'accepted'`. Otherwise return the current status |
   | `public.respond_friend(p_user uuid, p_accept boolean) returns void` | `security definer` | Only if a `pending` row for the pair exists and `requested_by = p_user` (the other person asked). Accept → `accepted`; decline → delete. Anything else → `errcode = 'P0002'` |
   | `public.remove_friend(p_user uuid) returns void` | `security definer` | Deletes the pair's row in any state (unfriend, cancel or decline) |
   | `public.friend_list() returns table (user_id uuid, handle text, display_name text, status text, incoming boolean)` | `stable`, `security definer` | The caller's rows joined to `profiles`; `incoming` = pending and `requested_by` is the other person |
   | `public.set_share_rules(p_collection text, p_audience text, p_fields text[]) returns void` | `security invoker` | Deletes the caller's rules for that collection and audience, then inserts one row per field, skipping locked ones. The foreign key rejects unknown fields |

   All functions take the caller from `(select auth.uid())`; a null caller raises `errcode = '42501'`.

   Grants:
   - `revoke all on function … from public, anon;`
   - `grant execute on function … to authenticated;`
   - for every function above except `are_friends`, which S2 grants as its views need.

8. **RLS** (enable on all five tables; write policies with `(select auth.uid())`):

   | Table | Policies |
   |---|---|
   | profiles | select (authenticated): own row, `is_public`, or any friendship row with the caller in any state. Select (anon): `is_public`. Update: own row (the `CHECK` validates the handle). No insert or delete policies: the trigger and the cascade handle them |
   | friendships | select: the caller is `user_a` or `user_b`. No insert, update or delete policies: only the functions write |
   | shareable_fields | select for anon and authenticated. No writes |
   | library_share_rules | `ALL` on own rows |
   | library_settings | `ALL` on own rows |

**Don't**
- Create any `*_shared` view, `viewer_audience` or grants on base tables to anon: that's S2.
- Touch wines, trips, `trip_shares` or `share_trip`.
- Expose emails anywhere, or add a "list all profiles" function.
- Add `citext` or any other extension.
- Use `cascade` on drops (there shouldn't be any drops besides the defaults).

**Verify**
1. Local: `npx supabase migration up` (never `db reset`), then:
   - `npm run db:types`;
   - `npx tsc --noEmit`, `npm test`, `npm run test:db` and `npm run lint` all pass.
2. `tests/db/sharing.db.test.ts`. Users: `A`, `B`, `C`, plus `anon()`. It covers:
   - **Sign-up:** a new user has a private profile with a `user_` handle.
   - **Profiles:**
     - `A` can rename their own handle; an invalid handle gives `23514`.
     - `A` can't update `B`'s profile (0 rows).
     - `A` can't see `B`'s private profile until a request exists; then can.
     - `anon` sees only public profiles.
   - **Requests:**
     - `request_friend` from `A` to `B`'s handle returns `pending`.
     - `B` accepts with `respond_friend`, and both see the row as `accepted`.
     - `C` sees neither row.
     - `A` can't accept their own request (`P0002`).
     - A request to yourself gives `22023`; an unknown handle gives `P0002`.
     - Mutual requests become `accepted`.
     - `remove_friend` deletes the row.
   - **Direct writes:** an insert into `friendships` gives `42501`; an update or delete changes 0 rows.
   - **Functions:** anon calling `request_friend` gives `42501`. `friend_list` returns the right `incoming` flag on each side.
   - **Share rules:**
     - `set_share_rules('games', 'friends', ['score', 'hours', 'title'])` stores `score` and `hours`, not `title`.
     - An unknown field gives `23503`.
     - `B` can't read `A`'s rules.
   - **Default visibility:**
     - With no settings, a new game is `private`.
     - With `library_settings` set to `friends`, a new game is `friends`.
     - An explicit `public` is kept.
     - An update leaves it alone.
   - The existing 58 tests still pass.
3. Production (after the user's backup and `db push --linked`), read-only: one profile per user, all private; no friendships; row counts of the libraries unchanged.

### S2: shared views [opus] ✅ (2026-12-15)

Production: backup `2026-12-15_2224`, then `db push --linked`. Checked read-only after:
- the migration is listed on remote;
- the 3 views are not updatable, and the ACL gives `anon=r` and `authenticated=r` only;
- the 4 indexes are renamed;
- no non-private items and no public profiles exist, so the views return nothing yet. The CLI's read-only role can't run `viewer_audience` (revoked from `public`), so the views can't be queried from there;
- library counts are unchanged.

Local: `20261214020046_shared_views.sql` (main session) applied. `tests/db/shared-views.db.test.ts` (11 tests, by the `implementer`) brings `test:db` to 95, all passing; `tsc`, `npm test` (334) and lint pass. The views report `is_updatable = NO`, and anon/authenticated hold only `SELECT`. Two findings, both as designed:
- writes through a view fail with `55000` ("cannot insert into view"), raised before the privilege check, rather than `42501`;
- an owner with a public profile sees their own public items through the view, with `audience = 'public'` (rule 3 of `viewer_audience`).

**Goal:** friends and visitors can read other people's games, books and movies through views that return only the items and fields the owner shares. The base tables stay owner-only.

**[opus] because:**
- The views bypass RLS by design.
- A mistake in their filter or their grants exposes private data to anyone with the anon key.

**Survey (2026-12-14, local)**
- Supabase's default privileges give `anon` and `authenticated` **every** privilege on new relations in `public`, including `INSERT`/`UPDATE`/`DELETE`. A view owned by `postgres`, which has `rolbypassrls`, would pass writes through to the base table if it were auto-updatable. So grants are set explicitly, and the views are built so they aren't auto-updatable.
- `platforms` is readable by `anon` and `authenticated` (`platforms_read_all`), so `platform_id` is enough: the client maps it to a name as it already does.
- Step 2's partial indexes `games_shared`, `books_shared`, `movies_shared` and `trips_shared` (`(user_id) where visibility <> 'private'`) already use those names. The migration first renames them to `<t>_visible_idx`.
- In a view, table access is checked against the view's owner, but **function `EXECUTE` is checked against the caller**. So `viewer_audience` must be executable by `anon` and `authenticated`, while `are_friends`, which only `viewer_audience` calls, stays revoked.

**Decisions**
- **`public.viewer_audience(p_owner uuid, p_visibility text) returns text`**: `stable`, `security definer`, `set search_path = ''`. With `me = (select auth.uid())`, the first match wins:
  1. `p_visibility = 'private'` or null → null.
  2. `me` is not null, `me <> p_owner`, and `public.are_friends(me, p_owner)` → `'friends'`.
  3. `p_visibility = 'public'` and the owner's `profiles.is_public` → `'public'`.
  4. Otherwise → null.

  So a friend sees a public item with the (usually richer) friends field list. The owner is treated like anyone else (case 2 excludes them); they read the base tables.
- **Calling it directly through RPC** tells the caller only whether an owner's profile is public, or whether they're friends with someone. Both are already visible to them, so it doesn't need hiding.
- **Views**: `games_shared`, `books_shared`, `movies_shared`, created `with (security_barrier = true)` so a caller's filter can't run before the visibility filter. Each returns:
  - `id`, `user_id` and `audience` (`'friends'` / `'public'`);
  - every locked field as is;
  - every other field in `shareable_fields` for that scope as `case when '<field>' = any(r.fields) then t.<field> end as <field>`;
  - nothing else: no `visibility`, `extra`, `created_at`, `updated_at`, or the never-shared columns.
- **Shape**, the same for all three:
  ```sql
  create view public.games_shared with (security_barrier = true) as
  select g.id, g.user_id, a.aud as audience, g.title, g.igdb_id, g.cover_id,
         case when 'status' = any(r.fields) then g.status end as status,
         …
  from public.games g
  cross join lateral (select public.viewer_audience(g.user_id, g.visibility) as aud) a
  cross join lateral (
    select coalesce(array_agg(s.field), '{}') as fields
    from public.library_share_rules s
    where s.user_id = g.user_id and s.collection = 'games' and s.audience = a.aud
  ) r
  where a.aud is not null;
  ```
  The two laterals make it not auto-updatable.
- **Grants**, for each view:
  - `revoke all on public.<t>_shared from public, anon, authenticated;`
  - `grant select on public.<t>_shared to anon, authenticated;`
- `viewer_audience`:
  - `revoke all … from public;`
  - `grant execute … to anon, authenticated;`
- Base tables, RLS and S1 objects are unchanged.

**Files**
- `supabase/migrations/<timestamp>_shared_views.sql`: new.
- `lib/db/types.ts`: regenerated.
- `tests/db/shared-views.db.test.ts`: new.

**Don't**
- Grant anything on the base tables to `anon`, or change their policies.
- Add an `owner` / preview path to `viewer_audience`; S6 builds the preview on the client from the owner's own items and rules.
- Add views for wines, trips, trip cards or expenses.

**Verify**
1. Local `migration up`, then `db:types`. `tsc`, `npm test`, `test:db` and lint all pass.
2. `tests/db/shared-views.db.test.ts`. Users: owner `A`, friend `F` (accepted), pending `P` (request not accepted), stranger `S`, and `anon()`. A's games:
   - `gPriv` (`private`), `gFr` (`friends`) and `gPub` (`public`), each with `status`, `score`, `hours` and `review` set.

   A's rules: friends `['status', 'score', 'hours']`; public `['score']`. A's profile starts private. Cases:
   - **`gPriv`:** nobody sees it through the view: not `F`, `P`, `S` or anon.
   - **`gFr`:**
     - `F` sees it with `audience = 'friends'`, `status`, `score` and `hours` set, and `review` null.
     - `P`, `S` and anon don't see it.
   - **`gPub`, profile private:**
     - `F` sees it with friends fields.
     - `S` and anon don't see it.
   - **`gPub`, profile public:**
     - anon and `S` see it with `audience = 'public'`, `score` set, and `status`, `hours` and `review` null.
     - `F` still gets the friends fields.
   - **No rules for an audience:** after `set_share_rules('games', 'public', [])`, anon sees `gPub` with only `id`, `user_id`, `audience`, `title`, `igdb_id` and `cover_id`; everything else is null.
   - **Making it private again:** setting `is_public = false` hides `gPub` from anon at once; setting `gFr` to `private` hides it from `F`.
   - **Friendship ends:** after `remove_friend`, `F` no longer sees `gFr`.
   - **Writes through the views:**
     - insert, update and delete on `games_shared` fail (`42501` or `55000`) for anon and for `F`;
     - re-read with the service role shows the row unchanged.
   - **Base tables:** `F`, `S` and anon still get no rows selecting A's games directly.
   - **Books and movies:** one public item each, with one public field on, is seen by anon with that field and no other non-locked field. Movies check that `type` (locked) is present.
   - **Owner:** `A` doesn't see `gFr` through the view.
3. Production after backup and `db push --linked`, read-only:
   - the three views exist;
   - `anon`'s privileges on them are `SELECT` only;
   - the views return 0 rows, since nothing is shared yet.

### S3: client data layer ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session. `npm run check` 403 tests, `test:db` 102 (5 new in `tests/db/sharing-store.db.test.ts`). Done differently or added:
- `memorySharingStore.requestFriend` to someone who already asked you accepts, as the database does (main session, with a test).
- A shared item's list field the view returns as null (a hidden `tags`) reads as `[]`, like any empty list.
- The MCP's `put` changed, so the next MCP deploy carries it. Until then the deployed MCP neither reads nor sends `visibility`, which is safe.

**Goal:** everything S4–S6 read or write in the database goes through one tested module, with no UI yet:
- Items carry `visibility`.
- Saving an item never changes its visibility unless the item says so.

**Survey (2026-12-18)**
- The app (`lib/data/store.ts`) and the MCP (`backlog-tools.ts`, `put`) both write items with `fromObj` + `upsert`. `rows.ts` doesn't map `visibility` yet.
- **The trap (this corrects the earlier note here):**
  - `apply_default_visibility` is a `BEFORE INSERT` trigger. Postgres runs it for `insert … on conflict do update` *before* the conflict check, so `excluded.visibility` is whatever the trigger set.
  - So an upsert row that sends `visibility: null` replaces an existing item's visibility with the library default. Only a row that leaves the key out keeps the stored value, because PostgREST's `on conflict` updates only the columns it was sent.
  - supabase-js, given an array, sends the union of all rows' keys and fills missing ones with null. So a single batch that mixes items with and without `visibility` hits the same trap. Old export files and new items have no `visibility`.
- **MCP:**
  - `checkKeys` limits add and update fields to `collections.json`, so the MCP can't set `visibility`.
  - `update_*` merges the stored item, so after this step it re-sends the stored value.
  - Adds send none, so the trigger applies the library default, as intended.
- **`Item`** is `{ id } & Record<string, unknown>`: no type change is needed.
- **Generated types:** `friend_list` types `display_name` as `string`, but it is nullable. `request_friend` returns `string`.
- **Lint:** only the `DATA_LAYER` files in `eslint.config.mjs` may import `getSupabase`. A store factory is kept out of UI with `no-restricted-imports` `importNames`.
- **Share rules:** a library with no rules saved shows only locked fields; the `default_*` flags in `shareable_fields` are not applied by the database. That's S5's to handle (see its note), not this step's.

**Files**
- `supabase/functions/_shared/rows.ts`: the `visibility` column, plus `splitByVisibility`.
- `lib/data/store.ts`: upsert in groups.
- `supabase/functions/_shared/backlog-tools.ts`: `put` upserts in groups (only that function changes).
- `lib/sharing/store.ts`: new.
- `lib/sharing/useSharing.ts`: new, the hooks.
- `eslint.config.mjs`:
  - add `"lib/sharing/**"` to `DATA_LAYER`;
  - add `{ name: "@/lib/sharing/store", importNames: ["supabaseSharingStore", "supabaseProfileReader"], message: STORE_MSG }` to the UI boundary paths;
  - add `useSharingStore` / `useProfileReader` to `STORE_MSG`'s list of hooks.
- `tests/rows.test.ts`: new cases.
- `lib/sharing/store.test.ts`: new, the memory store.
- `tests/db/sharing-store.db.test.ts`: new, against local Supabase.
- `tests/db/helpers.ts`: only if `createUser`'s client isn't assignable to `DB` (type it as `DB` there rather than casting in the test).

**Changes**

1. **`rows.ts`**
   - In `SPECS.games`, `SPECS.books` and `SPECS.movies`, append this column (not trips: S7; not expenses: never shared):
     ```ts
     const VISIBILITY = ["private", "friends", "public"];
     const visibility = (): Col => custom(
       "visibility", ["visibility"],
       // Only a valid value is sent. Anything else leaves the key out, so the stored
       // value is kept (upsert) or the library default applies (insert).
       (v, out) => { if (typeof v === "string" && VISIBILITY.includes(v)) out.visibility = v; },
       (r) => r.visibility ?? undefined,
     );
     ```
     It never returns `BAD`, so an invalid value is dropped, not kept in `extra`. It is in `known` through `cols`, so it never lands in `extra` either.
   - Export:
     ```ts
     /**
      * Rows grouped so each upsert sends the same columns: rows that set `visibility`
      * and rows that don't. Sending null instead would let the insert trigger replace
      * a stored visibility with the library default (docs/SHARING_PLAN.md, S3).
      */
     export function splitByVisibility<T extends Row>(rows: T[]): T[][]
     ```
     It returns the non-empty groups, rows with `visibility` first, keeping order within each group.
   - Add `splitByVisibility` to the rows.ts `importNames` list in `eslint.config.mjs`: it is the stores' job.

2. **`lib/data/store.ts`** `upsert`: for each group of `splitByVisibility(rows)`, `await check(sb.from(table).upsert(asInsert(table, group), { onConflict: "user_id,id" }))`, one after the other. `memoryStore` is unchanged.

3. **`backlog-tools.ts`** `put`: the same loop over `splitByVisibility(rows)`. `memoryRows` is unchanged.

4. **`lib/sharing/store.ts`**
   ```ts
   export type Visibility = "private" | "friends" | "public";
   export type Audience = "friends" | "public";
   export type SharedCollection = "games" | "books" | "movies";
   export const SHARED_COLLECTIONS: readonly SharedCollection[] = ["games", "books", "movies"];

   export interface Profile { userId: string; handle: string; displayName: string | null; isPublic: boolean }
   export interface Friend { userId: string; handle: string; displayName: string | null; status: "pending" | "accepted"; incoming: boolean }
   export type FriendRequestResult = "pending" | "accepted" | "not_found" | "self";
   export type ProfileUpdateResult = "ok" | "taken" | "invalid";
   export interface ShareableField { field: string; locked: boolean; defaultFriends: boolean; defaultPublic: boolean }
   export interface LibrarySharing { defaultVisibility: Visibility; rules: Record<Audience, string[]> }
   export interface SharedItem { audience: Audience; item: Item }

   /** Lowercased, trimmed handle if it fits the database's CHECK, else null. */
   export function normalizeHandle(s: string): string | null   // /^[a-z0-9_]{3,20}$/

   /** The signed-in user's own sharing data. */
   export interface SharingStore {
     myProfile(): Promise<Profile>;
     /** Only the fields given change. Unique violation → "taken"; check violation or a bad handle → "invalid". */
     updateProfile(p: Partial<Pick<Profile, "handle" | "displayName" | "isPublic">>): Promise<ProfileUpdateResult>;
     friends(): Promise<Friend[]>;
     /** P0002 → "not_found", 22023 → "self"; other errors throw. */
     requestFriend(handle: string): Promise<FriendRequestResult>;
     respondFriend(userId: string, accept: boolean): Promise<void>;
     /** Unfriend, cancel or decline. */
     removeFriend(userId: string): Promise<void>;
     /** Ordered by locked first, then field name. */
     shareableFields(c: SharedCollection): Promise<ShareableField[]>;
     /** `defaultVisibility` is "private" when no library_settings row exists; rules are [] when none are saved. */
     librarySharing(c: SharedCollection): Promise<LibrarySharing>;
     setDefaultVisibility(c: SharedCollection, v: Visibility): Promise<void>;
     /** Replaces that audience's list (rpc set_share_rules; locked fields are skipped by the database). */
     setShareRules(c: SharedCollection, audience: Audience, fields: string[]): Promise<void>;
     /** Bulk change, without rewriting the items. No-op for []. */
     setVisibility(c: SharedCollection, ids: string[], v: Visibility): Promise<void>;
   }

   /** What anyone (signed in or not) can read about other people. */
   export interface ProfileReader {
     /** Null when there's no such handle or the caller may not see it (RLS). */
     profileByHandle(handle: string): Promise<Profile | null>;
     /** Items the owner shares with the caller, through `<c>_shared`. */
     sharedItems(c: SharedCollection, ownerId: string): Promise<SharedItem[]>;
   }

   export function supabaseSharingStore(sb: DB, uid: string): SharingStore
   export function supabaseProfileReader(sb: DB): ProfileReader
   export function memorySharingStore(init?: Partial<MemorySharingState>): SharingStore & { state: MemorySharingState }
   export function memoryProfileReader(init?: { profiles?: Profile[]; items?: Record<string, (SharedItem & { ownerId: string; collection: SharedCollection })[]> }): ProfileReader
   ```
   - **Queries:**
     - `myProfile`: `profiles` `.eq("user_id", uid).single()`.
     - `updateProfile`: map to `handle` / `display_name` / `is_public`, then `.update(...).eq("user_id", uid)`. Return `"invalid"` without calling when `handle` is given and `normalizeHandle` returns null.
     - `friends`: `rpc("friend_list")`, with `status` narrowed by a guard (an unknown value is `"pending"`).
     - `librarySharing`: one select on `library_settings` (`maybeSingle`) and one on `library_share_rules`, both `.eq("user_id", uid).eq("collection", c)`.
     - `setDefaultVisibility`: upsert `library_settings` `{ user_id, collection, default_visibility }` on `user_id,collection`.
     - `setVisibility`: `.from(c).update({ visibility }).eq("user_id", uid).in("id", ids)`.
   - **`sharedItems`:**
     - `.from(\`${c}_shared\`).select("*").eq("user_id", ownerId)`. `*` is fine here: the view is the allow-list.
     - Map each row with `toObj(c, row, ctx)`, where for games `ctx = { platforms: await loadPlatforms(sb) }`.
     - Then delete from the object every field whose `SPECS[c]` columns aren't all present in the row. Otherwise `bool`/`list` readers invent `owned: false` and the like for columns the view doesn't have. The view has no `extra` column, which `toObj` already handles.
     - `audience` comes from the row; it is not put on the item.
   - **`profileByHandle`:** `normalizeHandle`, then `profiles` `.eq("handle", h).maybeSingle()`. An invalid handle returns null without a call.
   - **Errors:** every Postgrest error not mapped above is thrown as is, like `check` in `lib/data/store.ts`.
   - **Memory store:** state is `{ profile, friends, people: Profile[], fields: Record<SharedCollection, ShareableField[]>, settings, rules, visibility: Record<string, Visibility> }`.
     - `requestFriend` finds a handle in `people` (`"not_found"` otherwise, `"self"` for the own handle) and adds a pending outgoing `Friend`. It is enough for S4/S5 component tests, not a model of the database.

5. **`lib/sharing/useSharing.ts`** (`"use client"`), shaped like `useStore`:
   - `useSharingStore(): SharingStore | null`, which is null when signed out or unconfigured.
   - `useProfileReader(): ProfileReader | null`, which is null only when Supabase is unconfigured; it works signed out (the anon role reads public profiles and views).

**Don't**
- Touch migrations, RLS or `lib/db/types.ts`. If a query needs a database change, stop and say so.
- Add UI, routes or Settings entries (S4–S6), or put `visibility` into `collections.json` (it would become an MCP and form field).
- Map `visibility` for trips or trip cards, or touch `trip_shares` / `share_trip`.
- Send `visibility: null` anywhere, or upsert a batch without `splitByVisibility`.
- Add `as` casts on query results beyond the existing `asInsert`; narrow with guards (as `toRole` does in `lib/trips/store.ts`).
- Change `memoryStore`'s or `memoryRows`' behaviour.

**Verify**
1. `npm run check`, and `npm run lint:baseline` stays `{}`.
2. **`tests/rows.test.ts`:**
   - `fromObj("games", { id, title, visibility: "friends" })` has `visibility: "friends"`.
   - Without it, or with `"secret"`, `fromObj` output has no `visibility` key, and `extra` has none either.
   - `toObj` reads it back, and `selectList("games")` includes `visibility`. Same for books and movies.
   - `fromObj("expenses", …)` and `fromObj("trips", …)` never have it.
   - `splitByVisibility` on `[a(v), b(), c(v)]` gives `[[a, c], [b]]`; on `[]` it gives `[]`.
3. **`lib/sharing/store.test.ts`** (memory store):
   - `normalizeHandle`: `" Nahu_1 "` gives `"nahu_1"`; `"ab"`, `"a-b"` and 21 characters give null.
   - `requestFriend` results; `updateProfile` with a bad handle gives `"invalid"`.
4. **`npm run db:start`, then `tests/db/sharing-store.db.test.ts`**, with users `A` (owner), `F` (friend) and `anon()`, all through the stores, not raw queries:
   - **Visibility survives saves:**
     - `A` saves game `g1` through `supabaseStore` with no `visibility`, and it reads back `private`.
     - `setVisibility("games", [g1], "friends")`.
     - `putOne(g1 without visibility)`: still `friends`.
     - With `setDefaultVisibility("games", "public")`, `putAll([g1 without visibility, new g2 without, g3 with "private"])` gives g1 still `friends`, g2 `public`, g3 `private`.
     - `load()` returns items with `visibility`.
   - **Profile:**
     - `updateProfile({ handle: "taken one" })` gives `"invalid"`.
     - `F`'s handle gives `"taken"`.
     - A fresh valid handle gives `"ok"`, and `myProfile` shows it.
   - **Friends:**
     - `F.requestFriend(A's handle)` returns `"pending"`, and `A.friends()` shows `F` with `incoming: true`.
     - `respondFriend(F, true)`, then both see `accepted`.
     - `requestFriend("nobody_here")` gives `"not_found"`, and the own handle gives `"self"`.
     - `removeFriend` empties both lists.
   - **Library sharing:**
     - With no settings, `librarySharing("games")` gives `{ defaultVisibility: "private", rules: { friends: [], public: [] } }`.
     - After `setShareRules("games", "friends", ["score", "title"])` and `setDefaultVisibility("games", "friends")`, it gives `friends` / `["score"]`.
     - `shareableFields("games")` lists `title` as locked and doesn't list `price`.
   - **Reader:**
     - With `A` public, `g2` public, and public rules `["score"]`, `supabaseProfileReader(anon())` finds A by handle.
     - `sharedItems("games", A.id)` returns `g2` with `audience: "public"`, its `title` and `score`, and no `owned`, `price`, `hours`, `visibility` or `extra` key.
     - Signed in as `F` (friend), friends rules apply.
     - An unknown handle gives null.
   - Clean up the users in `afterAll` (`deleteUsers`).
5. `npm run test:db`: the 95 existing tests and the new ones pass.
6. No UI changed, so no `verify` run.

### S4: Settings → Profile and friends ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session. `npm run check` 418 tests (15 new). Browser pane, on `dev:local` with two local users:
- handle, display name and public switch saved (checked in the database);
- the invalid-handle and unknown-handle messages;
- request → accept → two-click remove between the two users;
- dark and light themes, and 375px with nothing overflowing.

`verify --db home` is clean.

Done differently:
- a successful profile save patches the profile in memory instead of re-reading it;
- the handle input allows 40 characters, so the invalid message can show;
- `Cancel @handle` labels.

Found while checking, for later:
- `request_friend`'s `P0002` reaches the browser as HTTP 500 (PostgREST maps `P0xxx` other than `P0001` to 500), so an unknown handle logs a console error. The store maps the code correctly. A future migration could raise `PT404`-style codes instead.
- In development the first Settings open after signing in shows two 401s from React's double effect run; the retry succeeds.

**Goal:** from Settings, a signed-in user can:
- set their handle and display name;
- make their profile public or private;
- send friend requests by handle;
- accept or decline incoming requests;
- cancel outgoing requests;
- remove friends.

Nothing about items or libraries changes here (S5).

**Survey (2026-12-18)**
- **Settings** is one modal, `components/settings/SettingsModal.tsx`, opened from `ShellProvider` (`settingsOpen`).
  - It has an Appearance section (a `row` card) and a Libraries section (switch rows), then the admin panel and Done.
  - Building blocks: `Eyebrow`, `Switch` (`components/ui/Modal.tsx`), and `accentButton` / `secondaryButton` / `dangerButton(confirming)` (`components/ui/Pills.tsx`).
  - Text inputs use `w-full rounded-[9px] border border-wh bg-inset px-3 py-2.5 text-sm text-text` (local to `ItemModal.tsx`; `components/trips/ui.tsx` has its own `inputCls`).
- **S3 gives** `useSharingStore()` (null when signed out or unconfigured) and `memorySharingStore()` for tests.
- **Hook shape to copy:** `lib/hooks/useGoals.ts`. The loaded result is tagged with the store it belongs to, state is set only in `.then`, and a `live` flag guards unmount. (`react-hooks/set-state-in-effect` forbids setting state in the effect body.)
- **Unaffected:** `/dev/preview` has no Supabase, so `useSharingStore()` is null there and the new sections are hidden. `components/shell/shell.test.tsx` opens Settings with no Supabase either.
- **`npm run verify` only screenshots pages; it can't open the modal.** The browser check is done by the main session against local Supabase.

**Files**
- `lib/sharing/useSharing.ts`: add `useProfile` and `useFriends`.
- `components/ui/Pills.tsx`: add `export const textInput = "w-full rounded-[9px] border border-wh bg-inset px-3 py-2.5 text-sm text-text outline-none transition-colors placeholder:text-dim hover:border-wl";`. Don't change `ItemModal` or trips.
- `components/settings/ProfileSection.tsx`: new.
- `components/settings/FriendsSection.tsx`: new.
- `components/settings/SettingsModal.tsx`: render both.
- `components/settings/ProfileSection.test.tsx`, `components/settings/FriendsSection.test.tsx`: new.

**Changes**

1. **Hooks** in `lib/sharing/useSharing.ts`:
   ```ts
   export interface ProfileApi {
     /** Null until loaded (or when there's no store). */
     profile: Profile | null;
     error: string | null;
     /** Saves, and on "ok" updates `profile`. A thrown error sets `error` and returns null. */
     save(p: Partial<Pick<Profile, "handle" | "displayName" | "isPublic">>): Promise<ProfileUpdateResult | null>;
   }
   export function useProfile(store: SharingStore | null): ProfileApi

   export interface FriendsApi {
     /** Null until loaded. Order: incoming pending, accepted, outgoing pending; then handle. */
     friends: Friend[] | null;
     error: string | null;
     /** On "pending" / "accepted" the list is reloaded. A thrown error sets `error` and returns null. */
     request(handle: string): Promise<FriendRequestResult | null>;
     /** Each runs the call, then reloads the list. Errors set `error`. */
     respond(userId: string, accept: boolean): Promise<void>;
     remove(userId: string): Promise<void>;
   }
   export function useFriends(store: SharingStore | null): FriendsApi
   ```
   - **Loading:** each hook loads once per store, as `useGoals` does: an entry tagged `{ store, … }`, so a result for another store reads as not loaded.
   - **Reload after a change:** call `store.friends()` again and set it in `.then`. The list comes from the database, never patched by hand, so the `incoming` / `status` flags stay right.
   - **Error text:** `errorMessage(e)` from `@/lib/supabase`.

2. **`ProfileSection({ store }: { store: SharingStore })`**, under an `Eyebrow` "Profile". While `profile` is null, show one `row` with "Loading profile…" (`text-dim`).
   - **Handle:**
     - An input with `aria-label="Handle"`, an `@` prefix shown before it, and the current handle as its value.
     - Saved on blur or Enter, only if the normalized value differs.
     - Helper line below: "3–20 lowercase letters, numbers or _".
     - On `"invalid"`, show "Use 3–20 lowercase letters, numbers or _." in `text-neg`; on `"taken"`, show "That handle is taken." The input keeps what was typed.
     - On `"ok"`, the input shows the normalized handle.
   - **Display name:**
     - An input with `aria-label="Display name"`, placeholder "Optional", and `maxLength={50}`.
     - Saved on blur or Enter if changed. An empty value saves `null`.
   - **Public profile:**
     - A `row` with `role="switch"` and `aria-checked`, the title "Public profile", and the `Switch`.
     - Description: "Anyone can see your profile and the items you mark public. Friends always see what you share with friends."
     - Clicking saves `isPublic` at once.
     - No profile link yet: `/u/` comes in S6.
   - **Errors:** `error` shows in the same red box as `AdminUsagePanel` (`rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg`).

3. **`FriendsSection({ store }: { store: SharingStore })`**, under an `Eyebrow` "Friends".
   - **Add form:**
     - A `<form>` with an input (`aria-label="Friend's handle"`, placeholder "Their handle, e.g. maria_g") and an "Add" button (`accentButton`, disabled while the input is blank or a request is in flight).
     - Submit calls `request`. The message under the form (`role="status"`) depends on the result:

       | Result | Message | Input |
       |---|---|---|
       | `pending` | "Request sent to @<handle>." | cleared |
       | `accepted` | "You and @<handle> are now friends." | cleared |
       | `not_found` | "No one has that handle." | kept |
       | `self` | "That's your own handle." | kept |
   - **List:** one row per friend, with the display name (if any) in `font-semibold` and `@handle` in `font-mono text-dim`. The actions depend on the kind of row:

     | Row | Label | Actions |
     |---|---|---|
     | Incoming pending | "Wants to be friends" | "Accept" (`accentButton`), "Decline" (`secondaryButton`) |
     | Accepted | none | "Remove" (`dangerButton`, two-step: the first click arms it as "Remove?", the second removes; it disarms on blur) |
     | Outgoing pending | "Request sent" | "Cancel" (`secondaryButton`) |

     Accessible names include the handle (`aria-label="Accept @maria_g"` etc.), so tests and screen readers can tell the rows apart.
   - **Empty list:** "No friends yet. Add someone by their handle." in `text-dim`.
   - **Errors:** shown in the red box.

4. **`SettingsModal`**: `const sharing = useSharingStore();`. After the Appearance block and before `<Eyebrow>Libraries</Eyebrow>`, render `{sharing && <><ProfileSection store={sharing} /><FriendsSection store={sharing} /></>}`, with the same bottom spacing as the Appearance row (`mb-5`) after each section.

**Don't**
- Touch `lib/sharing/store.ts` beyond what a hook needs. If the store's API is missing something, stop and say so.
- Show emails of other people anywhere. The modal's own `// email` line is the user's own and stays.
- Add a profile link, `/u/` route, item visibility or library sharing UI (S5, S6).
- Patch the friends list locally after a change instead of reloading it.
- Set state in an effect body, or add `eslint-disable`, casts or `any`.

**Verify**
1. `npm run check` passes, and the lint baseline stays `{}`.
2. **`ProfileSection.test.tsx`** (`memorySharingStore` with `people: [taken_one]`):
   - It renders the handle.
   - Typing "Bad Handle!" and blurring shows the invalid message, and the store's profile is unchanged.
   - Typing "taken_one" shows "That handle is taken."
   - Typing " New_One " and pressing Enter saves `new_one`, and the input shows `new_one`.
   - Clearing the display name saves `null`.
   - Clicking the public switch sets `state.profile.isPublic` and `aria-checked="true"`.
   - A store whose `updateProfile` rejects shows the red error box.
3. **`FriendsSection.test.tsx`** (`memorySharingStore` with `people` and `friends` seeded with one incoming pending, one accepted and one outgoing):
   - The rows are in the order incoming, accepted, outgoing, with the right buttons.
   - Accept moves the incoming row to accepted.
   - Decline removes it.
   - Cancel removes the outgoing row.
   - Remove needs two clicks; one click and a blur leaves the friend.
   - Adding: an unknown handle gives "No one has that handle." and keeps the input; the own handle gives "That's your own handle."; a known handle gives "Request sent to @…", clears the input and adds an outgoing row; a handle with an incoming request gives "…are now friends".
   - The empty list shows the empty text.
4. **Main session, browser pane:**
   - Run `npm run dev:local` with two local users, then open Settings and check the sections in dark and light, desktop and mobile.
   - Run a request → accept → remove round trip between the two users, and confirm there are no console errors.
   - Run `npm run verify -- --db` (home) to check nothing else broke.

### S5: library sharing and item visibility ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session. `npm run check` 433 tests, `test:db` 103, lint baseline `{}`.
- **Choices the plan left open:**
  - The first-share rule runs only for Friends / Public, not for "Only me" (choosing private shares nothing).
  - The bulk confirm for "Only me" reads "Make all N items private?".
  - `VisibilityPicker` has a `hint` prop, which the dialog uses.
- **Fixed in review:**
  - `setVisibility` sent every id in one `in (…)` list, which can pass PostgREST's URL limit on a big library. It now sends batches of 150 (db test with 320 ids).
  - `saveRules` swallowed its error, so a failed first save still let items become visible with no rules. It now returns false, and the dialog stops there (component test).
  - The dialog's title used `cfg.brand` ("Backlog") instead of the library label ("Games").
  - "Always shown" listed `cover_id` / `igdb_id`. It now lists only fields the form has a label for.
- **Browser** (local, `dev:local`, two test users, made friends directly in the database):
  - The owner saved the suggested rules, bulk-made 3 games Friends, then set one to Public in the item form. The database shows `friends` / `public` / `friends`.
  - The friend reads all 3 through `games_shared` with the friends fields. Anon reads none, since the profile is private.
  - Checked in light and dark, desktop and 375px: nothing overflows.
  - `verify --db games books movies` OK.

**Goal:** in games, books and movies the owner can:
- choose which fields friends and visitors see;
- choose the visibility of new items;
- set one item's visibility in its form;
- change the visibility of every item in the library at once.

The first share never looks empty.

**Survey (2026-12-18)**
- **No multi-select exists** in the library (table, months and roulette). So "bulk" here means *every item in this library*, from the sharing dialog. Selecting rows is a separate feature, not this step.
- **The item form:**
  - `ItemModal` is generated from `cfg.modal.groups` (`collections.json`). Adding `visibility` there would also make it an MCP field (S3's Don't), so the form gets a hand-written control instead.
  - It saves `itemFromDraft(cfg, draft)`, which **keeps only form fields**. So today an edit drops `visibility` from the item in memory. The database keeps the stored value, because S3 leaves a missing key out, but the UI would show it wrong until a reload.
  - `draftFromItem` spreads the whole item, so the draft does carry `visibility`.
- **Collection state:**
  - `collectionActions` (`lib/data/collection-actions.ts`) writes optimistically: dispatch, then `write(op)`. On failure, `write` shows a sync error and refreshes.
  - `collection-state` has `replace` and `upsert`.
- **The ⋯ menu:**
  - `CollectionHeader` builds the ⋯ menu from `MenuEntry[]` (Export, Import, Settings on mobile, Sign out).
  - Its dialogs render beside the header, because of the header's backdrop filter.
- **Field names:** `shareable_fields.field` holds column names (`release_date`, `platform_id`). The form's labels are on `ModalField.key` (`releaseDate`, `platform`). `SPECS[c].cols` maps one to the other, but `SPECS` is the stores' business (lint), so the store does the mapping.
- **Rules:** a library with no saved rules shows only locked fields (S3 survey), and an empty list can't be told apart from "never saved".
- **Preview:** `/dev/preview` has no Supabase, so `useSharingStore()` is null there and the sharing dialog's menu entry is hidden. The item form's control doesn't need the store, so it shows in the preview too.

**Files**
- `lib/sharing/store.ts`: `ShareableField` gains `key`.
- `lib/sharing/useSharing.ts`: `useLibrarySharing`.
- `lib/collection/draft.ts`: `itemFromDraft` keeps `visibility`.
- `lib/data/collection-actions.ts`: `setVisibility`.
- `components/collection/sharing/VisibilityPicker.tsx`: new.
- `components/collection/sharing/LibrarySharingDialog.tsx`: new.
- `components/collection/ItemModal.tsx`: render the picker.
- `components/collection/CollectionHeader.tsx`: a "Sharing" menu entry and the dialog.
- Tests:
  - `lib/collection/draft.test.ts`;
  - `lib/data/data.test.ts` (or the file that tests `collectionActions`);
  - `lib/sharing/store.test.ts`;
  - `components/collection/sharing/LibrarySharingDialog.test.tsx` (new);
  - `components/collection/sharing/VisibilityPicker.test.tsx` (new);
  - `tests/db/sharing-store.db.test.ts` (the `key` mapping).

**Changes**

1. **`ShareableField.key`** (`lib/sharing/store.ts`):
   - Add `key: string`, the item field name: the `f` of the `SPECS[c].cols` entry whose `cols` includes `field`. If none matches, it falls back to `field` itself.
   - `supabaseSharingStore.shareableFields` fills it in. `memorySharingStore` takes the fields as given (tests set `key`).
   - Export `SHARING_VISIBILITY_LABELS: Record<Visibility, string> = { private: "Only me", friends: "Friends", public: "Public" }` for the UI.

2. **`itemFromDraft` keeps visibility** (`lib/collection/draft.ts`): after the field loop, `if (d.visibility === "private" || d.visibility === "friends" || d.visibility === "public") out.visibility = d.visibility;`.
   - Nothing else changes. A new item's draft has no `visibility` unless the picker set one.

3. **`collectionActions.setVisibility`** (`lib/data/collection-actions.ts`):
   ```ts
   /** Optimistic: sets `visibility` on those items in memory, then runs `save` (the sharing store's bulk update). */
   setVisibility(ids: string[], visibility: string, save: () => Promise<void>): Promise<void>
   ```
   - It dispatches `replace`, with the matching items copied with the new `visibility`, then calls `write(save)`.
   - It takes the save as a function, so `collection-actions.ts` doesn't import the sharing store.

4. **`useLibrarySharing(store: SharingStore | null, c: SharedCollection | null)`** (`lib/sharing/useSharing.ts`). It loads `shareableFields(c)`, `librarySharing(c)` and `myProfile()` together, in the same pattern as S4's hooks: tagged with `{ store, c }`, state set only in `.then`.
   ```ts
   export interface LibrarySharingApi {
     /** Null until loaded. */
     fields: ShareableField[] | null;
     sharing: LibrarySharing | null;
     profile: Profile | null;
     /** True when neither audience has any rule saved: the dialog shows the suggested fields. */
     unsaved: boolean;
     error: string | null;
     setDefaultVisibility(v: Visibility): Promise<void>;
     /** Saves both audiences' lists (two setShareRules calls), then reloads `sharing`. */
     saveRules(rules: Record<Audience, string[]>): Promise<void>;
   }
   ```
   Errors from the calls go to `error` (`errorMessage`) and aren't rethrown.

5. **`VisibilityPicker({ value, onChange, disabled? })`**:
   - Three buttons in a `role="radiogroup"` with `aria-label="Who can see this"`, labelled from `SHARING_VISIBILITY_LABELS`, with `aria-checked` on each. Same look as the Settings theme toggle (`aria-pressed` styles become `aria-checked`).
   - `value: Visibility | undefined`. When it's undefined, nothing is checked and the line under it reads "Uses the library default."
   - Under the picker, in `text-dim text-[11.5px]`: "What friends and visitors see is set in ⋯ → Sharing."

6. **`ItemModal`**:
   - For `cfg.key` in `SHARED_COLLECTIONS` only, render a labelled block "Visible to" with the `VisibilityPicker` after the last form group, before the footer, in both docked and dialog layouts.
   - `value` is `draft.visibility` when it is valid, else undefined. `onChange` sets `draft.visibility`, through the form's existing setter, so the unsaved-changes check sees it.
   - Expenses never show it.

7. **`LibrarySharingDialog({ store, onClose })`**, a `Modal` with the label "Sharing". It reads `cfg`, `collection`, `items` and `actions` from `useCollectionCtx()`. Sections, top to bottom:
   - **Profile notice:**
     - If `profile.isPublic` is false: "Your profile is private: only friends see your shared items, even ones marked Public." with a button "Open Settings" that calls `useShell().openSettings`. (Settings opens over the dialog; closing the dialog first is fine.)
     - If public: "Your profile is public." in `text-dim`.
   - **"New items":** a `VisibilityPicker` bound to `sharing.defaultVisibility`, saved on change with `setDefaultVisibility`. The helper line is replaced by "Applies to items you add from now on, here and from the MCP."
   - **"What they see":**
     - A two-column checkbox grid, Friends and Public, one row per non-locked field.
     - Each label is the form's label for `field.key` (`cfg.modal.groups` → `ModalField.label`), falling back to `key`.
     - Above it: "Always shown: Title, Cover…", from the locked fields' labels.
     - **Initial checks:** if `unsaved`, use `defaultFriends` / `defaultPublic`, with the note "Suggested. Not saved yet: friends and visitors see only the title until you save." Otherwise use `sharing.rules`.
     - A "Save" button (`accentButton`) is enabled when the checks differ from what's saved, or always while `unsaved`. It calls `saveRules` and shows "Saved." (`role="status"`).
     - Ticking Public doesn't tick Friends (the database already shows a friend the friends list).
   - **"All items":**
     - Counts by visibility over `items`, e.g. "283 items: 270 only me · 10 friends · 3 public".
     - Three buttons, one per visibility, each opening an inline confirm: "Make all 283 items visible to Friends?" with Confirm / Cancel.
     - Confirm calls `actions.setVisibility(allIds, v, () => store.setVisibility(c, allIds, v))`.
     - Items with no `visibility` in memory (not yet reloaded) count as "only me".
   - **First share is never empty:** before `setDefaultVisibility(v)` or a bulk change to `friends` / `public`, if `unsaved`, it first calls `saveRules` with the checks shown. The "What they see" note then says "Saved."
   - **Loading and errors:** while `fields`, `sharing` or `profile` is null, show "Loading sharing…". Errors go in the red box (S4's style).

8. **`CollectionHeader`**:
   - `const sharing = useSharingStore();`.
   - When `sharing` and `SHARED_COLLECTIONS.includes(collection)`, add `{ label: "Sharing", title: "Who sees this library", disabled: !ready, onSelect: () => setSharingOpen(true) }` to the menu before Export.
   - Render `{sharingOpen && <LibrarySharingDialog store={sharing} onClose={() => setSharingOpen(false)} />}` beside the import dialog.

**Don't**
- Add `visibility` to `collections.json`, `cfg.modal.groups` or the MCP tools.
- Add multi-select to the table or any view.
- Change migrations, RLS or `lib/db/types.ts`. If the store's API can't do something, stop and say so.
- Show a sharing UI for expenses or trips.
- Rewrite items to change visibility (no `putAll` for it): bulk changes go through `store.setVisibility`.
- Set state in an effect body, or add `eslint-disable`, casts or `any`.

**Verify**
1. `npm run check` passes, and the lint baseline stays `{}`. `npm run test:db` passes.
2. **Unit tests:**
   - `itemFromDraft` keeps a valid `visibility`, drops an invalid one, and adds none to a fresh draft.
   - `collectionActions.setVisibility` patches only the given ids in state and calls `save`. A rejecting `save` sets `syncError` and refreshes.
   - The memory store returns `key`.
3. **`tests/db/sharing-store.db.test.ts`:** `shareableFields("games")` maps `release_date` to `releaseDate` and `platform_id` to `platform`, and `title` to `title`.
4. **`VisibilityPicker.test.tsx`:**
   - With no value nothing is checked and the default line shows.
   - Clicking Friends calls `onChange("friends")`.
5. **`LibrarySharingDialog.test.tsx`** (a `memorySharingStore` with games fields: locked `title`; `score` with both defaults; `hours` with friends only; a collection context with 3 items and a spy `actions.setVisibility`):
   - Unsaved: `score` is checked in both columns and `hours` only under Friends, and the "Not saved yet" note shows.
   - Saving stores `{ friends: ["hours", "score"], public: ["score"] }` (any order) in the memory state.
   - Setting "New items" to Friends while unsaved saves the suggested rules first, then the default.
   - A private profile shows the notice; a public one doesn't.
   - Bulk to Public asks to confirm and then calls `actions.setVisibility` with all 3 ids. Cancel calls nothing.
6. **`ItemModal`** (in the existing collection tests, or a new file):
   - Editing a games item shows "Visible to", and picking Friends then saving puts `visibility: "friends"` in the saved item.
   - Expenses show no picker.
7. **Main session, browser:**
   - Preview: the picker in the item form, in dark and light, desktop and mobile.
   - `npm run dev:local` with two local users: the owner opens ⋯ → Sharing, saves rules, makes an item Friends, and the friend sees it through the store (until S6's page exists, check it with the reader in a db test or the console).
   - `npm run verify -- --db games books movies`.

### S6: profile page ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session. `npm run check` 447 tests, `test:db` 103, lint baseline `{}`.
- **Choices the plan left open:**
  - `useSharedProfile` takes a `reloadKey`; reloading keeps the old data instead of flashing "loading".
  - The palette is applied by a small `<Theme>` component, so a page with nothing shared gets none.
  - Tab labels come from `LIBRARIES`.
- **Fixed in review:** the `?c=profile` preview built items with an `as Item` cast. It now copies fields into an `Item` (`pick`).
- **Browser:**
  - `verify -- profile` passed on desktop and `--mobile` (dark).
  - On `dev:local` with S5's users (owner's profile made public), the owner's preview as Friend showed 3 games with status, hours and score; as Visitor, only the public Celeste with status and score.
  - Signed out, the real page matched the Visitor preview exactly. The friend's view matched the Friend preview, with a "Friends" badge.
  - An unknown handle shows "No profile here". The only console error came from signing out with a session ended by a password reset, not from the page.

**Goal:** `/u/?h=<handle>` shows someone's shared games, books and movies, read-only:
- A visitor (signed out, or not a friend) sees what the owner made public.
- A friend sees what's shared with friends.
- The owner sees their own page as a friend or as a visitor would ("Preview as").

**Depends on S5** (`ShareableField.key`). Start it after S5 is committed.

**Survey (2026-12-18)**
- **Routes:**
  - Every page except `/oauth/consent` is wrapped in `AuthGate`. `/u/` must not be, so visitors can open it.
  - `ShellProvider` works signed out: `libraryFromPath("/u/")` is null, and it renders no chrome of its own.
  - `TopBar` assumes a signed-in user: it shows their email and a Sign out button.
- **`useSearchParam`** follows full loads and back/forward only. So links to a profile are plain `<a href={withBase(…)}>`, not `next/link`, and opening another profile from the page reloads it.
- **The reader:**
  - `profileByHandle` returns null both for a missing handle and for a private profile the viewer may not read (RLS). The page shows one message for both, so a handle's existence doesn't leak.
  - The views return every column, null for a field that isn't shared. `toObj` leaves null columns out of the item, though a few readers turn null into an empty value (tags → `[]`). So in an item, "not shared" and "empty" look the same. The page therefore decides which columns to show from the data: a column is shown only if at least one item has a non-empty value for it.
- **The owner and the views:** `viewer_audience` never gives the owner `friends` (S2 rule 2 excludes them). They'd see only their public items, labelled `public`, and only when their profile is public. So the owner's preview is built in the browser from their own items (`CollectionStore.load()`) and their rules (`librarySharing` + `shareableFields`), the way S2's Don't planned.
- **Rendering helpers:**
  - `ItemTable` is bound to `CollectionContext`, which brings editing, the dock and sharing cards, so the page doesn't use it.
  - The pure helpers in `lib/collection/library.ts` (`cellValue`, `detailRows`, `reviewOf`, `statusMeta`) work on any item.
  - `cellValue` on a `status` column with no value falls back to the default status ("Backlog"). That would invent a status for a hidden field, so the page doesn't call it for a column it doesn't show, and renders an empty cell for an item with no value.
- **Covers aren't rendered anywhere** in the app yet. `cover_id` stays unused here too.
- **`/dev/preview`** takes `?c=`. A `?c=profile` case can feed the page a `memoryProfileReader`.

**Files**
- `app/u/page.tsx`: new, metadata title "Profile · Backlog".
- `lib/sharing/preview.ts` + `preview.test.ts`: new, pure.
- `lib/sharing/useSharing.ts`: `useSharedProfile`, `useOwnPreview`.
- `components/profile/ProfilePage.tsx`: new (the route body, its header, states).
- `components/profile/SharedLibrary.tsx`: new (one collection's read-only list).
- `components/profile/ProfilePage.test.tsx`: new.
- `components/settings/ProfileSection.tsx`: a "View profile" link.
- `components/settings/FriendsSection.tsx`: accepted friends' handles become links.
- Tests for both Settings sections, extended.
- `app/dev/preview/page.dev.tsx`: `?c=profile`.
- `scripts/verify.mjs`: `profile` in `PREVIEW_PAGES`.

**Changes**

1. **`lib/sharing/preview.ts`** (no React, no Supabase):
   ```ts
   /** What `audience` would see of the owner's own items, built like the `*_shared` views. */
   export function previewShared(
     items: Item[],
     fields: ShareableField[],
     sharing: LibrarySharing,
     audience: Audience,
     profilePublic: boolean,
   ): SharedItem[]
   ```
   - **Visibility:** an item's `visibility`, when it isn't one of the three values, counts as `private`.
     - For `friends`, keep items that are `friends` or `public`.
     - For `public`, keep `public` items, and only if `profilePublic`. Otherwise return `[]`.
   - **Fields:** each kept item becomes `{ audience, item }`. The item holds `id`, the `key` of every locked field, and the `key` of every field in `sharing.rules[audience]`, looked up through `fields` (a rule field with no entry in `fields` is skipped). It holds no other key.
   - **Order:** the input order.

2. **Hooks** (`lib/sharing/useSharing.ts`), in the S4 pattern: results tagged with their inputs, state set only in `.then`, a `live` flag, no setState in an effect body.
   ```ts
   export type SharedProfileState =
     | { status: "loading" }
     | { status: "missing" } // no such handle, or not visible to this viewer
     | { status: "error"; error: string }
     | { status: "ready"; profile: Profile; items: Record<SharedCollection, SharedItem[]> };

   /** `viewerId` is part of the key: signing in or out changes what the views return. */
   export function useSharedProfile(reader: ProfileReader | null, handle: string | null, viewerId: string | null): SharedProfileState
   ```
   - It loads `profileByHandle(handle)`. On null it returns `missing`. Otherwise it loads `sharedItems(c, profile.userId)` for the three collections together.
   - A null `reader` or `handle` gives `missing`, and an invalid handle (`normalizeHandle` null) too, without calling the reader.
   ```ts
   export interface OwnPreviewApi {
     /** Null until loaded. */
     data: Record<SharedCollection, { items: Item[]; fields: ShareableField[]; sharing: LibrarySharing }> | null;
     error: string | null;
   }
   /** The owner's own items and rules, for `previewShared`. Loads nothing while `active` is false. */
   export function useOwnPreview(store: SharingStore | null, items: Record<SharedCollection, CollectionStore | null>, active: boolean): OwnPreviewApi
   ```
   - For each collection it loads `items[c].load()`, `store.shareableFields(c)` and `store.librarySharing(c)`, all together. A missing store gives `error`.

3. **`app/u/page.tsx`**: a server file with `metadata` and `<ProfileRoute />`. Not wrapped in `AuthGate`.

4. **`ProfileRoute` / `ProfilePage`** (`components/profile/ProfilePage.tsx`):
   - `ProfileRoute` reads `useSearchParam("h")`, `useAuth()`, `useProfileReader()`, `useSharingStore()` and `useStore` for the three collections, then renders `ProfilePage`. Nothing renders while the handle is `undefined` or auth is `loading`, so the first query already knows the viewer.
   - `ProfilePage({ handle, reader, viewerId, sharing, stores })` holds the UI, so tests and the preview pass memory stores.
   - **Header:**
     - Signed in: `TopBar` with kicker `// profile`.
     - Signed out: the brand ("Backlog", linking to `withBase("/")`) on the left and a "Sign in" link to `withBase("/")` on the right, in `TopBar`'s spacing. Don't change `TopBar`.
   - **Profile block:** display name (or `@handle` when there's none) as the heading, `@handle` under it in mono, and one line on what the viewer sees:
     - "Shared with friends" when any item came with `audience: "friends"`;
     - "Public profile" otherwise.
   - **Friend button** (signed in, not the owner). It uses `useFriends(sharing)` and finds the owner by `userId`:
     - no entry: "Add friend" → `request(handle)`;
     - outgoing pending: "Request sent" (disabled);
     - incoming pending: "Accept" → `respond(userId, true)`;
     - accepted: "Friends" (disabled, as a badge).
     - After a change, reload the page's data (bump a key passed into `useSharedProfile`'s tag), since being friends changes what the views return.
   - **Owner** (`viewerId === profile.userId`):
     - A segmented control "Preview as": Friend / Visitor, Friend first, in the Settings theme toggle's style (`aria-pressed`).
     - The items come from `previewShared` over `useOwnPreview(…, true)`, not from the reader.
     - Visitor with a private profile: "Your profile is private, so visitors see nothing. Make it public in Settings." with an "Open Settings" button (`useShell().openSettings`).
     - A "Copy link" button copies `location.origin + withBase("/u/?h=" + handle)`, then reads "Copied" for 2 s.
   - **Collections:**
     - Tabs Games / Books / Movies with counts (`role="tablist"`). A collection with 0 items gets no tab. The first one with items is selected, and `useCollectionTheme(selected)` applies its palette.
     - With no items at all: "Nothing shared yet."
   - **States:**
     - `missing`: "No profile here. It may not exist, or it isn't shared with you." Plus a link home.
     - `error`: the red box (S4's style).
     - `loading`: the `AuthGate` loading line's look.
     - Supabase unconfigured (`reader` null): "Profiles need Supabase." in a muted line.

5. **`SharedLibrary({ collection, items })`** (`components/profile/SharedLibrary.tsx`):
   - `cfg = COLLECTIONS[collection]`.
   - **Columns:** `cfg.table.columns` minus every column whose `key` (and `of`, for `pair`) is empty in all items. Empty means `isEmpty` from `lib/collection/format.ts`, plus an empty array for tags. The primary column always stays. On mobile, `hideMobile` columns are dropped too (`useIsMobile`).
   - **Rows:**
     - Sorted by `cfg.defaultSort` when every item has a value for its key, else by title A–Z (`localeCompare`).
     - A cell whose value is empty renders empty. Otherwise it renders `cellValue(cfg, col, item)`, drawn like `ItemTable` draws each `Cell` kind: the title in the text colour, tags as small chips, status as a dot plus label, values in their colour. Keep the markup simple: a CSS grid using the columns' `width` / `mobileWidth`.
   - **Expanding a row** (button row, `aria-expanded`) shows:
     - `detailRows(cfg, item)` without rows whose field is empty in that item;
     - `reviewOf(cfg, item)` when present.

     No links, no edit, share or delete controls.
   - **Filter:** a title search box (the `textInput` style), shown only when there are more than 12 items.

6. **Entry points:**
   - `ProfileSection`: under the handle, a link "View profile" → `withBase("/u/?h=" + profile.handle)` (plain `<a>`), shown once the profile has loaded.
   - `FriendsSection`: on accepted rows, the `@handle` is a link to that friend's profile. Pending rows stay plain text.

7. **Preview** (`app/dev/preview/page.dev.tsx`), `?c=profile`:
   - A `memoryProfileReader` with one public profile `preview_friend` ("Preview Friend") and items for the three collections, made from each collection's starter seed (the same one `?c=games` uses), with a few fields per item.
   - Render `ProfilePage` with `handle` from `?h=` (default `preview_friend`), `viewerId` null, `sharing` null.
   - `scripts/verify.mjs`: add `profile: "/dev/preview/?c=profile"` to `PREVIEW_PAGES`.

**Don't**
- Wrap `/u/` in `AuthGate`, or add a dynamic route (`/u/[handle]`): the export is static.
- Use `next/link` for profile links (see the survey).
- Reuse `ItemTable` or `CollectionContext`, or show edit, share, FAB, import or export controls.
- Read the base tables for anyone but the owner, or call the views for the owner's preview.
- Show anything for expenses or trips.
- Change migrations, RLS, `rows.ts`, `lib/db/types.ts` or `TopBar`.
- Set state in an effect body, or add `eslint-disable`, casts or `any`.

**Verify**
1. `npm run check` passes and the lint baseline stays `{}`.
2. **`lib/sharing/preview.test.ts`** (games fields: locked `title` with key `title`; `score`; `hours`; `release_date` with key `releaseDate`. Rules: friends `["score", "hours", "release_date"]`, public `["score"]`. Items: one each of `private`, `friends`, `public`, and one with no `visibility`):
   - `friends`: the friends and public items, each with exactly `id`, `title`, `score`, `hours`, `releaseDate`.
   - `public` with `profilePublic`: only the public item, with exactly `id`, `title`, `score`.
   - `public` with a private profile: `[]`.
   - The item with no `visibility` never appears.
   - A rule field missing from `fields` is skipped.
3. **`ProfilePage.test.tsx`** (`memoryProfileReader`, `memorySharingStore`, memory collection stores):
   - An unknown handle and an invalid one both show "No profile here".
   - A visitor sees the tabs only for collections with items, with counts, and no friend button.
   - A column is hidden when no item has a value for it. Status is absent when the items have none, and no "Backlog" label appears.
   - Expanding a row shows the review when the item has one.
   - Signed in, not friends: "Add friend" sends the request, then reads "Request sent".
   - The owner sees "Preview as". Friend shows friends-visible items. Visitor with a private profile shows the notice and no items.
   - More than 12 items shows the search box, and typing filters by title.
4. **Settings tests:** "View profile" has `href` `/GamingBacklog/u/?h=<handle>`. An accepted friend's handle is a link, and a pending one isn't.
5. **Main session, browser:**
   - `npm run verify -- profile` (preview), dark and light, desktop and `--mobile`.
   - `npm run dev:local` with two local users:
     - the owner shares a few items (S5's dialog), makes the profile public, opens "View profile", and switches the preview;
     - the friend opens the owner's page from Friends and sees the friends fields;
     - signed out, the same URL shows only public items, or "No profile here" once the profile is private again.
   - `npm run verify -- --db --path "/u/?h=<verify user's handle>"`.

### S7: trips

**Goal:** the owner of a trip can show it to friends or the public, per trip:
- choose which trip and card fields each audience sees;
- choose how precise the dates are;
- hide card types (lodging by default).

Visitors read it on the profile page. Co-editors (`trip_shares`) keep full access through the base tables; nothing changes for them.

It's split in four, because the database part is [opus] and the rest is the same shape as S3–S6:

| Step | What | Who |
|---|---|---|
| S7a | Database: seed fields, rule and settings tables, owner-only visibility, `trips_shared` / `trip_cards_shared`, tests | [opus] |
| S7b | Client data layer: map trip `visibility`, trip sharing in `lib/sharing/store.ts`, `ProfileReader.sharedTrips` | implementer |
| S7c | UI: "Visible to" and per-trip sharing in the Trip Planner's share dialog | implementer |
| S7d | UI: a Trips tab on the profile page (S6), read-only, no map | implementer |

S7a is expanded below. S7b–d are expanded just before each is done; their notes are at the end.

**S7a ✅ (2026-12-18, local only).** Done by the main session. Migration `20261219020642_trip_sharing.sql`; `tests/db/trip-sharing.db.test.ts` has 19 cases. `npm run check` 447 tests, `test:db` 122, lint baseline `{}`.
- **Beyond the plan:**
  - Locked rows get both defaults (`default_friends` / `default_public` true), as the S1 seed does.
  - A check that every seeded trip field is a real column, as in S1.
  - The new tables get `revoke all … from public, anon, authenticated` before the four grants, because Supabase's default privileges also give `authenticated` TRUNCATE, TRIGGER and REFERENCES.
  - `trips_keep_owner` now sets `search_path = ''`.
  - Extra tests: a stored `day_count` wins over the date range; hidden types never drop an untyped card; public settings don't leak into the friends view; anon is denied the new tables and the function.
- **Checked:** both views report `is_updatable = NO`; dropping the visibility guard from `trips_keep_owner` makes the editor test fail.
- **Production (2026-12-19):** backup `2026-12-19_1006`, then `db push --linked`. Read-only checks: the migration is listed; 17 trip / card `shareable_fields` rows; both views return `[]` to anon (the one trip is private); anon gets `42501` on `trip_share_rules` / `trip_share_settings`. Write grants on the views weren't re-checked on production (the anon OpenAPI listing hides them); they come from the same SQL as the local `is_updatable = NO` and db-test results.

**Survey (2026-12-18, local)**
- **`trips`:**
  - Columns: `id`, `owner_id`, `added_by`, `name` (not null), `subtitle`, `start_date`, `end_date`, `day_count`, `budget`, `currency`, `cover`, `companions` (jsonb, display initials of the people going), `visibility` (not null, default `'private'`), `extra`, timestamps.
  - New trips have no default-visibility trigger; that's right, since there's no per-library default for trips.
  - `trips_keep_owner` (BEFORE UPDATE) forces `new.owner_id := old.owner_id`.
- **`trip_cards`:** `trip_id` (FK, cascade), `title`, `type`, `status`, `priority`, `tags`, `price`, `region`, `country`, `notes`, `source`, `start_time`, `duration`, `day`, `sort_order`, `lat` / `lng`, `added_by`, `extra`. No `visibility`: a card follows its trip.
- **RLS:**
  - `trips_update` lets an **editor** update any column, including `visibility`. Sharing must be the owner's call, so S7a guards it.
  - `can_read_trip`, `can_edit_trip` and `is_trip_owner` are `security definer` helpers.
  - `trip_shares.role` is `editor` or `viewer`.
- **Indexes:** `trips_visible_idx` (`owner_id where visibility <> 'private'`, renamed in S2) and `trip_cards_trip_order` (`trip_id, sort_order`) already cover the views.
- **`shareable_fields`** has games (12), books (15) and movies (20). There are no trip rows yet.
- **Card types** (`lib/trips/model.ts` `TYPES`): place, food, activity, lodging, transport, watch, research, todo, important.
- **The S3 upsert trap applies to trips too** (S7b):
  - `trips.visibility` keeps its column default.
  - So a batch upsert where some rows carry `visibility` and others don't makes supabase-js send the missing ones as `DEFAULT`, and `on conflict` resets them to `'private'`.
  - The trips store must use `splitByVisibility` once `rows.ts` maps it.
- **The MCP** only writes `trip_cards`, never `trips`, so it doesn't need changes.
- **Location is two columns.** A rule names one field, so `lat` stands for both `lat` and `lng`. S5's `key` mapping already turns `lat` into the card's `loc` (its `SPECS` entry has `cols: ["lat", "lng"]`).

**Decisions**
- **Never listed** (so never shareable):
  - trips: `budget`, `currency`, `companions` (other people's initials), `extra`;
  - cards: `price`, `added_by`, `extra`.
  - Money stays private, as in games.
- **Dates aren't rules.** `start_date`, `end_date` and `day_count` aren't in `shareable_fields`; `trip_share_settings.date_mode` decides them:
  - `exact`: the dates as stored, plus `day_count` (stored, else `end − start + 1`).
  - `month`: both dates truncated to the first of their month, plus `day_count`.
  - `duration`: no dates, only `day_count`.
  - `hidden` (the default, and what a trip with no settings row gets): none of the three.

  The views return `date_mode`, so the page can write "May 2027" instead of "May 1, 2027".
- **Cards hidden by type:** `hidden_card_types` (default `{lodging}`, also used when there's no settings row). A card with a null `type` is never hidden by it (so `null = any(…)` can't drop it).
- **`sort_order` is locked**: it's only order, and the page needs it.
- **Only the owner shares.**
  - Rules and settings rows are owner-only (RLS through `is_trip_owner`). Co-editors can't read or write them.
  - `trips_keep_owner` also keeps `visibility` when the updater isn't the owner, silently, the way it keeps `owner_id`. That way an editor's save that carries a stale `visibility` doesn't fail. When `auth.uid()` is null (service role, migrations), it changes nothing.
- **No triggers for defaults:** a trip starts `private`, and the dialog (S7c) suggests rules and settings before the first share, as S5 does.

**Files**
- `supabase/migrations/<timestamp>_trip_sharing.sql`: new.
- `lib/db/types.ts`: regenerated.
- `tests/db/trip-sharing.db.test.ts`: new.

**Changes** (`<timestamp>_trip_sharing.sql`)

1. **Seed `shareable_fields`** (`scope, field, locked, default_friends, default_public`):

   | scope | field | locked | friends | public |
   |---|---|---|---|---|
   | trips | name | ✓ | | |
   | trips | subtitle | | ✓ | ✓ |
   | trips | cover | | ✓ | ✓ |
   | trip_cards | title | ✓ | | |
   | trip_cards | type | ✓ | | |
   | trip_cards | sort_order | ✓ | | |
   | trip_cards | status | | ✓ | |
   | trip_cards | priority | | ✓ | |
   | trip_cards | tags | | ✓ | ✓ |
   | trip_cards | region | | ✓ | ✓ |
   | trip_cards | country | | ✓ | ✓ |
   | trip_cards | lat (the location: `lat` and `lng`) | | ✓ | |
   | trip_cards | notes | | | |
   | trip_cards | source | | ✓ | |
   | trip_cards | start_time | | ✓ | |
   | trip_cards | duration | | ✓ | ✓ |
   | trip_cards | day | | ✓ | ✓ |

2. **Tables:**
   ```sql
   create table public.trip_share_rules (
     trip_id  text not null references public.trips on delete cascade,
     audience text not null check (audience in ('friends', 'public')),
     scope    text not null check (scope in ('trips', 'trip_cards')),
     field    text not null,
     primary key (trip_id, audience, scope, field),
     foreign key (scope, field) references public.shareable_fields (scope, field)
   );

   create table public.trip_share_settings (
     trip_id           text not null references public.trips on delete cascade,
     audience          text not null check (audience in ('friends', 'public')),
     date_mode         text not null default 'hidden' check (date_mode in ('exact', 'month', 'duration', 'hidden')),
     hidden_card_types text[] not null default '{lodging}',
     primary key (trip_id, audience)
   );
   ```
   For each table:
   - `alter table … enable row level security;`
   - one policy, `owner`, `for all to authenticated using (public.is_trip_owner(trip_id)) with check (public.is_trip_owner(trip_id))`;
   - `revoke all … from anon;`
   - `grant select, insert, update, delete … to authenticated;`

3. **`public.set_trip_share_rules(p_trip text, p_audience text, p_scope text, p_fields text[]) returns void`**:
   - `plpgsql`, security invoker, `set search_path = ''`. It's `set_share_rules` (S1) for one trip.
   - It raises `42501` unless `public.is_trip_owner(p_trip)`.
   - It deletes that trip's rows for `(p_audience, p_scope)`, then inserts `distinct` fields that aren't locked. Unknown fields hit the foreign key (`23503`).
   - Grants: `revoke all … from public, anon; grant execute … to authenticated;`.

   Settings need no function: the client upserts `trip_share_settings` under RLS.

4. **Owner-only visibility.** Replace `public.trips_keep_owner()`:
   ```sql
   create or replace function public.trips_keep_owner() returns trigger
   language plpgsql set search_path = '' as $$
   begin
     new.owner_id := old.owner_id;
     -- Sharing is the owner's call: an editor's save keeps the trip's visibility.
     if (select auth.uid()) is not null and (select auth.uid()) <> old.owner_id then
       new.visibility := old.visibility;
     end if;
     return new;
   end $$;
   ```
   The trigger stays as it is.

5. **`trips_shared`** (`with (security_barrier = true)`):
   ```sql
   select t.id, t.owner_id, a.aud as audience, coalesce(s.date_mode, 'hidden') as date_mode,
          t.name,
          case when 'subtitle' = any(r.fields) then t.subtitle end as subtitle,
          case when 'cover'    = any(r.fields) then t.cover    end as cover,
          case coalesce(s.date_mode, 'hidden')
            when 'exact' then t.start_date
            when 'month' then date_trunc('month', t.start_date)::date end as start_date,
          case coalesce(s.date_mode, 'hidden')
            when 'exact' then t.end_date
            when 'month' then date_trunc('month', t.end_date)::date end as end_date,
          case when coalesce(s.date_mode, 'hidden') <> 'hidden'
            then coalesce(t.day_count, (t.end_date - t.start_date + 1)::smallint) end as day_count
   from public.trips t
   cross join lateral (select public.viewer_audience(t.owner_id, t.visibility) as aud) a
   left join public.trip_share_settings s on s.trip_id = t.id and s.audience = a.aud
   cross join lateral (
     select coalesce(array_agg(x.field), '{}') as fields
     from public.trip_share_rules x
     where x.trip_id = t.id and x.scope = 'trips' and x.audience = a.aud
   ) r
   where a.aud is not null;
   ```

6. **`trip_cards_shared`** (`with (security_barrier = true)`):
   - It returns `id`, `trip_id`, `audience` (the trip's), the locked `title`, `type` and `sort_order`.
   - Then, for each non-locked card field, `case when '<field>' = any(r.fields) then c.<field> end`. Both `lat` and `lng` use `'lat'`.
   - Its rows are cards whose trip passes `viewer_audience(t.owner_id, t.visibility)`, with `(c.type is null or not c.type = any(coalesce(s.hidden_card_types, '{lodging}')))`:
   ```sql
   from public.trip_cards c
   join public.trips t on t.id = c.trip_id
   cross join lateral (select public.viewer_audience(t.owner_id, t.visibility) as aud) a
   left join public.trip_share_settings s on s.trip_id = c.trip_id and s.audience = a.aud
   cross join lateral (
     select coalesce(array_agg(x.field), '{}') as fields
     from public.trip_share_rules x
     where x.trip_id = c.trip_id and x.scope = 'trip_cards' and x.audience = a.aud
   ) r
   where a.aud is not null
     and (c.type is null or not c.type = any(coalesce(s.hidden_card_types, '{lodging}')))
   ```

7. **Grants on both views**, as in S2:
   - `revoke all … from public, anon, authenticated;`
   - `grant select … to anon, authenticated;`

   Check after `migration up` that both report `is_updatable = NO`.

**Don't**
- Change `viewer_audience`, the S2 views, the trips / cards / shares policies or `trip_shares`.
- Give anon or co-editors anything on the base tables or on the new tables.
- Add `visibility` to `trip_cards`.
- List money, companions or `added_by` in `shareable_fields`.

**Verify**
1. Local: `migration up`, then `db:types`. `tsc`, `npm test`, `test:db` and lint pass.
2. **`tests/db/trip-sharing.db.test.ts`.**

   Users: owner `A`; editor `E` (`trip_shares` role `editor`); friend `F` (accepted); stranger `S`; `anon()`.

   A's trip `T`: dates 2027-05-03 to 2027-05-12, `day_count` null, subtitle, cover, budget. Its cards:
   - `cPlace`: type place, with region, notes, lat/lng, price;
   - `cHotel`: type lodging;
   - `cNull`: type null.

   Rules:
   - friends: trips `['subtitle']`, cards `['region', 'lat']`;
   - public: trips `[]`, cards `['region']`.

   Cases:
   - **Private trip:** nobody sees `T` or its cards through the views (`F`, `S`, anon).
   - **`visibility = 'friends'`, no settings row:**
     - `F` sees `T` with `audience = 'friends'`, `date_mode = 'hidden'`, null dates and `day_count`, `subtitle` set and `cover` null.
     - `F` sees cards `cPlace` (region and lat/lng set, notes null, no price column) and `cNull`, but not `cHotel`.
     - `S` and anon see nothing.
   - **Date modes** (friends settings row):
     - `exact`: `2027-05-03` / `2027-05-12` / `10`.
     - `month`: `2027-05-01` / `2027-05-01` / `10`.
     - `duration`: null / null / `10`.
     - `hidden`: null / null / null.
   - **`hidden_card_types = '{}'`:** `F` now sees `cHotel`.
   - **Public trip:**
     - With a private profile, anon sees nothing.
     - With a public profile, anon sees `T` (public fields only: `subtitle` null) and `cPlace` with `region` and no lat/lng.
     - `F` still gets the friends fields.
   - **Owner-only:**
     - `E` updating `T`'s `visibility` to `public` leaves it unchanged, while their `name` change is saved.
     - `E` can't select, insert or delete `trip_share_rules` / `trip_share_settings` for `T`.
     - `E`'s `set_trip_share_rules` raises `42501`, and so does `S`'s.
     - `A` can do all of it.
   - **Rules:**
     - An unknown field raises `23503`.
     - Locked fields passed to `set_trip_share_rules` store no rows.
     - Deleting `T` deletes its rules and settings (cascade).
   - **Writes through the views** fail for anon and `F` (`42501` or `55000`).
   - **Base tables:** `F`, `S` and anon still get no rows from `trips` / `trip_cards`, and `E` still reads and edits cards as before.
   - **Owner through the views:** `A` doesn't see `T` while it's `friends`.
3. **Production** (after the user's go-ahead, `scripts/backup-db.ps1`, then `npx supabase db push --linked`), read-only:
   - the migration is listed;
   - 17 `shareable_fields` rows for trips / cards;
   - both views are `SELECT`-only for anon / authenticated;
   - the one trip is still `private`, so the views return nothing.

#### S7b: client data layer for trip sharing ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session. `npm run check` 453 tests, `test:db` 126, lint baseline `{}`.
- **Plan gaps fixed during the step:** `tests/rows.test.ts` asserted trips never have `visibility`; it now checks trips round-trip a valid value and drop a missing or invalid one.
- **Added in review (for S7c):** `TripSharing.saved`, true when the trip has any rule or settings row, so a trip saved with nothing but the name isn't mistaken for one never set up. Unit and db cases cover it.
- **Note:** the shared `rows.ts` now reads trip `visibility`, but the MCP's `list_trips` picks its fields explicitly and does not return it.

**Goal:** the app can read and write everything S7a stores, behind `lib/sharing/store.ts` and `lib/trips/store.ts`, with memory versions for component tests. No UI.

**Files**
- `supabase/functions/_shared/rows.ts`: trips spec.
- `lib/trips/model.ts`: `Trip.visibility`.
- `lib/trips/store.ts`: `upsert`.
- `lib/sharing/store.ts`: types, `SharingStore` / `ProfileReader` methods, Supabase and memory versions.
- `lib/sharing/store.test.ts`, `lib/trips/store.test.tsx`: unit tests.
- `tests/db/sharing-store.db.test.ts`: db tests.

**Changes**
1. **`rows.ts`:** add `visibility()` as the last column of `SPECS.trips.cols`. Nothing else in `rows.ts` changes.
2. **`lib/trips/model.ts`:** add `visibility?: "private" | "friends" | "public";` to `Trip` (a literal union, so the model doesn't import the sharing store).
3. **`lib/trips/store.ts` `supabaseTripStore.upsert`:** build the rows as now (`{ ...fromObj(...), added_by: uid }`), then send one upsert per group from `splitByVisibility(rows)` (import it from `rows.ts`), each through `asInsert` with `onConflict: "id"`, stopping at the first error. Cards have no `visibility`, so they stay one request. Update the comment: a trip saved without `visibility` keeps the stored one; an editor's `visibility` is ignored by the `trips_keep_owner` trigger.
4. **`lib/sharing/store.ts`, types** (exported):
   ```ts
   export type TripScope = "trips" | "trip_cards";
   export type DateMode = "exact" | "month" | "duration" | "hidden";
   export const DATE_MODES: readonly DateMode[] = ["exact", "month", "duration", "hidden"];
   export interface TripShareSettings { dateMode: DateMode; hiddenCardTypes: string[] }
   /** What a trip with no settings row gets (the database defaults). */
   export const DEFAULT_TRIP_SHARE_SETTINGS: TripShareSettings = { dateMode: "hidden", hiddenCardTypes: ["lodging"] };
   export interface TripSharing { rules: Record<Audience, Record<TripScope, string[]>>; settings: Record<Audience, TripShareSettings> }
   export interface SharedTrip { audience: Audience; dateMode: DateMode; trip: Trip; cards: TripCard[] }
   ```
   `Trip` / `TripCard` come from `@/lib/trips/model` (type-only import).
5. **`SharingStore`, new methods:**
   - `tripShareableFields(scope: TripScope): Promise<ShareableField[]>`: like `shareableFields`, from `shareable_fields` where `scope = scope`, `key` mapped through `SPECS[scope].cols` (so `lat` → `loc`, `trip_id` isn't listed anyway), same sort. Share the mapping and sort with `shareableFields` through one private helper instead of copying them.
   - `tripSharing(tripId: string): Promise<TripSharing>`: reads `trip_share_rules` (`audience,scope,field`) and `trip_share_settings` (`audience,date_mode,hidden_card_types`) for that trip, in parallel. Missing rules → `[]`; a missing settings row → a copy of `DEFAULT_TRIP_SHARE_SETTINGS`. Rows with an unknown audience or scope are skipped; an unknown `date_mode` reads as `"hidden"`.
   - `setTripShareRules(tripId, audience, scope, fields): Promise<void>`: `rpc("set_trip_share_rules", { p_trip, p_audience, p_scope, p_fields })`.
   - `setTripShareSettings(tripId, audience, s: TripShareSettings): Promise<void>`: upsert `{ trip_id, audience, date_mode, hidden_card_types }` with `onConflict: "trip_id,audience"`.
   - `setTripVisibility(tripId, v: Visibility): Promise<void>`: `update({ visibility: v }).eq("id", tripId).eq("owner_id", uid).select("id")`. No row back → throw `new Error("Only the trip's owner can change who sees it.")` (an editor's update would otherwise "succeed" and change nothing).
6. **`ProfileReader.sharedTrips(ownerId: string): Promise<SharedTrip[]>`:**
   - `trips_shared` `select("*").eq("owner_id", ownerId).order("name")`; if none, return `[]` without a second request.
   - `trip_cards_shared` `select("*").in("trip_id", ids).order("sort_order", { nullsFirst: false }).order("title")`.
   - Each row through `toObj("trips" | "trip_cards", row)`, then delete every spec field whose columns aren't all in the row (as `sharedItems` does), so `companions: []`, `currency` or `visibility` are never invented.
   - Skip trips whose `audience` isn't valid; `dateMode` falls back to `"hidden"` when unknown. Cards are attached to their trip by `trip`; a card whose trip isn't in the list is dropped.
7. **Memory versions:**
   - `MemorySharingState` gains `tripFields: Record<TripScope, ShareableField[]>`, `tripRules: Record<string, Record<Audience, Record<TripScope, string[]>>>`, `tripSettings: Record<string, Partial<Record<Audience, TripShareSettings>>>` and `tripVisibility: Record<string, Visibility>`, all empty by default.
   - The four methods behave like the Supabase ones: rules skip locked fields; `tripSharing` fills defaults; `setTripVisibility` records the value (no owner check).
   - `memoryProfileReader` init gains `trips?: (SharedTrip & { ownerId: string })[]`; `sharedTrips` filters by owner and returns copies without `ownerId`.

**Don't**
- Touch the UI, `useSharing.ts`, the MCP tools or the migrations.
- Read `trips` or `trip_cards` base tables in `ProfileReader` (the views are the allow-list).
- Send `visibility: null` or let a mixed batch through one upsert.
- Add casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes and the lint baseline stays `{}`.
2. Unit tests:
   - `lib/trips/store.test.tsx`: a mixed trips batch (one with `visibility`, one without) makes two upsert calls, the first with `visibility` on each row, the second with no `visibility` key; a cards batch makes one.
   - `lib/sharing/store.test.ts`: memory `tripSharing` defaults; `setTripShareRules` drops locked fields; memory `sharedTrips` filters by owner.
3. `npm run test:db` (local Supabase running), new cases in `tests/db/sharing-store.db.test.ts` with owner `A`, friend `F` (already there) and a new editor `E` (`trip_shares` role `editor`, inserted with `admin()`):
   - **Visibility survives saves:** `A`'s trip saved through `supabaseTripStore` starts `private`; `setTripVisibility(T, "friends")`; saving the trip again without `visibility` keeps `friends`; a mixed `upsert("trips", …)` keeps each row's value.
   - **Editor:** `E`'s `supabaseTripStore.upsert` of the trip carrying `visibility: "public"` and a new name saves the name and keeps `friends`; `E`'s `setTripVisibility` throws.
   - **Rules and settings:** `tripShareableFields("trip_cards")` has `lat` with `key: "loc"` and no `price`; `tripSharing` on a fresh trip gives `[]` rules and the defaults; after `setTripShareRules` and `setTripShareSettings` it returns what was saved (locked fields skipped).
   - **Reader:** with `T` `friends`, `F`'s `supabaseProfileReader(...).sharedTrips(A.id)` returns `T` with `audience: "friends"`, the saved `dateMode`, its cards except lodging, no `budget`, `companions` or `currency` keys on the trip and no `price` on cards; `anon()`'s returns `[]`.

#### S7c: Trip Planner, who sees a trip and what they see ✅ (2026-12-18)

Done by the `implementer`, reviewed by the main session; no fixes needed. `npm run check` 462 tests, lint baseline `{}`. `verify trips` passes on desktop and `--mobile` (the preview doesn't open the dialog).
- **Choices the plan left open:** fields follow an explicit key order (the plan's table); after a save the draft resets to what was saved and "Saved." shows until the next edit; "Only me" never saves; the section uses the planner's own `Button` and error style.
- **Browser (`dev:local`, owner and editor of one trip):** the owner's dialog shows the section with a private-profile note; choosing Friends saved the suggestions first (friends `exact`, public `month`, lodging hidden for both, the default fields) and then `visibility = friends`, checked in the database. The editor's dialog is narrow and shows only People.
- **Not checked:** realtime (the local realtime container isn't running, unrelated to this step).

**Goal:** in the Trip Planner's share dialog, the trip's owner chooses who sees the trip (only me / friends / public), which trip and card fields each audience sees, how precise the dates are and which card types stay hidden. Co-editors see none of it.

**Survey (2026-12-18)**
- `ShareTripDialog` (`components/trips/dialogs.tsx`, `narrow`, 400px) has the email invite (owner only) and the People list. `TripPlanner` opens it from the board's "Share trip" button and passes `access(trip.id)`; `access.owner` says if the user owns the trip.
- `TripPlanner({ store })`: `store` overrides the Supabase trip store for the dev preview (`app/dev/preview/page.dev.tsx`) and tests. There is no sharing store yet.
- Trip writes go through `persist({ trips })` (`useTrips`): optimistic, diffed, a failed write shows the sync error and reloads. After S7b the trips spec writes `visibility`, so the owner's `persist` saves it.
- S5's `LibrarySharingDialog` + `useLibrarySharing` are the pattern: suggested rules while nothing is saved, Save, and "the first share is never empty" (`ensureRules`).
- `VisibilityPicker` takes a `hint`. `TYPES` (`lib/trips/model.ts`) has each card type's `value`, `label` and `color`.
- `dialogs.tsx` is 843 lines, so the new section gets its own file.

**Decisions**
- **One dialog.** The owner's share dialog gets a second section, "Friends and visitors", under People, and loses `narrow` for the owner (460px). Co-editors' dialog is unchanged.
- **Visibility is written with `persist`**, the planner's one write path, so the board's state stays in step. `setTripVisibility` stays unused by the UI.
- **"Saved" means a settings row exists.** Every save writes both audiences' settings rows, so `TripSharing.saved` (added to S7b in its review: true when the trip has any rule or settings row) tells a saved "share nothing but the name" from never saved. While `!saved` the section shows suggestions.
- **Suggestions:** rules from `shareable_fields` defaults; settings friends `exact`, public `month`; `hiddenCardTypes` `["lodging"]` for both.
- **The first share is never empty:** choosing Friends or Public while `!saved` saves the shown draft first; if that save fails, visibility isn't changed.
- **Labels** follow the card and trip editors:
  - trips: `subtitle` "Route / subtitle", `cover` "Cover image";
  - cards (by `ShareableField.key`): `status` "Status", `priority` "Priority", `tags` "Tags", `region` "Region / place", `country` "Country", `loc` "Location", `notes` "Notes", `source` "Source link", `startTime` "Start time", `duration` "Time to allow", `day` "Day".
  - A field with no label falls back to its key.
- **Date modes:** `exact` "Exact dates", `month` "Month only", `duration` "Number of days", `hidden` "Hidden".

**Files**
- `lib/sharing/useSharing.ts`: `useTripSharing`.
- `components/trips/TripAudienceSharing.tsx`: new.
- `components/trips/dialogs.tsx`: `ShareTripDialog`.
- `components/trips/TripPlanner.tsx`: the sharing store and `onVisibility`.
- `app/dev/preview/page.dev.tsx`: pass a memory sharing store to the trips preview.
- `components/trips/TripAudienceSharing.test.tsx`: new. `components/trips/TripPlanner.test.tsx`: owner vs editor.

**Changes**
1. **`useTripSharing(store: SharingStore | null, tripId: string | null): TripSharingApi`** in `useSharing.ts`, the shape of `useLibrarySharing` (result tagged with its inputs, state set only in `.then`, a `live` flag, no setState in an effect body):
   ```ts
   export interface TripSharingDraft { rules: TripSharing["rules"]; settings: TripSharing["settings"] }
   export interface TripSharingApi {
     /** Null until loaded. */
     fields: Record<TripScope, ShareableField[]> | null;
     sharing: TripSharing | null;
     profile: Profile | null;
     error: string | null;
     /** Four setTripShareRules + two setTripShareSettings, then reloads `sharing`. False when it failed (see `error`). */
     save(d: TripSharingDraft): Promise<boolean>;
   }
   ```
   It loads `tripShareableFields("trips")`, `tripShareableFields("trip_cards")`, `tripSharing(tripId)` and `myProfile()` together.
2. **`TripAudienceSharing({ store, trip, onVisibility })`** (`components/trips/TripAudienceSharing.tsx`), `onVisibility(v: Visibility): void`. Built with the Trip Planner's own `ui.tsx` pieces (`Kicker`, `Button`, `Chip`, `cx`, `inputCls`) and `VisibilityPicker`:
   - **Heading** `Kicker as="h3"` "Friends and visitors". Loading → "Loading sharing…"; `error` → an alert box like the dialog's.
   - **Private profile note** (when `!profile.isPublic`), as in S5: "Your profile is private: only friends see this trip, even if it's Public." with an "Open Settings" button (`useShell().openSettings`).
   - **Visible to:** `VisibilityPicker` with `value={trip.visibility ?? "private"}` and `hint="Shown on your profile. Guests you invited keep full access either way."`. On change: when `v !== "private"` and `!sharing.saved`, `await save(draft)` first and stop if it returns false; then `onVisibility(v)`.
   - **What they see:** "Always shown: trip name, card title and type." Then a Friends / Public checkbox grid (as S5's) in two groups with small headings, "Trip" (non-locked `trips` fields) and "Cards" (non-locked `trip_cards` fields), ordered as the plan's field table. Checkbox `aria-label`: `` `${label} (${SHARING_VISIBILITY_LABELS[au]})` ``.
   - **Dates:** one `<select>` per audience (`aria-label` "Dates (Friends)" / "Dates (Public)"), options from `DATE_MODES` with the labels above.
   - **Hidden card types:** per audience, one toggle `Chip` per `TYPES` entry with `aria-pressed` (pressed = hidden) and `aria-label` `` `Hide ${type.label} cards (${audienceLabel})` ``. Caption: "Hidden cards aren't shown at all."
   - **Save:** the draft (`edited ?? baseline`, baseline = suggestions while `!saved`, else `sharing`) is saved with a Save button, disabled while unchanged and saved. While `!saved`: "Suggested. Not saved yet: friends and visitors see only the trip name until you save." After a save: a "Saved." status.
3. **`ShareTripDialog`** gets `sharing?: SharingStore | null` and `onVisibility?(v: Visibility): void`. When `access.owner && sharing && onVisibility`, it renders `<TripAudienceSharing>` after the People list (with a divider) and isn't `narrow`. Otherwise it's exactly as now.
4. **`TripPlanner`** takes `sharing?: SharingStore | null` next to `store`; `undefined` means `useSharingStore()`. It passes `sharing` and `onVisibility={(v) => void persist({ trips: data.trips.map((x) => (x.id === trip.id ? { ...x, visibility: v } : x)) })}` to `ShareTripDialog`.
5. **Dev preview:** the trips preview passes `sharing={memorySharingStore({ tripFields: … })}` with the 17 fields of the S7a table (with `key`, so `lat` is `loc`), so `?c=trips` shows the section.

**Don't**
- Change S5's dialog, `VisibilityPicker`, the stores (beyond what S7b did) or the database.
- Show the section to co-editors, or make the share dialog wider for them.
- Write visibility with `setTripVisibility` or any path other than `persist`.
- Import supabase-js or `getSupabase` in components (lint enforces it).
- Add casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes and the lint baseline stays `{}`.
2. `components/trips/TripAudienceSharing.test.tsx` (memory sharing store):
   - while not saved, the suggestions are ticked (friends: status, priority, tags, …; public: tags, region, country, duration, day, subtitle, cover), friends dates "Exact dates", public "Month only", Lodging pressed for both;
   - choosing Friends while not saved saves the draft (both audiences' rules and settings in the store) before `onVisibility("friends")`;
   - when that save fails, `onVisibility` isn't called;
   - editing a checkbox, a date select and a type chip, then Save, stores exactly that; Save is disabled again afterwards;
   - a saved trip with no rules ("share nothing but the name") shows nothing ticked and no "Suggested" line;
   - private profile shows the note; public profile doesn't.
3. `components/trips/TripPlanner.test.tsx`: the owner's share dialog shows "Friends and visitors"; with `people` making the user an editor, it doesn't. Choosing Public in the owner's dialog writes the trip with `visibility: "public"` to the memory trip store.
4. `npm run verify -- --url http://localhost:3000 trips` and `--mobile`, with the share dialog open (the main session also checks it on `dev:local` as owner and editor).

#### S7d: a Trips tab on the profile page ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. `npm run check` 478 tests, lint baseline `{}`. `verify profile` passes on desktop and `--mobile`.
- **Choices the plan left open:** `sharedTripDates` takes an optional locale (the unit test pins `en-US`) and turns ICU's thin spaces into plain ones; the cover uses `next/image` (`unoptimized`, lazy, `no-referrer`) since lint bans `<img>`; a source is a link only when it starts with http(s); `exact`/`month` with no dates shows no date line; unknown card types go under "Other"; a trip with no visible cards says "No cards shared."
- **Deviation:** the `?c=profile` dev preview has no owner view (no viewer, no sharing store), so only the visitor half of change 7 was added; the owner preview is covered by `ProfilePage.test.tsx` and the browser check.
- **Fixed in review:** `shapeTripDates` dropped both dates when one was missing; it now shapes each date on its own, as the view's CASEs do (new unit case).
- **Browser (`dev:local`, owner with a public profile, one public trip, an accepted friend):** signed out: "May 2027 · 10 days", region, no Map link, lodging hidden. Friend: "May 3 – 12, 2027 · 10 days", the Map link and a "Friends" badge. Owner: "Preview as" Friend and Visitor match those two pages exactly; at 375px nothing overflows.

**Goal:** the profile page (S6) shows the trips the owner shares with the viewer, read-only, next to games, books and movies. The owner's "Preview as" shows the same, built in the browser.

**Survey (2026-12-18)**
- `ProfilePage` (`components/profile/ProfilePage.tsx`): `useSharedProfile(reader, handle, viewerId, reloadKey)` loads the profile and `sharedItems` for the three collections. For the owner, `useOwnPreview` loads their items and rules, and `previewShared` (`lib/sharing/preview.ts`) builds what each audience would see. `Ready` shows a tab per collection with items and applies that collection's palette (`<Theme>`, `useCollectionTheme(LibraryKey)`; `trips` is a `LibraryKey`).
- S7b gives `ProfileReader.sharedTrips(ownerId)` → `{ audience, dateMode, trip, cards }[]` and, for the owner, `tripShareableFields`, `tripSharing` and the trip store's `load()` (trips, cards and `people`).
- A trip is the user's own when `people` has no `owner` row for it, or that row is the user (`TripPlanner`'s `access`). Trips shared with the owner by someone else must not show on the owner's profile.
- `lib/trips/model.ts`: `TYPES` (label, color), `STATUSES`, `PRIOS`, `fmtRange` (no year, so not reused). `components/trips/cardBits.tsx`: `sourceShort`.

**Decisions**
- **No map**, as planned. A shared location becomes a small "Map" link to OpenStreetMap (`https://www.openstreetmap.org/?mlat=<lat>&mlon=<lng>#map=15/<lat>/<lng>`), opened in a new tab with `rel="noopener noreferrer"`.
- **Dates per `dateMode`**, with the year, through `Intl.DateTimeFormat#formatRange` (`dateFormat` from `lib/intl`):
  - `exact`: `{ year: "numeric", month: "short", day: "numeric" }` → "May 3 – 12, 2027 · 10 days";
  - `month`: `{ year: "numeric", month: "long" }` over the two first-of-months → "May 2027 · 10 days" (or "May – June 2027 · …");
  - `duration`: "10 days" ("1 day");
  - `hidden`, or no dates where they'd be needed: nothing.
- **Cards grouped by day** when any shown card has `day`: "Day 1", "Day 2"…, then "Not scheduled". Otherwise grouped by type in `TYPES` order with the type label. Inside a group, by `order`, then title.
- **The owner's preview** builds trips like the views: `previewSharedTrips` in `lib/sharing/preview.ts`, unit-tested against the S7a cases. Its date logic lives in one exported helper used only there (others get dates already shaped by the view).
- **One trip open at a time**, the first one open by default; the others show name, dates and card count.

**Files**
- `lib/sharing/preview.ts` (+ `preview.test.ts`): `previewSharedTrips`, `shapeTripDates`.
- `lib/sharing/tripDates.ts` (+ test): `sharedTripDates(trip, dateMode)`, the date line.
- `lib/sharing/useSharing.ts`: `useSharedProfile` and `useOwnPreview` load trips.
- `components/profile/SharedTrips.tsx`: new.
- `components/profile/ProfilePage.tsx`: the Trips tab, trips in the owner preview, the route passes the trip store.
- `components/profile/ProfilePage.test.tsx`, `app/dev/preview/page.dev.tsx`.

**Changes**
1. **`shapeTripDates(trip: Trip, mode: DateMode): Trip`** (`preview.ts`): returns a copy with `start`, `end` and `dayCount` set as `trips_shared` does: `exact` keeps the dates; `month` sets both to `YYYY-MM-01` of their month; `duration` drops the dates; `hidden` drops all three. Unless `hidden`, `dayCount` is the stored one, else `end − start + 1` days when both dates exist.
2. **`previewSharedTrips(trips: Trip[], cards: TripCard[], fields: Record<TripScope, ShareableField[]>, sharing: Record<string, TripSharing>, audience: Audience, profilePublic: boolean): SharedTrip[]`** (`preview.ts`), the counterpart of `previewShared`:
   - public with a private profile → `[]`;
   - a trip is seen when its `visibility` is `friends` or `public` (friends audience) or `public` (public audience);
   - trip keys: `name` plus the keys of that trip's `trips` rules for the audience (`subtitle`, `cover`); then `shapeTripDates` with the audience's `dateMode`;
   - card keys: `trip`, `title`, `type`, `order` (locked) plus the keys of the `trip_cards` rules (so `lat` → `loc`); a card whose `type` is in `hiddenCardTypes` is dropped;
   - a trip without an entry in `sharing` is treated as `!saved` (no rules, default settings);
   - order: trips by name, cards by `order` then title.
3. **`sharedTripDates(trip: Trip, mode: DateMode): string`** (`lib/sharing/tripDates.ts`): the date line in **Decisions**, with "day"/"days".
4. **Loading:**
   - `SharedProfileState` ready gains `trips: SharedTrip[]`; `useSharedProfile` loads `reader.sharedTrips(profile.userId)` with the three collections.
   - `useOwnPreview(store, items, active, trips?: TripStore | null)` also loads, when `trips` is given, `trips.load()`, `tripShareableFields` for both scopes, and `tripSharing(id)` for each trip the user owns (per the survey's rule). `data` gains `trips: { trips: Trip[]; cards: TripCard[]; fields: Record<TripScope, ShareableField[]>; sharing: Record<string, TripSharing> } | null` (null without a trip store). Same tagging, `live` flag and no setState in the effect body.
   - `ProfileRoute` passes `useTripStore()`; `ProfilePage` gets a `trips?: TripStore | null` prop (tests and the preview pass a memory one).
5. **`SharedTrips({ trips }: { trips: SharedTrip[] })`** (`components/profile/SharedTrips.tsx`), using the app's tokens like `SharedLibrary`:
   - Each trip is a bordered card; its header is a `button` with `aria-expanded`: name (bold), subtitle (muted, when shown), the date line, "N cards". The first is open.
   - A cover (when shown) is a 16:5 image on top of the open trip (`<img loading="lazy" referrerPolicy="no-referrer" alt="">`).
   - Open: the card groups (**Decisions**) with a small heading each. A card row shows the type dot and label (`TYPES` color), the title, then whatever was shared, on one wrapping line: status label (`STATUSES`), priority (`PRIOS`), region and the country in upper case, start time, duration, tags as chips, a source link (`sourceShort`, new tab, `rel="noopener noreferrer"`), the Map link; notes, when shared, on a second line.
   - Nothing is editable, and nothing links into the Trip Planner.
6. **`Ready`** (`ProfilePage.tsx`):
   - It gets `trips: SharedTrip[]` (from `state.trips`, or for the owner `previewSharedTrips(...)` with the preview's audience and `profile.isPublic`; `[]` when `own.data.trips` is null).
   - A "Trips" tab after the collections when `trips.length > 0`, with the count, showing `<SharedTrips>` and the `trips` palette.
   - "Shared with friends" also counts trips with `audience === "friends"`. "Nothing shared yet." needs trips to be empty too.
   - Picking state widens to `SharedCollection | "trips"`.
7. **Dev preview (`?c=profile`):** the memory reader gets one shared trip (friends, `exact`, three cards over two days, one with a location), and the owner preview a memory trip store with the same trip, so both views show the tab.

**Don't**
- Add a map, Leaflet or tiles to the profile page.
- Read trips anywhere but `sharedTrips` (others) and the owner's own trip store (preview).
- Show trips shared with the owner by someone else on the owner's profile.
- Change the views, the stores (beyond the hook and preview code above) or the Trip Planner.
- Add casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes and the lint baseline stays `{}`.
2. `lib/sharing/preview.test.ts`: the S7a db cases, in the browser version — private trip unseen; friends trip with no settings → no dates, lodging hidden, friends fields only; the four date modes on 2027-05-03 → 2027-05-12 (`month` → `2027-05-01` / `2027-05-01`, `dayCount` 10); a stored `dayCount` wins; `hiddenCardTypes: []` shows lodging; public with a private profile → `[]`; public fields for the public audience.
3. `lib/sharing/tripDates.test.ts`: each mode's line, including a month range across two months and "1 day". Pin the locale the way other `lib/intl` tests do.
4. `components/profile/ProfilePage.test.tsx`: a visitor sees the Trips tab with the trip, its date line and its cards grouped by day, and no tab when no trips are shared; the owner's Friend / Visitor preview switches what the trip shows; a trip shared with the owner by someone else isn't in their preview.
5. `npm run verify -- --url http://localhost:3000 profile` and `--mobile`; the main session checks it on `dev:local` as owner, friend and visitor.

### S8: People

**Goal:** in Games, Books and Movies, a **People** tab lists the user's friends, one card per person. Each person decides what their card shows: a featured item and up to four stats. Below the friends, a search finds public profiles by handle or name, with Add friend.

**Decisions (2026-12-19, with the user)**
- **People live in each library, not in Settings.** Settings is for configuration. A Games card shows games, a Books card books.
- **Stats come only from items the viewer can see.** They're computed in the viewer's browser from `<c>_shared`, so nothing new leaks: if you share 10 of 200 games, your card counts 10. No server-side aggregates.
- **A card is never empty.** With nothing set up, it shows an automatic one: the item in the library's "current" status (Playing / Reading / Watching), plus that library's default stats.
- **Your own card comes first,** labelled "How friends see you", built in the browser like the profile page's Friend preview (S6).
- **Public profiles become searchable by signed-in users.** This changes S1's "Profiles aren't a public directory". The RLS already lets any signed-in user read public profiles; S8 only adds a search box over them. Private profiles stay unfindable. Anon gets no search (it has no app).
- **No "sort by recent activity".** The shared views carry no `updated_at`, and games have no finish date, only `year_completed`. Friends are sorted by: has a current item first, then display name / handle. A later step could expose a coarse "last active" if wanted.
- **The card is set up where sharing already is:** a "Your card" section in the library's ⋯ → Sharing dialog, plus "Feature on my card" in an item's form.

| Step | What | Who |
|---|---|---|
| S8a | Database: `profile_cards` table, RLS, owner check on the featured item, tests | [opus] |
| S8b | Client data layer: card read/write, batch reads of friends' shared items, profile search; pure `lib/sharing/cards.ts` | implementer |
| S8c | UI: the People tab (your card, friends' cards, search with Add friend); profile link to the right tab | implementer |
| S8d | UI: card editor in the Sharing dialog and "Feature on my card" in the item form | implementer |

S8b depends on S8a's types; S8c and S8d both depend on S8b. S8c and S8d touch different files except that S8c's "Edit" link opens the Sharing dialog, so do them one after the other (S8c first).

**Survey (2026-12-19)**
- **Item ids are `text`;** the primary key of games / books / movies is `(user_id, id)`. So `featured_id` is `text`, and "is it yours" is a lookup on `(user_id, id)`.
- **Profiles RLS** (`profiles_select_signed_in`): own, friends, pending requests (any `friendships` row) and public. Anon: public only. A policy that checks `exists (select 1 from public.profiles p where p.user_id = …)` therefore inherits exactly "can read this person's profile", because RLS on `profiles` applies inside the subquery.
- **The views** return `id`, `user_id`, `audience` and the allowed columns. No timestamps.
- **Stats:** `cfg.stats.summary` (`MetricSpec[]`, `lib/collection/types.ts`) and `metric(cfg, items, spec)` (`lib/collection/stats.ts`) already compute every library's summary numbers. Cards reuse them:
  - Games: Total, Played, Playing, Backlog, Hours tracked, Avg score, Completion, Backlog hours, Pace vs HLTB are card-eligible. Owned (`owned`) and Cost / hour (`price`) are not: those fields are never shareable.
  - Books: all eight, including Pages / day (`started` / `finished` are shareable).
  - Movies: all eight, including Vs IMDb (`imdb` is shareable).
- **Current status:** `playing` (games), `reading` (books), `watching` (movies). Each is the first entry of `cfg.statuses`, but S8b names them explicitly rather than rely on order.
- **Views and tabs:** `CollectionView` is `"library" | "stats" | "months" | "roulette"` (`lib/collection/url-state.ts`), shown when `hasView(cfg, view)`. People depends on the sharing store, not on the config, so the tab is shown when `useSharingStore()` isn't null (hidden on `/dev/preview` and signed out).
- **The profile page's tab isn't in the URL** (`ProfilePage` keeps it in state), so a card can't link to "their Games" yet. S8c adds `&t=<collection>`.
- **`useOwnPreview`** already builds the owner's items as friends would see them; "How friends see you" reuses it.
- **Reads:** `ProfileReader.sharedItems(c, ownerId)` is one query per owner. With a handful of friends that's fine, but S8b adds a batch version (`.in("user_id", ids)`) so the People tab makes two queries, not 2×N.

#### S8a: database [opus] ✅ (2026-12-19, local only)

Done by the main session. Migration `20261219183514_profile_cards.sql`; `tests/db/profile-cards.db.test.ts` has 7 cases. `npm run check` 486 tests, `test:db` 133, lint baseline `{}`.
- **As planned,** plus: `revoke all` on `private.check_featured_item()`, and the trigger fires only on `featured_id` / `collection` / `user_id` changes, so saving stats alone doesn't re-check a stale featured id.
- **Checked:** `authenticated` has no TRUNCATE, `anon` only SELECT, nobody can EXECUTE the trigger function. Dropping the trigger makes the featured-item case fail.
- **Production:** not pushed. It goes with the S8 release, after a backup and the user's OK.


**Goal:** a per-user, per-library card setting that anyone who can read the person's profile can read, and only the owner can write.

**Files**
- `supabase/migrations/<ts>_profile_cards.sql` (`npx supabase migration new profile_cards`)
- `lib/db/types.ts` (regenerated, `npm run db:types`)
- `tests/db/profile-cards.db.test.ts` (new)

**Changes**
```sql
create table public.profile_cards (
  user_id     uuid not null references auth.users on delete cascade,
  collection  text not null check (collection in ('games', 'books', 'movies')),
  featured_id text,                                   -- an item id in that collection, or null = automatic
  stats       text[] not null default '{}'
              check (cardinality(stats) <= 4 and array_position(stats, null) is null),
  updated_at  timestamptz not null default now(),
  primary key (user_id, collection)
);
create trigger profile_cards_set_updated_at before update on public.profile_cards
  for each row execute function public.set_updated_at();
```
- **Owner check on `featured_id`:** a `BEFORE INSERT OR UPDATE` trigger function `private.check_featured_item()`, `security definer`, `set search_path = ''`. When `featured_id` is not null, it must exist in `public.games` / `books` / `movies` (by `new.collection`) with `user_id = new.user_id`; otherwise `raise exception … using errcode = '23503'`. No FK: the target table varies, and deleting the item mustn't fail. A deleted featured item leaves a stale id; the client falls back to automatic.
- **Stat keys aren't validated in SQL.** They come from the app's config (S8b's `statKey`); the client ignores unknown keys.
- **RLS:**
  ```sql
  alter table public.profile_cards enable row level security;
  create policy read_if_profile_readable on public.profile_cards
    for select to anon, authenticated
    using (exists (select 1 from public.profiles p where p.user_id = profile_cards.user_id));
  create policy own_write on public.profile_cards
    for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));
  revoke all on public.profile_cards from public, anon, authenticated;
  grant select on public.profile_cards to anon, authenticated;
  grant insert, update, delete on public.profile_cards to authenticated;
  ```
  (As in S7a, revoke-all first removes Supabase's default TRUNCATE / TRIGGER / REFERENCES.)
- **Featured id and privacy:** a friend can read `featured_id` even if that item is private. An id is an opaque string and the item stays unreadable, so this leaks only "some item exists". The client shows a featured item only when it's in the viewer's shared items.

**Don't**
- Touch the `*_shared` views, `profiles` policies or any existing table.
- Add stats computed in SQL.
- Push to production: that's the user's call, after a backup, at release time.

**Verify**
1. `npm run db:reset`, `npm run db:types`, `npm run test:db`. New cases in `tests/db/profile-cards.db.test.ts`, with users O (owner), F (O's friend), S (signed-in stranger) and anon:
   - O inserts, updates and deletes O's cards; `updated_at` moves on update.
   - O can't write a card with `user_id` = F (RLS).
   - F reads O's card while O's profile is private; S and anon don't.
   - O's profile public: S and anon read it; neither can insert, update or delete it.
   - A pending request (S asked O) lets S read O's card, the same as O's profile.
   - `featured_id` of O's own game works; F's game id, or an id that doesn't exist, raises `23503`; a book id on a `games` card raises `23503`.
   - Five stats raise `23514`; a null element raises `23514`.
   - Deleting the featured game leaves the card with the stale id (no error).
   - anon gets `42501` on insert; `has_table_privilege('authenticated', 'public.profile_cards', 'TRUNCATE')` is false.
2. `npm run check`.
3. Mutation check: drop the trigger, and the "F's game id" case must fail.

#### S8b: client data layer ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. `npm run check` 503 tests (17 new), `test:db` 137 (4 new), lint baseline `{}`.
- **Fixed in review:**
  - `sharedItems` called `this.sharedItemsOf`, which breaks if the method is taken off the reader. `sharedItemsOf` is now a local function both use.
  - `buildCard` sorted current items by `title` instead of `cfg.modal.titleField`.


**Goal:** everything S8c and S8d read or write goes through `lib/sharing/store.ts`, and the card's content (featured item, stats) is decided by one pure, tested module. No UI.

**Files**
- `lib/sharing/store.ts`, `lib/sharing/store.test.ts`
- `lib/sharing/cards.ts` (new), `lib/sharing/cards.test.ts` (new)
- `tests/db/sharing-store.db.test.ts`

**Changes**

`lib/sharing/store.ts`:
- `export interface ProfileCard { featuredId: string | null; stats: string[] }`.
- `SharingStore`:
  - `myCard(c: SharedCollection): Promise<ProfileCard | null>`: the caller's `profile_cards` row for `c`, or null when never saved.
  - `setCard(c: SharedCollection, card: ProfileCard): Promise<"ok" | "not_found">`: upsert `{ user_id: uid, collection: c, featured_id, stats }` with `onConflict: "user_id,collection"`. Postgres `23503` (featured item isn't the caller's) → `"not_found"`; any other error throws.
- `ProfileReader`:
  - `cards(c, ownerIds: string[]): Promise<Map<string, ProfileCard>>`: one query, `.eq("collection", c).in("user_id", ownerIds)`. Empty `ownerIds` → empty map, no query. An owner with no row (or whose card RLS hides) is just missing from the map.
  - `sharedItemsOf(c, ownerIds: string[]): Promise<Map<string, SharedItem[]>>`: one query on `VIEW[c]` with `.in("user_id", ownerIds)`. The map has every requested id, with `[]` for owners who share nothing. Empty `ownerIds` → empty map, no query. Move the row → item loop of `sharedItems` into a helper both use; `sharedItems(c, id)` becomes `(await sharedItemsOf(c, [id])).get(id) ?? []`. Load platforms once per call, as now.
  - `searchProfiles(q: string): Promise<Profile[]>`: public profiles only (`.eq("is_public", true)`). Trim `q`; fewer than 2 characters → `[]` with no query. Escape `\`, `%` and `_` with a backslash, then two queries, `.ilike("handle", `%${q}%`)` and `.ilike("display_name", `%${q}%`)`, each `.limit(20)`. Don't use `.or()`: user text with commas or parentheses breaks its syntax. Merge by `userId`, sort by handle, cap at 20. It doesn't drop the caller or their friends; the UI does.
- Memory versions:
  - `MemorySharingState.cards: Partial<Record<SharedCollection, ProfileCard>>` (default `{}`). `myCard` returns a copy or null; `setCard` stores a copy and returns `"ok"` (no item check: the memory store isn't a model of the database).
  - `memoryProfileReader` init gains `cards?: (ProfileCard & { ownerId: string; collection: SharedCollection })[]`. `cards`, `sharedItemsOf` and `searchProfiles` behave like the Supabase versions over `profiles` / `items` / `cards` (search: public profiles whose handle or display name contains `q`, case-insensitive, same 2-character minimum and cap).

`lib/sharing/cards.ts` (pure; imports only types, `metric` from `lib/collection/stats` and `SharedCollection` / `ShareableField` / `ProfileCard` types from `./store`):
- `CARD_DEFAULTS: Record<SharedCollection, { current: string; stats: string[] }>`:
  - games: `current: "playing"`, `stats: ["statusCount:played", "statusCount:playing", "avg:score"]`
  - books: `current: "reading"`, `stats: ["statusCount:finished", "statusCount:reading", "avg:score"]`
  - movies: `current: "watching"`, `stats: ["statusCount:completed", "statusCount:watching", "avg:rating"]`
- `statKey(spec: MetricSpec): string`: `` `${spec.kind}:${"status" in spec ? spec.status : "field" in spec ? spec.field ?? "" : ""}` `` (so `"count:"`, `"statusCount:played"`, `"sum:hltb"`). Write it without casts.
- `specFields(cfg, spec): string[]`: the item keys a spec reads: `cfg.statusField` for `statusCount` / `completion`; `field`, `over`, `per`, `vs`, `perDays.from` / `.to`, and `match.field` when `match` is an object; `[]` for `count`.
- `MONEY_KINDS`: `moneySum`, `net`, `savingsRate`, `avgPerDay`, `maxAmount`, `accountSum`. A spec is **card-eligible** when its kind isn't one of these, it isn't `perUnit` with `money: true`, and every key in `specFields` is the `key` of a non-locked or locked `ShareableField` (or the status field, which is shareable in all three).
- `cardStats(cfg, fields: ShareableField[]): { key: string; label: string }[]`: the eligible specs of `cfg.stats.summary`, in config order. For S8d's editor.
- `buildCard(c, cfg, card: ProfileCard | null, items: Item[]): BuiltCard`, with `interface BuiltCard { featured: { item: Item; auto: boolean } | null; stats: { key: string; label: string; value: string }[] }`:
  - **featured:** `card.featuredId`'s item when it's in `items` (`auto: false`); otherwise the items whose status field is `CARD_DEFAULTS[c].current`, first by title (`localeCompare`), `auto: true`; otherwise null.
  - **stats:** keys = `card.stats` if non-empty, else `CARD_DEFAULTS[c].stats`. Each key maps to the `cfg.stats.summary` spec with that `statKey`; skip unknown keys and money kinds. Keep a stat only when every key in `specFields` has a non-empty value (not `undefined`, `null`, `""` or `[]`) on at least one item: a friend who doesn't share hours mustn't show "0 hours". `count` always stays. Value = `metric(cfg, items, spec).value`, label = `spec.label`.

**Don't**
- Add hooks, components or UI (S8c / S8d).
- Import `SPECS`, `toObj` or supabase-js in `cards.ts`.
- Change `metric`, `cfg.stats` or any config file.
- Use `.or()` for the search, casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `lib/sharing/cards.test.ts`, with the real `games` / `books` / `movies` configs:
   - `statKey` is unique within each library's `stats.summary`, and every `CARD_DEFAULTS` key matches a summary spec.
   - `cardStats` for games with all games shareable fields: has Played / Hours tracked / Avg score, lacks Owned and Cost / hour. For books: includes Pages / day. Without `hours` in the fields: lacks Hours tracked and Pace vs HLTB.
   - `buildCard`: a chosen featured item in `items` → `auto: false`; a chosen id not in `items` → falls back to the current item (`auto: true`); two playing games → the first by title; nothing current → null.
   - Stats: `card` null → the defaults; unknown keys skipped; a stat whose field is absent from every item is dropped; `count:` always kept; values match `metric`.
3. `lib/sharing/store.test.ts`: memory `myCard` / `setCard` round-trip (and returned objects are copies); memory reader `cards`, `sharedItemsOf` (every requested id present) and `searchProfiles` (public only, handle and display name, 1 character → `[]`).
4. `tests/db/sharing-store.db.test.ts` (`npm run db:start` first, then `npm run test:db`):
   - `setCard` / `myCard` round-trip; `myCard` null before any save; `setCard` with another user's game id → `"not_found"`.
   - `reader.cards` returns a friend's card; `reader.sharedItemsOf` with two owners returns both in one call and `[]` for an owner who shares nothing.
   - `searchProfiles`: finds a public profile by a handle fragment and by display name; doesn't find a private one; `"%"` and `"_"`-containing queries don't match everything (e.g. `"a%"` finds nothing when no handle contains `a%`).

#### S8c: the People tab ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. `npm run check` 516 tests (13 new), `test:db` 137, lint baseline `{}`. `verify --db` desktop and mobile pass; checked on `dev:local` with two friends (one featured, one automatic), a private own item (left out), a public stranger found by search, Add friend → Request sent, and `&t=games` opening the profile's Games tab.
- **Deviations accepted:** `CollectionCtx.peopleAvailable` is optional (other hand-built test contexts would otherwise need edits); it also requires `useProfileReader()`; `useFriends` is called once in `People` and passed to the search, so Add friend / Accept update both.
- **Fixed in review:** the whole view was gated on the friends' cards loading, so Accept (which changes the friend list and refetches them) unmounted the search and lost its results. Each section now waits for its own data; a test covers it.
- **Note:** `verify` makes Next rewrite `tsconfig.json` (adds `.next-verify` types); revert it before committing.

**Goal:** in Games, Books and Movies, signed in, a **People** tab shows your own card ("How friends see you"), your friends' cards, and a search for public profiles with Add friend. A card opens that person's profile on the same library's tab. Read-only except Add friend / Accept; editing your card is S8d.

**Depends on S8b** (`ProfileCard`, `cards`, `sharedItemsOf`, `searchProfiles`, `myCard`, `buildCard`).

**Survey (2026-12-19)**
- **Tabs:** `CollectionHeader` builds `tabs` (Library, Stats, Months, Roulette) and shows those where `hasView(cfg, view)`. `CollectionPage` falls back to `library` when `!hasView(cfg, rawUrl.view)` (line ~87) and renders each view under `main`. Any view other than `library` loads all items (`needsAll`), which the own card needs.
- **The sharing store and reader** come from `useSharingStore()` / `useProfileReader()` (null signed out or without Supabase, e.g. `/dev/preview`). The header already calls `useSharingStore()`.
- **Hooks to reuse:** `useFriends(store)` (list sorted incoming, accepted, outgoing; `request`, `respond` reload it), `useProfile(store)` (own profile). Hook shape: tag results with their inputs, set state only in `.then`, `live` flag on unmount (`react-hooks/set-state-in-effect`).
- **Own items as friends see them:** `previewShared(items, fields, sharing, "friends", profilePublic)` (`lib/sharing/preview.ts`), fed by `store.shareableFields(c)`, `store.librarySharing(c)` and `store.myProfile()`. Lighter than `useOwnPreview`, which loads all three libraries and trips.
- **The Sharing dialog** is `LibrarySharingDialog({ store, onClose })`, which reads the collection from `useCollectionCtx()`. It can be rendered from the People view too (no backdrop-filter there). S8d adds the "Your card" section to it, so the Edit link needs no change later.
- **Profile links** are plain `<a href={withBase("/u/?h=" + handle)}>` (`lib/paths`), because `useSearchParam` follows full loads only. `ProfilePage`'s `Ready` keeps the tab in `useState(picked)`, so a link can't pick it yet.
- **Tests with a collection context:** `components/collection/sharing/LibrarySharingDialog.test.tsx` renders inside `CollectionContext.Provider` with memory stores; copy that.
- **Verify:** `/dev/preview` has no sharing store, so the tab is hidden there. `npm run verify -- --db --path "/games/?view=people"` drives the real app on local Supabase as a throwaway user (no friends: own card, empty state, search).

**Files**
- `lib/collection/url-state.ts` (+ its test, if there is one; otherwise add cases to the nearest url-state test)
- `components/collection/CollectionContext.tsx`, `CollectionPage.tsx`, `CollectionHeader.tsx`, `header.test.tsx`
- `lib/sharing/useSharing.ts`
- `components/collection/people/PeopleView.tsx`, `PersonCard.tsx`, `PeopleView.test.tsx` (new)
- `components/profile/ProfilePage.tsx`, `ProfilePage.test.tsx`

**Changes**
- **`url-state.ts`:** `CollectionView` and `VIEWS` gain `"people"`. `hasView(cfg, view, people = false)`: `if (view === "people") return people;` (the config never decides it).
- **Context:** `CollectionCtx.peopleAvailable: boolean`. `CollectionPage` sets it to `!!useSharingStore() && SHARED_COLLECTIONS.includes(collection)`, and passes it to `hasView` in its fallback memo. Renders `{all && url.view === "people" && <PeopleView store={sharing} reader={reader} />}` (both non-null when `peopleAvailable`; pass them typed, no `!`: render only when both exist).
- **Header:** tab `{ view: "people", label: "People" }` after Roulette; the filter becomes `hasView(cfg, t.view, peopleAvailable)`.
- **Hooks in `useSharing.ts`:**
  - `usePeople(reader, c, friendIds: string[]): { cards: Map<string, ProfileCard> | null; items: Map<string, SharedItem[]> | null; error: string | null }`. Loads `reader.cards` and `reader.sharedItemsOf` together. Key the effect on `friendIds.join(",")`, not the array. Empty ids → empty maps without calling the reader.
  - `useOwnCard(store, c, items: Item[]): { card: ProfileCard | null; shared: Item[] | null; error: string | null; reload(): void }`. Loads `myCard`, `shareableFields`, `librarySharing`, `myProfile`; `shared` = `previewShared(items, fields, sharing, "friends", profile.isPublic).map((x) => x.item)`, recomputed with `useMemo` when `items` change (don't refetch on every item change). `reload()` refetches (S8d calls it after saving).
  - `useProfileSearch(reader): { query: string; results: Profile[] | null; error: string | null; search(q: string): void }`. Runs on submit, not while typing; a result is kept only if it's for the latest query.
- **`PersonCard({ cfg, name, handle, href, card: BuiltCard, label? })`:**
  - An `<a href>` block: an initial in a circle, the display name (or `@handle`), `@handle` dimmed, an optional small label ("You").
  - Featured line: the item's title, under "Featured" when `auto` is false, or under the current status's label from `cfg.statuses` ("Playing", "Reading", "Watching") when `auto` is true. No featured → no line.
  - Stats: up to four value / label pairs in a row, value in mono like the header strip. No stats → no row.
  - Truncate long names and titles; nothing may overflow at 375px.
- **`PeopleView({ store, reader })`:** from `useCollectionCtx()` takes `cfg`, `collection` (narrowed to `SharedCollection`), `items`.
  1. **"How friends see you":** `PersonCard` from `buildCard(c, cfg, own.card, own.shared)` with label "You", linking to the own profile on this tab. Beside it an **Edit** button opening `LibrarySharingDialog` (`onClose` calls `own.reload()`).
  2. **"Friends":** accepted friends from `useFriends(store)`, each `buildCard(c, cfg, cards.get(id) ?? null, items.get(id) ?? [])`. Sorted: with a featured item first, then by display name or handle. Empty: "No friends yet. Find people below."
  3. **"Find people":** a form (input labelled "Handle or name", Search button; Enter submits). Results leave out yourself (`useProfile(store).profile?.userId`). Each row: name, `@handle`, a View profile link, and by friendship state from `useFriends`: none → **Add friend** (`friends.request(handle)`); outgoing pending → "Request sent"; incoming pending → **Accept** (`friends.respond(userId, true)`); accepted → "Friend". A query that finds no one → "No public profiles match."
  - Loading: `aria-busy` "Loading people…". Errors: `role="alert"` with the message.
- **`ProfilePage`:** reads `useSearchParam("t")`; when it's a `SharedCollection` or `"trips"`, it's `Ready`'s initial `picked` (still falling back when that tab has nothing). Card links use `withBase(`/u/?h=${handle}&t=${collection}`)`.

**Don't**
- Touch `LibrarySharingDialog` or `ItemModal` (S8d), `lib/sharing/store.ts` / `cards.ts` (S8b), or any config.
- Show the tab without a sharing store, or for expenses / trips.
- Use `next/link` for profile links, casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. Unit: `hasView(cfg, "people")` false, `hasView(cfg, "people", true)` true; `?view=people` without people falls back to library.
3. `header.test.tsx`: the People tab shows only when `peopleAvailable`.
4. `PeopleView.test.tsx` with `memorySharingStore` / `memoryProfileReader` inside a collection context (games config):
   - Own card shows "You" and the friends-audience view of own items (a private item never counts or features).
   - Two friends: the one with a playing game comes first and shows "Playing" with its title; a friend with a chosen featured item shows "Featured"; stats show the card's chosen labels and values.
   - A friend's card links to `/u/?h=<handle>&t=games` (with the base path).
   - Search: results exclude yourself; Add friend calls `requestFriend` and the row turns to "Request sent"; an accepted friend shows "Friend"; no match shows the empty message.
5. `ProfilePage.test.tsx`: `t=books` opens Books when the owner shares books; `t=movies` with no movies falls back to the first tab.
6. `npm run verify -- --db --path "/games/?view=people"` and with `--mobile`. The main session then checks it on `dev:local` with two friends (one featured item, one automatic) and a public stranger to search for.

#### S8d: the card editor ✅ (2026-12-19)

Done by the `implementer`, reviewed by the main session. `npm run check` 529 tests (13 new), `test:db` 137, lint baseline `{}`. `verify --db` desktop and mobile pass (the dialog checked at 375px too). Checked on `dev:local`: Feature on my card from a game's form → Featured on your card / Remove; the People tab's own card shows it; Your card in the dialog caps at four (others disabled), Save card stores the stats in options order; a friend sees the same card (featured item, Hours tracked counting only friends-visible games).
- **Deviations accepted:** the card's button is **Save card** (a second "Save" in the dialog would be ambiguous, to tests and to people); `ItemModal` now calls `useSharingStore()`, so `collection.test.tsx` and `tests/collections-smoke.test.tsx` mock `useAuth`; the draft id is narrowed (`typeof draft.id === "string"`) since `Draft` values are `unknown`.
- **Behaviour to know:** stat options follow the *saved* friends rules. Before the rules are first saved, friends see only titles, so only status-based stats are offered (and Avg score isn't among the default ticks).

**Goal:** a person decides what their card shows. In the library's ⋯ → Sharing dialog, a **Your card** section picks up to four stats and shows (or clears) the featured item. In an item's form, **Feature on my card** makes that item the featured one. The People tab's own card reflects it after the dialog closes (S8c's `own.reload()`).

**Depends on S8b** (`myCard`, `setCard`, `cardStats`, `CARD_DEFAULTS`) and **S8c** (the Edit button already opens the dialog).

**Survey (2026-12-19)**
- **The dialog** (`components/collection/sharing/LibrarySharingDialog.tsx`) uses `useLibrarySharing(store, c)` for `fields`, `sharing` (saved rules), `profile`. Sections are `<div className="mb-5"><Eyebrow>…</Eyebrow>…</div>`; the rules section has its own Save button with a "Saved." status. The card section follows that pattern.
- **Which fields friends see:** locked fields plus `sharing.rules.friends` (saved rules, by `field` column). `cardStats(cfg, fields)` takes `ShareableField[]` and matches on `key`, so pass `fields.filter((f) => f.locked || sharing.rules.friends.includes(f.field))`.
- **The item form** (`components/collection/ItemModal.tsx`) shows "Visible to" (`VisibilityPicker`) for shared collections, using `draftVisibility`. `isEdit` is true for saved items. It doesn't use the sharing store yet; `useSharingStore()` is null on `/dev/preview` and signed out.
- **The featured item must exist in the database** (S8a's trigger, `23503` → `setCard` returns `"not_found"`). An item in edit mode is saved, but its first sync may still be in flight right after adding.
- **Status labels:** `cfg.statuses` is `StatusDef[]` (`value`, `label`); the current one is `CARD_DEFAULTS[c].current`.

**Files**
- `lib/sharing/useSharing.ts`
- `components/collection/sharing/CardEditor.tsx` (new), `CardEditor.test.tsx` (new)
- `components/collection/sharing/LibrarySharingDialog.tsx`, `LibrarySharingDialog.test.tsx`
- `components/collection/ItemModal.tsx`, `components/collection/collection.test.tsx` (or a new `ItemModal.feature.test.tsx` beside it, if the existing harness can't provide a sharing store)

**Changes**

`useSharing.ts`, new hook:
- `useMyCard(store: SharingStore | null, c: SharedCollection | null): { card: ProfileCard | null; loaded: boolean; error: string | null; save(card: ProfileCard): Promise<"ok" | "not_found" | "error"> }`.
  - Loads `store.myCard(c)` (same tagging / `live` pattern as `useLibrarySharing`). `card` null = never saved.
  - `save` calls `store.setCard(c, card)`. `"ok"` → local `card` becomes a copy of it, `error` cleared. `"not_found"` → returned as is, state unchanged. A throw → `error` set, returns `"error"`.
  - Null store or collection → `loaded: false`, no calls.

`CardEditor({ store, c, cfg, items, fields, rulesFriends })` (new, rendered by the dialog once `fields` and `sharing` are loaded; `rulesFriends = sharing.rules.friends`):
- Uses `useMyCard(store, c)`. While not loaded: "Loading your card…". Error: the dialog's `errorBox` style.
- **Stats:**
  - Options = `cardStats(cfg, fields.filter((f) => f.locked || rulesFriends.includes(f.field)))`.
  - Ticked = local edit state, else `card.stats` when non-empty, else `CARD_DEFAULTS[c].stats` (only those present in the options).
  - One checkbox per option, labelled by its `label`, in a 2-column grid (1 column under 420px). At four ticked, the unticked boxes are disabled. Hint under the grid: "Up to four. Stats only count items friends can see."
  - Nothing ticked → hint "None picked: your card shows the defaults." and saving stores `stats: []`.
  - A saved key that isn't among the options (a field was unshared since) is dropped from the ticked set without a message; saving then removes it.
  - Saved order is the options' order, not the click order.
- **Featured:**
  - `card.featuredId` set and that item is in `items`: "Featured: <title>" (title by `cfg.modal.titleField`, truncated) with a **Clear** button.
    - If that item's `visibility` is neither `"friends"` nor `"public"`: a dim warning "Only you can see this item, so friends see the automatic pick instead."
  - `card.featuredId` set but not in `items` (deleted): treat as automatic.
  - Otherwise: "Automatic: what you're <status label, lowercased> now" followed by ": <title>" of `buildCard`'s auto pick over `items` filtered to `friends` / `public` visibility, or ", nothing right now" when none. Hint: "To feature an item, open it and choose Feature on my card."
- **Save** button (`accentButton`, like the rules Save): enabled when the ticked stats differ from the saved ones, or after Clear. Saves `{ featuredId, stats }` in one `save` call; Clear sets `featuredId: null` in the pending edit (not saved until Save). On `"ok"`: "Saved." status like the rules section. `"not_found"` can't happen from here except a race; show "That item no longer exists." and reset the featured edit.

`LibrarySharingDialog.tsx`:
- Render `<CardEditor … />` as a new section, Eyebrow **Your card**, between "What they see" and "All items", only when `c` is set and `loaded`.
- No other change to the dialog's behaviour.

`ItemModal.tsx`:
- `const sharing = useSharingStore();` `const c = SHARED_COLLECTIONS.find((x) => x === cfg.key) ?? null;` `const myCard = useMyCard(isEdit ? sharing : null, c);` (no request for new items or without a store).
- Under "Visible to", only when `isEdit && sharing && c && myCard.loaded`:
  - Not featured: a `secondaryButton`-style small button **Feature on my card**. Click → `myCard.save({ featuredId: draft.id, stats: myCard.card?.stats ?? [] })`.
  - Featured (`myCard.card?.featuredId === draft.id`): text "Featured on your card" and a small **Remove** button → save with `featuredId: null`, same stats.
  - Below either, when `draftVisibility` is not `"friends"` / `"public"`: dim hint "Only you can see this item. Friends see your card's automatic pick until you share it."
  - `"not_found"` → inline hint "Save the item first, then try again." `"error"` → `myCard.error` in `text-neg`.
- The feature button saves immediately (it isn't part of the item's Save) and doesn't close the form or mark the draft dirty.

**Don't**
- Change `store.ts`, `cards.ts`, the database or any config.
- Put card fields into the item draft or `itemFromDraft`.
- Show any of this in `/dev/preview` / signed out (no sharing store), for new items, or for expenses / trips.
- Use casts, `any`, `!` on possibly-null values or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `CardEditor.test.tsx` (memory store, games config, `fields` from `memorySharingStore`'s defaults):
   - No saved card: the default stats are ticked; Save is disabled.
   - Ticking a fifth is impossible (unticked boxes disabled at four).
   - Without `hours` in `rulesFriends`: "Hours tracked" isn't offered.
   - Ticking and saving stores the keys in options order; "Saved." shows; `myCard` returns them.
   - A saved featured item shows "Featured: <title>"; Clear + Save stores `featuredId: null` and keeps the stats.
   - A featured private item shows the "Only you can see this item" warning.
   - No featured item, a friends-visible Playing game → "Automatic: what you're playing now: <title>"; none → ", nothing right now".
3. `LibrarySharingDialog.test.tsx`: the "Your card" section renders after loading.
4. Item form test: editing a saved game with a sharing store shows **Feature on my card**; clicking it saves the card with that id and the button turns to "Featured on your card" / Remove; a private item shows the hint; adding a new item shows neither; without a sharing store neither shows.
5. `npm run verify -- --db --path "/games/?view=people"` (desktop and `--mobile`): open Edit → the dialog shows Your card without overflow at 375px. The main session then checks on `dev:local`: feature a game from its form, see it on the People tab's own card and on a friend's view of it.

### To fix later (found 2026-12-19, after the S8 release)

- ✅ **Fixed 2026-12-30** (`Modal` renders through a portal to `document.body`; FRIENDS_LINE_PLAN, F2). **Sharing dialog opened from the People tab has a clipped backdrop** (goes away with S9b, which stops opening a dialog there; the `Modal` portal is still worth doing for any other dialog under a transform) (seen on production at a wide window).
  - **Symptom:** the dim and blur cover only a box around the page content, not the whole screen. The dialog runs past that box, and its top slides under the sticky header.
  - **Likely cause:** `PeopleView` renders `LibrarySharingDialog` inside `<main>`, and `<main>` has the `dockShift` class (`translate-x-[…]` in `components/collection/CollectionContext.tsx`). A transform makes an ancestor the containing block for `position: fixed`, so `Modal`'s `fixed inset-0` overlay (`components/ui/Modal.tsx`) sizes to `<main>` instead of the viewport. The same dialog opened from the header's ⋯ menu renders outside `<main>` and looks right.
  - **Fix options:**
    - Render `Modal` through a portal to `document.body`. This fixes every dialog that might sit under a transform.
    - Or lift the People tab's dialog out of `<main>`.

    Add a test, and check on `dev:local` at a wide window with `npm run db:seed`.
- **An empty People card is a blank box** (folded into S9b) (a friend who shares nothing, for example the seed's `eli_r`). Show a line such as "Nothing shared yet".

### S9: where sharing lives

**Goal:** each sharing control sits where you'd look for it.
- **Set once → Settings.** What friends and visitors see per library, and the default for new items, move to a new **Settings → Sharing** section.
- **Social and per-library → the People tab.** Your card (edited in place), a line saying what friends actually see (with a one-click fix), "Make all…", and friend requests.

The library's ⋯ → Sharing dialog goes away.

**Decisions (2026-12-19, with the user)**
- **Split by how often you touch it.** You set field rules and the new-item default once, so they go in Settings, which "is for configuration" (the user, S8). You tweak your card and check visibility often, so those go in the library's People tab.
- **The People tab says why friends see nothing.** On production the user had saved rules, but all 180 games were Only me, and nothing said so. A status line now says it and offers the fix.
- **Settings → Sharing saves as you change it,** like the rest of the Settings page ("Changes save as you make them"). It has no Save button. While nothing is saved, the suggestions show, and the first change saves everything shown, so the first share is never empty (the S5 rule).
- **Friends move to the People tab** (requests, add by handle). **Settings → Friends goes away.** Removing a friend moves to their profile page, because People cards are whole-card links.
- **Public / private profile stays in Settings → Profile.** It's about who can open your profile, not about a library. Settings → Sharing links to it.
- **One library at a time in Settings → Sharing:** a Games / Books / Movies switch. It preselects the library you came from.

| Step | What | Who |
|---|---|---|
| S9a | Settings → Sharing section (fields per audience and new-item default per library, autosave); ⋯ menu points there; item-form hint | implementer |
| S9b | People tab: card editor in place, status line with Share all, Make all…, empty-card line; delete `LibrarySharingDialog` | implementer |
| S9c | Friends in the People tab (requests, add by handle); Remove friend on the profile page; drop Settings → Friends | implementer |

Run them in order: S9b deletes the dialog that S9a stops using from the menu, and S9c builds on S9b's People view.

**Survey (2026-12-19)**
- **Settings** (`components/settings/`):
  - `SettingsPage` renders `SettingsSection`s in `SETTINGS_SECTIONS` order, and `SettingsNav` lists them. Profile and Friends show only with a sharing store.
  - `openSettings(section)` (ShellProvider) does `router.push(SETTINGS_PATH + "#" + section)`. `settingsReturn.href` is the page you came from, for example `/GamingBacklog/games/`.
  - `SettingsKey` is `"account" | "profile" | "friends" | "appearance" | "libraries" | "admin"`.
- **The dialog** (`components/collection/sharing/LibrarySharingDialog.tsx`) holds four parts:
  1. the profile note with Open Settings;
  2. **New items** (`VisibilityPicker`, `setDefaultVisibility`);
  3. **What they see** (field grid, Save; `baseline` = the suggestions while `unsaved`, else the saved rules);
  4. **Your card** (`CardEditor`) and **All items** ("Make all…" with confirm, via `actions.setVisibility`; this needs the collection context).

  Before anything becomes visible, `ensureRules()` saves the rules on screen. Its users are `CollectionHeader` (⋯ → Sharing) and `PeopleView` (Edit).
- **`useLibrarySharing(store, c)`** gives `fields`, `sharing`, `profile`, `unsaved`, `setDefaultVisibility` and `saveRules`. `unsaved` means no rule for either audience.
- **Friends UI today** (`components/settings/FriendsSection.tsx`):
  - add by handle (`request` → `"pending" | "accepted" | "not_found" | "self"`);
  - incoming Accept / Decline (`respond`);
  - outgoing Cancel and accepted Remove with a confirm (`remove`).

  Search on the People tab finds only **public** profiles, so a friend with a private profile can be added only by exact handle.
- **The profile page** (`ProfilePage`'s `Ready`) already offers Add friend and Accept (`useFriends`), but not Remove.
- **Text that points at the dialog:** `VisibilityPicker` says "What friends and visitors see is set in ⋯ → Sharing."

#### S9a: Settings → Sharing

✅ 2026-12-19. Done as planned. Fixes made in review:
- **Fast clicks:** the page keeps what it last chose as a local draft, shown at once, and saves one at a time. Before this, a second quick toggle started from the rules before the first save and wiped the first change.
- **Unticking every box:** the draft also stops this from bringing the suggestions back (empty rules count as `unsaved`). After a reload, empty rules show the suggestions with the "not saved yet" note again. That's accurate: friends see only titles.

A test covers each fix, and both fail on the old code. `npm run check`: 562.

**Goal:** what friends and visitors see, and the default for new items, are set per library in **Settings → Sharing**, saving as they change. The ⋯ menu's Sharing entry opens that section on the current library.

**Files**
- `components/settings/SharingSection.tsx` (new), `SharingSection.test.tsx` (new)
- `components/settings/SettingsSection.tsx`, `SettingsPage.tsx`, `SettingsPage.test.tsx`
- `lib/sharing/rules.ts` (new), `rules.test.ts` (new)
- `components/collection/sharing/LibrarySharingDialog.tsx` (switch it to the helper only)
- `components/collection/CollectionHeader.tsx`, `header.test.tsx`
- `components/collection/sharing/VisibilityPicker.tsx`, `VisibilityPicker.test.tsx`

**Changes**
- **`lib/sharing/rules.ts`** (pure):
  - `suggestedRules(fields: ShareableField[]): Record<Audience, string[]>`, the dialog's `unsaved` baseline (non-locked fields with `defaultFriends` / `defaultPublic`, by `field`).
  - `sameRules(a, b): boolean`, the dialog's `sameChecks`.
  - The dialog switches to these. Nothing else in it changes in this step.
- **Settings:**
  - `SettingsKey` gains `"sharing"`.
  - `SETTINGS_SECTIONS` gets `{ key: "sharing", label: "Sharing" }` after Friends.
  - `SettingsPage` shows it only with a sharing store, like Profile, using the title "Sharing" and the description "What friends and visitors see in each library, and who new items are visible to."
- **`SharingSection({ store })`:**
  - **Library switch:** a `PillGroup` of Games / Books / Movies (`SHARED_COLLECTIONS`, labels from `LIBRARIES`). It starts on the library in `settingsReturn.href` (the first `SHARED_COLLECTIONS` entry whose `/<key>/` appears in it), else Games.
  - **Data:** `useLibrarySharing(store, c)` for the selected library. Loading shows "Loading sharing…"; errors show in the dialog's error style.
  - **Profile note:** when the profile is private, "Your profile is private: only friends see your shared items, even ones marked Public." with a link button **Profile settings** that scrolls to `#profile` (`location.hash = "profile"`).
  - **New items:** the `VisibilityPicker` with the dialog's hint. Choosing a value calls `setDefaultVisibility`. When the value isn't Only me and `unsaved`, `saveRules(suggestedRules(fields))` runs first (the same rule as the dialog's `ensureRules`).
  - **What they see:** the same grid as the dialog: "Always shown:" locked labels, then rows of non-locked fields with Friends and Public checkboxes. Labels come from `COLLECTIONS[c].modal.groups`, as `labelOf` does in the dialog.
    - Checked state: the saved rules, or `suggestedRules(fields)` while `unsaved`.
    - Each toggle calls `saveRules(next)` right away, where `next` is the shown checks with that one box changed. While `unsaved`, that first toggle therefore saves all the suggestions plus the change.
    - While `unsaved`, show "Suggested, not saved yet: friends and visitors see only titles until you change something here." and a small **Use these** button that saves the suggestions as they are.
    - After a successful save, show a quiet "Saved." `role="status"` for that library (it can stay until the next change).
- **⋯ menu** (`CollectionHeader`): the Sharing entry becomes `{ label: "Sharing settings", title: "What friends and visitors see", onSelect: () => openSettings("sharing") }`. `LibrarySharingDialog` is no longer opened from the header (remove `sharingOpen` and its render). The People tab still opens it until S9b.
- **`VisibilityPicker` hint:** "What friends and visitors see is set in Settings → Sharing."

**Don't**
- Delete `LibrarySharingDialog` or change `PeopleView` (S9b).
- Change `lib/sharing/store.ts`, `useLibrarySharing` or the database.
- Move the public / private switch out of Profile.
- Use casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `rules.test.ts`:
   - `suggestedRules` picks only non-locked defaults, per audience.
   - `sameRules` ignores order.
3. `SharingSection.test.tsx` (memory store):
   - It starts on the library from `settingsReturn` (mock `useShell`).
   - Switching libraries loads that library's rules.
   - With no saved rules it shows the suggestions and the note. Toggling one box saves the suggestions plus that change, and the note goes away.
   - With saved rules, a toggle saves just that change.
   - Choosing Friends for new items while unsaved saves the suggested rules first.
   - A private profile shows the note with Profile settings.
4. `SettingsPage.test.tsx`: the Sharing section and nav entry appear with a sharing store and not without one.
5. `header.test.tsx`: ⋯ shows "Sharing settings", which navigates to Settings with `#sharing`.
6. `npm run verify -- --path /settings/` (and `--db`, desktop and `--mobile`): the section renders, and the grid fits at 375px.

#### S9b: the People tab owns your card and visibility

✅ 2026-12-19. Done as planned, and `LibrarySharingDialog` is gone. Notes:
- "Nothing shared yet" is tested on a friend's card, because your own card always has its default stats.
- `ShareStatus` shows `lib.error` even before the data loads.
- The test stubs `actions` with `as never`, like the other collection tests.

`npm run check`: 567. Checked on `dev:local` as the seeded demo user:
- "Friends see 28 of your 40 games" (24 friends + 4 public).
- The private-profile line shows.
- Edit card opens in place.
- "Change all" shows the breakdown and the three buttons.
- Eli's card reads "Nothing shared yet".

**Goal:** "How friends see you" on the People tab is where you check and fix what friends see in this library:
- your card, edited in place;
- a line that says how many items friends and visitors actually see, with a one-click fix when it's none;
- "Make all…".

`LibrarySharingDialog` is deleted.

**Files**
- `components/collection/people/PeopleView.tsx` and `PeopleView.test.tsx`
- `components/collection/people/ShareStatus.tsx` (new) and `ShareStatus.test.tsx` (new)
- `components/collection/people/PersonCard.tsx`
- `components/collection/sharing/CardEditor.tsx` and `CardEditor.test.tsx`
- Delete `components/collection/sharing/LibrarySharingDialog.tsx` and `LibrarySharingDialog.test.tsx`.

**Changes**
- **`PeopleView` (`People`):**
  - Call `useLibrarySharing(store, c)` (call it `lib`).
  - Remove the `editing` state, the dialog import and its render.
- **"How friends see you" section**, top to bottom:
  1. The `PersonCard` (as now) and an **Edit card** button (was "Edit") with `aria-expanded`. The button toggles the editor; when open, it reads **Done**.
  2. When open: `<CardEditor store c cfg items fields={lib.fields} rulesFriends={lib.sharing.rules.friends} onSaved={own.reload} />` below the card, inside a `rounded-xl border border-wd bg-card px-4 py-3.5` box. Render it only once `lib.fields && lib.sharing`.
  3. `<ShareStatus store={store} c={c} lib={lib} />` under the card (and editor).
- **`CardEditor`:**
  - Add an optional `onSaved?(): void`, called after a save returns `"ok"`.
  - Update its doc comment ("Your card" on the People tab).
  - Nothing else changes.
- **`ShareStatus({ store, c, lib })`** (new file). It reads `cfg`, `items` and `actions` from `useCollectionCtx()` and `openSettings` from `useShell()`.
  - **Counts:**
    - M = `items.length`.
    - `friendsSee` = items with visibility `friends` or `public`.
    - `visitorsSee` = items with visibility `public`.
    - Missing visibility counts as private, as the dialog did.
    - Nouns: `cfg.noun` / `cfg.nounPlural` ("game" / "games").
  - **Lines** (`text-[13px] text-muted`, each one a `<p>`):
    - M = 0: "Nothing in this library yet." Nothing else is shown.
    - Friends, N > 0: "Friends see N of your M games."
    - Friends, N = 0: "Friends see none of your M games: all are Only me." Then a **Share with friends** button (accent). It shows an inline confirm in the dialog's confirm style: "Make all M games visible to Friends?" with Confirm and Cancel. Confirm runs `bulk("friends")`.
    - While `lib.unsaved` and N > 0: "They see only titles: nothing else is chosen yet." Then a link-style button **Choose what they see**, which calls `openSettings("sharing")`.
    - Visitors, public profile: "Visitors see K of your M games." (K can be 0.)
    - Visitors, private profile: "Your profile is private, so visitors see nothing." Then a link-style button **Profile settings**, which calls `openSettings("profile")`.
  - **"All games" disclosure:** a `<details>` whose `<summary>` is "Change all M games". It holds:
    - the dialog's counts line ("M games: a only me · b friends · c public");
    - the three **Make all Only me / Friends / Public** buttons;
    - the same inline confirm and wording as the dialog. Reuse its `noun` logic, with `cfg.noun` / `cfg.nounPlural` in place of "item(s)".
    - The buttons are disabled when `!actions`.
  - **`bulk(v)`** (moved from the dialog):
    1. When v isn't `private` and `lib.unsaved`, first `await lib.saveRules(suggestedRules(lib.fields))`. If that returns false, stop and change nothing (the error shows from `lib.error`).
    2. Then `actions.setVisibility(ids, v, () => store.setVisibility(c, ids, v))`.
    3. Clear the confirm either way.

    The counts update from `items`, because the collection state changes.
  - **Errors:** `lib.error`, in the error box style.
  - While `lib.sharing` / `lib.profile` load, render nothing. The card already shows.
- **`PersonCard`:** when `!featured && stats.length === 0`, show `<p className="m-0 text-xs text-dim">Nothing shared yet</p>` below the name row.
- **Delete** `LibrarySharingDialog.tsx` and its test. Search the code for leftover imports or mentions, such as the `CardEditor` doc comment and the `PeopleView` header comment ("Read-only except Add friend / Accept"). Update them to describe the new layout.

**Don't**
- Change the friends list, Find people or `PersonAction` (S9c).
- Change `useLibrarySharing`, `useOwnCard`, `lib/sharing/store.ts` or the database.
- Add a field grid or new-item default to the People tab (they live in Settings → Sharing).
- Portal `Modal` (separate follow-up).
- Use casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `ShareStatus.test.tsx`:
   - Render inside a `CollectionContext.Provider` like `PeopleView.test.tsx`, with `actions` as a stub whose `setVisibility` is a `vi.fn` that runs its third argument.
   - N = 0 shows "Friends see none of your 3 games: all are Only me." Share with friends asks first; Cancel changes nothing.
   - Confirm saves the suggested rules (store state) and calls `setVisibility` with every id and `"friends"`.
   - When saving the suggested rules fails, `setVisibility` isn't called and the error shows (the old dialog test "changes nothing when saving the suggested rules fails").
   - N > 0 shows "Friends see N of your M games." and no Share button.
   - Unsaved rules with N > 0 show the titles-only line, and Choose what they see calls `openSettings("sharing")`.
   - Public profile shows "Visitors see K of your M games."; private shows the line, and Profile settings calls `openSettings("profile")`.
   - "Change all 3 games" → Make all Public → confirm wording → `setVisibility` called with `"public"` (the old bulk test).
   - M = 0 shows "Nothing in this library yet." and no buttons.
3. `PeopleView.test.tsx`:
   - Edit card opens the editor in place (`CardEditor`'s "Save card" appears; no `role="dialog"`), and Done closes it.
   - Saving a featured stat change updates your own card (call `own.reload` through `onSaved`).
   - Your own card with nothing shared shows "Nothing shared yet".
   - Existing tests still pass.
4. `CardEditor.test.tsx`: `onSaved` is called after a successful save, and not after `not_found`.
5. Run `MSYS_NO_PATHCONV=1 npm run verify -- --db --path "/games/?view=people"`, on desktop and with `--mobile`.
   - `verify` signs in as its own user, so it has no friends. That's fine.
   - The status lines render, Edit card opens in place, and nothing overflows at 390px.
   - `MSYS_NO_PATHCONV` stops Git Bash from rewriting the path.

#### S9c: friends live in the People tab

✅ 2026-12-21. Done as planned. `FriendRequests` takes only `friendsApi`: the planned `c` prop would have been unused.

Fixed in review:
- The handle offer now follows the searched query, not the text being typed.
- It's hidden for someone who's already a friend or has a request pending.

A test covers both and fails on the old code. `npm run check`: 571.

Checked on `dev:local` as `demo@seed.test`:
- Requests shows Iván (Accept / Decline) and Julia (Cancel).
- `pablo_h` (private profile) gets Send request, then "Request sent to @pablo_h." Canceling it put the seed data back as it was.
- Ana's profile shows Friends and Remove friend; the first click asks "Remove?".
- Settings lists Account, Profile, Sharing, Appearance, Libraries.

**Goal:** friend requests and adding someone by handle happen on the People tab, and removing a friend happens on their profile page. Settings → Friends goes away.

**Files**
- `components/collection/people/PeopleView.tsx`, `PeopleView.test.tsx`
- `components/collection/people/FriendRequests.tsx` (new), `FriendRequests.test.tsx` (new)
- `components/profile/ProfilePage.tsx`, `ProfilePage.test.tsx`
- `components/settings/SettingsPage.tsx`, `SettingsSection.tsx`, `SettingsPage.test.tsx`
- Delete `components/settings/FriendsSection.tsx` and `FriendsSection.test.tsx`.

**Changes**
- **`FriendRequests({ friendsApi, c })`** (new, in `people/`), rendered by `People` as a section between "How friends see you" and "Friends":
  - Shown only when `friendsApi.friends` has pending entries; otherwise it renders nothing.
  - `<section aria-label="Requests">` with the same `heading` style, "Requests".
  - **Incoming first:** each one is a row in `FriendsSection`'s `row` style.
    - The row shows display name / `@handle` and "Wants to be friends".
    - It has **Accept** (accent) and **Decline** (secondary), with `aria-label`s "Accept @handle" and "Decline @handle".
    - They call `respond(userId, true / false)`.
  - **Then outgoing:** each row shows "Request sent", with **Cancel** (`aria-label` "Cancel @handle") calling `remove(userId)`.
  - Pending rows aren't links: the other person's profile may be private.
- **`FindPeople`: add by handle.**
  - A typed query is a handle when it matches `^@?[a-z0-9_]{3,20}$` once trimmed and lowercased.
  - After a search finishes (`results` not null), when the query is a handle and no result has that handle (yourself excluded), show a row under the results: "Not in public profiles? Send a request to @handle" with **Send request** (accent).
  - **Send request:**
    - Calls `friendsApi.request(handle)`.
    - Then shows a `role="status"` line in `FriendsSection`'s wording:
      - `pending` → "Request sent to @h."
      - `accepted` → "You and @h are now friends."
      - `not_found` → "No one has that handle."
      - `self` → "That's your own handle."
    - Disable the button while the request is running.
  - **Results:** "No public profiles match." stays, and the handle row shows under it when it applies. The existing results logic is unchanged.
- **`ProfilePage`'s `FriendButton`:**
  - When `entry.status === "accepted"`, replace the disabled "Friends" button with:
    - a muted "Friends" label;
    - a **Remove friend** button with `FriendsSection`'s arm-then-confirm (`dangerButton(armed)`: first click "Remove friend", which turns into "Remove?"; blur disarms; the second click runs `remove(profile.userId).then(onChanged)`).
  - Use `useFriends`'s `remove`.
- **Settings:**
  - Remove the `friends` entry from `SettingsKey` and `SETTINGS_SECTIONS`, the Friends section render, and its filter case in `SettingsPage`.
  - Update `SettingsPage`'s header comment.
  - An old `#friends` hash falls back to the first section, which the existing `current` logic already does.
- **Delete** `FriendsSection.tsx` and its test after moving the cases still relevant to `FriendRequests.test.tsx` / `PeopleView.test.tsx` (see Verify).

**Don't**
- Change `useFriends`, `lib/sharing/store.ts` or the database.
- Make friend cards on the People tab anything but whole-card links (no remove button on them).
- Touch the sharing status or card editor (S9b).
- Use casts, `any` or `eslint-disable`.

**Verify**
1. `npm run check` passes; lint baseline stays `{}`.
2. `FriendRequests.test.tsx` (memory store, `useFriends`):
   - Incoming rows come before outgoing.
   - Accept turns an incoming request into a friend: the row leaves Requests.
   - Decline removes the row.
   - Cancel removes an outgoing request.
   - With no pending entries, nothing renders.
3. `PeopleView.test.tsx`:
   - The Requests section shows with an incoming request, and Accept moves that person into Friends.
   - Searching an exact handle of a private profile offers "Send request to @handle". Sending shows "Request sent to @h." and the request is in the store.
   - `not_found` and `self` show their messages.
   - A handle that's already among the public results doesn't get the extra row.
4. `ProfilePage.test.tsx`:
   - For an accepted friend, Remove friend asks first ("Remove?"), and the second click removes the friendship (store state).
   - Blur disarms it.
5. `SettingsPage.test.tsx`: no Friends section or nav entry.
6. Run `MSYS_NO_PATHCONV=1 npm run verify -- --db --path "/games/?view=people"` and the same with `--mobile`. Also run `npm run verify -- --db settings`.
7. The main session does the browser check as `demo@seed.test` in review:
   - Requests shows the seeded pending requests.
   - Searching an exact private handle offers Send request.
   - A friend's profile shows Remove friend.

