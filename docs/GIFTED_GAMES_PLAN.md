# Plan: gifted and Family Sharing games

Status: released 2027-01-01 (database, MCP and site).

**Goal:** record that a game was a gift or comes from a shared library (Steam Family and the like), and who it's from.

Most of it exists: "How I got it" (`source`) already has Gift, and `purchaseDate` already holds when you got it. Missing: Family Sharing as an option, and the person.

## Decisions

- **One more option, one new field.** `source` gains "Family Sharing". A new "From" field (`sourceFrom`, column `source_from`) holds a name, and shows only for Gift and Family Sharing. Changing to another option clears it.
- **From is plain text**, not a link to a friend's account: the person may not use the app. It offers up to 3 names used before, like Language.
- **The date** is the one there is. Its label changes from "Purchase date" / "Purchased" to "Date I got it" / "Got it".
- **Owned stays yours to set.** Picking an option doesn't change it. The Roulette's "Owned" filter keeps meaning that flag.
- **Money:** gifts and shared games aren't spending. Today a gift with a price counts as money spent; it won't any more, so the spending totals drop if you have any. The price stays on the game and in the Spending donut, as its own slice.
- **Private.** "From" names a person, so friends and visitors never see it, and there's no sharing switch for it. `source` isn't shared today either.
- **Losing access** (the owner leaves the family): clear "How I got it". No separate "no longer available" state.

## Steps

| Step | What | Who |
|---|---|---|
| G1 | Column and check, row mapping, `tests/db` | [opus] |
| G2 | Form, details, search, stats, MCP fields | implementer |
| G3 | Release: backup, migration, MCP, site | [opus], with the user's go-ahead |

### G1: storage [opus] ✅ (2026-12-31)

**Goal:** the database accepts "Family Sharing" and keeps who a game is from.

**Files:** a new migration (`npx supabase migration new games_source_from`), `supabase/functions/_shared/rows.ts`, `lib/db/types.ts` (generated), `tests/rows.test.ts`, `tests/db/personal.db.test.ts`, `tests/db/shared-views.db.test.ts`

**Changes**
1. Migration, in one transaction:
   ```sql
   alter table public.games
     add column source_from text,
     add constraint games_source_from_len check (length(source_from) between 1 and 100),
     drop constraint games_source_check,
     add constraint games_source_check check (source in ('Bought', 'Game Pass', 'Family Sharing', 'Pirated', 'Gift', 'Free'));
   ```
   RLS, grants and `games_shared` don't change. The view lists its columns, so it doesn't pick up the new one.
2. `rows.ts`, games: export `SOURCES` (the six values) and `SOURCES_FROM = ["Gift", "Family Sharing"]`. `oneOf("source", …)` uses `SOURCES`. Add `text("sourceFrom", "source_from", 100)`. A `post` sets `source_from` to null when `source` isn't in `SOURCES_FROM`, so the MCP can't leave a stale name.
3. Tests:
   - `rows.test.ts`: both new values round-trip; a name on a Bought game is dropped; a name is trimmed and cut at 100.
   - `tests/db`: the owner saves and reads a Family Sharing game with a name; an unknown source and a name over 100 characters are refused; another user and an anonymous visitor can't read `source_from` from `games`; `games_shared` has no `source_from`, for a friend with every field shared.

**Don't:** add `source_from` to `shareable_fields` or the views, or touch existing rows.

**Verify:** `npm run db:reset`, `npm run db:types`, `npm run test:db`, `npm run check`, then `npm run db:seed`.

### G2: the app and the MCP ✅ (2026-12-31)

**Goal:** you can set it, see it, search it, and the money stats leave it out.

**Files:** `config/collections/games.ts`, `lib/collection/stats.test.ts`, `components/collection/ItemModal.feature.test.tsx`, `supabase/functions/_shared/backlog-tools.ts` (only `FIELD_HINTS`), `supabase/functions/_shared/collections.json` (generated), `tests/mcp.test.ts`

**Changes**
1. `games.ts`, form: the `source` options come from `SOURCES`. After that group, a new one under More details:
   ```ts
   { cols: 1, more: true, showWhen: { field: "source", in: SOURCES_FROM }, fields: [{ key: "sourceFrom", label: "From", kind: "combo", placeholder: "Who it's from", suggestMax: 3 }] }
   ```
   `fieldsHiddenBy` already clears it when the option changes. Add `sourceFrom` to `textFields`. Relabel `purchaseDate` to "Date I got it".
2. `games.ts`, details: `{ key: "sourceFrom", label: "From", kind: "text", empty: "—", showWhen: … }` after "How I got it". Relabel "Purchased" to "Got it". Add `sourceFrom` to `searchFields`. The "How I got it" filter row picks up the new option by itself.
3. `games.ts`, stats: one constant `NOT_PAID = ["Game Pass", "Family Sharing", "Pirated", "Gift"]` replaces the six `["Game Pass", "Pirated"]` lists. The Spending donut gains two slices, "Gift" and "Family Sharing", in two `oklch()` colours unlike the three there; its centre keeps showing only what was paid.
4. MCP: `FIELD_HINTS` for `games.source` (say what Gift and Family Sharing mean) and `games.sourceFrom` ("Who gave it or shares it with me"). Run `npm run mcp:schemas`.
5. Tests: a gift and a shared game with prices are left out of spent, cost per hour and spending by year, and are in their own slices; the From field shows for the two options, suggests used names, and clears on Bought; searching a name finds the game; the MCP adds and updates a Family Sharing game with a name, and an update to Bought drops the name.

**Don't:** change `derive`, the Owned flag, the sharing settings, or the share image's default fields.

**Verify:** `npm run check`; `npm run verify -- --db games`; `npm run verify -- --mobile games`. On `dev:local`: add a gift with a name and a price, edit it to Bought and back, search the name, and open Stats.

Changed in review: field descriptions in the MCP said "Only when … is undefined" for conditions with a list (also on movies); they now name the options.

Added 2026-12-31: the form and the MCP offer 8 platforms instead of 17 (GOG, EA app, Ubisoft Connect, Battle.net, itch.io, Xbox One, PlayStation 4, iOS and Android are out). The `platforms` table keeps them all, and a game saved with one keeps its button.

### G3: release [opus] ✅ (2027-01-01)

Each part needs the user's go-ahead.

1. Backup: `scripts/backup-db.ps1`. Check the files and row counts.
2. Read-only, before the change: how many games are Gift with a price, so the drop in the spending totals is no surprise.
3. `npx supabase db push --linked --dry-run`, then for real.
4. Deploy the MCP straight after, then the site. Order matters: an old MCP or an old open tab doesn't know "Family Sharing", and saving such a game there would move the value to `extra`. So add the first ones after all three are out and open tabs are reloaded.

Changed 2027-01-01, after release: Free games no longer count as spent either, and have their own slice.

## Later

- A "From" list in Stats (who gave you the most).
- Pick a friend's account as the person.
- The same for books.
