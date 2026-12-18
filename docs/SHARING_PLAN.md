# Plan: sharing with friends and the public

Status: planning. Nothing implemented.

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
| S7 | Trips: per-trip rules and settings, `trips_shared` / `trip_cards_shared` with date rounding | [opus] for the DB part |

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

### S3–S7

Expanded when their turn comes. Notes for them:
- **S3:**
  - `visibility` needs adding to `rows.ts` and the `Item` mapping. The column has no default after S1, and that's fine: an upsert that doesn't send it keeps the stored value, and an insert gets the library default.
- **S6:**
  - Static export: one route `/u/`, which reads `?h=` in the browser.
  - No FAB, no editing, no import.
- **S7:**
  - `trip_share_rules` / `trip_share_settings` and seeding `shareable_fields` for `trips` / `trip_cards`.
  - Co-editors (`trip_shares`) keep full access.
