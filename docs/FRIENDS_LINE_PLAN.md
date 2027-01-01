# Plan: friends on an item

Status: F1 to F3 released 2026-12-30. F4 and F5 built 2026-12-31, not released; no database change.

**Goal:** opening an item in your library shows a line about the friends who have it too, for example "Ana played this · Pablo is playing this", names underlined. Clicking a name shows that friend's version of the item.

No database change: everything comes from `<c>_shared`, which already returns only what each friend shares.

## Decisions

- **Where:** the expanded row in the Library tab (`ItemTable`), under the review. Not in the collapsed rows. Games, books and movies only.
- **Who:** accepted friends who share the item with you. Strangers with public profiles are left out.
- **Click (decided 2026-12-26):** a modal over your library, for a quick look: the friend's name, the title, and the fields they share (status, score, details, review). Escape, a click outside or Close shuts it, and the library is as you left it: same row open, same scroll, focus back on the name. A small "See their library" link → `/u/?h=<handle>&t=<collection>`.
- **Wording**, from the friend's status:

  | Library | In progress | Done | Backlog | Other / not shared |
  |---|---|---|---|---|
  | Games | is playing this | played this | has this in their backlog | has this |
  | Books | is reading this | finished this | has this in their backlog | paused / dropped this; has this |
  | Movies | is watching this | watched this | has this in their backlog | dropped this; has this |

  A status the friend doesn't share reads "has this", never a guess.
- **Several friends:** done first, then in progress, then the rest; up to 2 names, then "+N more", which shows them all.
- **No friend has it, loading, or an error:** no line. It's an extra, so it never shows an error.
- **Matching:** same title, ignoring case and spacing (`titleKey` in `lib/collection/draft.ts`, the rule behind "Possible duplicates"). Movies also need the same `type`. Books also need the same author when both sides have one. The app doesn't fill `igdb_id` yet; when it does, games should match on it first. Until then "Zelda: BOTW" and "Breath of the Wild" don't match.
- **Loading:** once per library, when the first row is opened, then reused. Not one query per row.

## Risks

- `sharedItemsOf` reads all friends' items in one unpaged query. The API caps the rows a query returns, so with many friends some items would be silently missing. F1 pages it, which also fixes the People tab.
- `Modal` is clipped under `<main>`'s transform (SHARING_PLAN, "To fix later"). The dialog opens from inside `<main>`, so F2 needs the portal fix first.

## Steps

| Step | What | Who |
|---|---|---|
| F1 | Data: page `sharedItemsOf`; matching and wording as pure functions in `lib/sharing/friendItems.ts`; a `useFriendItems` hook that loads on first use. Tests | implementer |
| F2 | `Modal` renders through a portal to `document.body`; check the existing dialogs | implementer |
| F3 | UI: extract the item detail from `SharedLibrary` so the profile and the dialog share it; the line in `ItemTable`; the friend item dialog. Tests, `verify`, a check with seeded people | implementer |
| F4 | Friends' scores in the line | implementer |
| F5 | The line in the Roulette result | implementer |

### F1: data ✅ (2026-12-30)

**Goal:** given your item, know which accepted friends share it with you and what the line says, from one load per library.

**Files:** `lib/sharing/store.ts`, `lib/sharing/friendItems.ts` (new), `lib/sharing/friendItems.test.ts` (new), `lib/sharing/useSharing.ts`, `lib/sharing/useFriendItems.test.tsx` (new), `lib/sharing/store.test.ts`, `lib/collection/draft.ts`, `tests/db/sharing-store.db.test.ts`.

**Changes**
1. `supabaseProfileReader.sharedItemsOf`: read pages in a loop: `.order("user_id").order("id").range(from, from + SHARED_PAGE - 1)` with `const SHARED_PAGE = 500` (below the API's row cap of 1000). Stop when a page has fewer than `SHARED_PAGE` rows. Everything else in it stays.
2. `lib/collection/draft.ts`: export `titleKey` unchanged (`lib/collection/index.ts` re-exports the file if it already does so with `*`; otherwise add it).
3. `lib/sharing/friendItems.ts`, pure:
   ```ts
   export interface FriendItem { friend: Friend; item: Item }
   /** Every friend's shared items, by `titleKey`. */
   export type FriendIndex = ReadonlyMap<string, FriendItem[]>;
   export function buildFriendIndex(cfg: CollectionConfig, friends: Friend[], items: Map<string, SharedItem[]>): FriendIndex
   export function friendsWith(c: SharedCollection, cfg: CollectionConfig, index: FriendIndex, mine: Item): FriendItem[]
   export function friendVerb(c: SharedCollection, status: unknown): string
   export const friendName = (f: Friend) => f.displayName || "@" + f.handle;
   ```
   - `buildFriendIndex`: only `accepted` friends; items with an empty title are left out.
   - `friendsWith`: empty title gives `[]`. Movies: `type` must be equal (trimmed, any case); a friend's item without a `type` doesn't match when mine has one, and the reverse. Books: when both have an author, they must be equal (trimmed, single spaces, any case). One entry per friend, the best-ranked one. Order by rank: done, in progress, the rest; then by `friendName` (`localeCompare`).
   - `friendVerb` follows the Wording table. Games: playing "is playing this", played "played this". Books: reading "is reading this", finished "finished this", paused "paused this", dropped "dropped this". Movies: watching "is watching this", completed "watched this", dropped "dropped this". All: backlog "has this in their backlog"; anything else, including a missing status, "has this". Verb and rank come from one table, so they can't disagree.
4. `useSharing.ts`:
   ```ts
   export interface FriendItemsApi {
     /** Null until loaded; stays null after an error. */
     index: FriendIndex | null;
     /** Loads once; more calls do nothing while loading or loaded. After an error the next call tries again. */
     load(): void;
   }
   export function useFriendItems(store: SharingStore | null, reader: ProfileReader | null, c: SharedCollection | null): FriendItemsApi
   ```
   Nothing is requested before `load()`. It reads `store.friends()`, then `reader.sharedItemsOf(c, acceptedIds)` (skipped when there are none: an empty index). `load` keeps its identity while `store`, `reader` and `c` are the same. Changing any of them drops the old index at once and a late answer for the old ones is ignored. No unhandled rejections. The returned object is memoized.
5. Tests:
   - `friendItems.test.ts`: case and spacing in titles; pending friends left out; movie types; book authors (both, one, different); two copies from one friend; order; every verb in the table; status not shared.
   - `useFriendItems.test.tsx` (memory stores, with spies): no request before `load`; two loads, one request; retry after an error; switching collection drops the index and ignores the late answer; no store does nothing.
   - `store.test.ts`: `sharedItemsOf` with a small fake client that returns 500 rows and then 3: all 503 come back, with the two ranges asked for. No `any` or `as unknown as`; if the typed client makes a fake impractical, skip this one, say so, and rely on the next.
   - `tests/db`: an owner with 501 or more shared games (insert in bulk with the admin client, delete with the test user) comes back complete and without repeats.

**Don't:** touch components, change `<c>_shared` or any migration, or show errors.

**Verify:** `npm run check`; `npm run test:db` (local Supabase must be running).

### F2: `Modal` through a portal ✅ (2026-12-30)

**Goal:** a `Modal` opened from inside `<main>` covers the whole window.

**Files:** `components/ui/Modal.tsx`, `components/ui/Modal.test.tsx` (new), `docs/SHARING_PLAN.md`.

**Changes**
1. `Modal` returns `createPortal(<the same overlay>, document.body)`. Modals are only opened by a click, so `document` is always there.
2. React events bubble through a portal to the React parents: the overlay's own `onClick` calls `e.stopPropagation()` before `onClose()`, so a click in the backdrop never reaches a row behind it. The panel's handler stays.
3. Tests: rendered inside a `transform`ed div, the dialog's overlay is a child of `document.body`; Escape and a backdrop click close it; a click on the backdrop or the panel doesn't reach a React parent's `onClick`; focus returns to the opener on close.
4. In SHARING_PLAN's "To fix later", mark the clipped backdrop as fixed here with today's date.

**Don't:** change `ShareShell`, the trip dialogs, `useDialog` or the look.

**Verify:** `npm run check` (the existing Goal, import and export dialog tests must still pass unchanged); `npm run verify -- games`.

### F3: the line and the friend's card ✅ (2026-12-30)

**Goal:** the line under the review, and the friend's card in a modal.

**Files:** `components/profile/SharedItem.tsx` (new, taken from `SharedLibrary.tsx`), `components/profile/SharedLibrary.tsx`, `components/collection/FriendsLine.tsx` (new), `components/collection/FriendItemDialog.tsx` (new), `components/collection/FriendsLine.test.tsx` (new), `components/collection/ItemTable.tsx`, `components/collection/CollectionContext.tsx`, `components/collection/CollectionPage.tsx`, `lib/sharing/links.ts` (new), `components/collection/people/PeopleView.tsx`.

**Changes**
1. `SharedItem.tsx`: move `CellView`, `blank` and `colEmpty` out of `SharedLibrary`, and the expanded part into `SharedItemDetail({ cfg, item, isMobile, id? })`. `SharedLibrary` uses them and looks the same.
2. `lib/sharing/links.ts`: `profileHref(handle, c)` moves here from `PeopleView`.
3. `CollectionCtx` gets `friendItems?: FriendItemsApi`. `CollectionPage` fills it with `useFriendItems(peopleAvailable ? sharing : null, reader, shareable collection or null)`.
4. `ItemTable`: an effect calls `friendItems?.load()` when `expandedId` is set. Under the review and above the buttons, when `built` and there is an index: `<FriendsLine item={g} />`.
5. `FriendsLine`: nothing when `friendsWith` is empty. Otherwise one wrapping paragraph (`mt-3 text-[12.5px] text-muted`): "Ana played this · Pablo is playing this · +2 more".
   - Names are buttons, underlined, `text-text2`, accent on hover, with `aria-haspopup="dialog"` and the label "See Ana's card for <title>". Long names wrap; they never widen the row.
   - Up to 2 entries, then a "+N more" button that shows the rest in place and moves focus to the first new name.
   - It holds which entry is open and renders `FriendItemDialog`.
   - It fades in if it arrives after the row is open (`play` from `lib/motion`, opacity only).
6. `FriendItemDialog({ c, cfg, entry, onClose })`: `Modal`, width 560, label "<name>'s card for <title>".
   - Head: the item's title as the friend wrote it (h2) with a close button (`closeButton`, "Close"), and under it the friend's name and `@handle` when they differ.
   - Then the table's columns other than the title that have data (`colEmpty`), each as a small label over `CellView`, wrapping. Not limited by `hideMobile`.
   - Then `SharedItemDetail`, without repeating a field already shown as a column (Genres in books): give `SharedItemDetail` an optional `skip: string[]` of field keys.
   - When nothing but the title is shared: "<name> only shares the title."
   - Foot: a "See their library" link to `profileHref(handle, c)`.
   - The review uses `RichText`, spoilers covered until clicked.
7. Tests (`FriendsLine.test.tsx`, through `ItemTable` or `LibraryView` with a context): the line shows after the first row opens and not before; none for a friend without the item, while loading, after an error, or without `friendItems` (expenses); 2 names and "+N more"; a click opens the dialog with status, score, details and the review, a spoiler covered; no field that isn't shared shows as empty; Escape closes only the dialog, the row stays open and focus is back on the name; the link's address. Existing `SharedLibrary` and People tests pass unchanged.

**Don't:** add the line to the roulette, the collapsed rows or the docked form; add a request per row; change what friends share.

**Verify:** `npm run check`; `npm run verify -- games books profile`, and the same with `--mobile`. The main session checks it on `dev:local` with the seeded people, at a wide window and at phone width.

Changed in review: a friend's review is headed "Review", not "My thoughts", in the card and on profiles.

### F4: scores in the line ✅ (2026-12-31)

**Goal:** the line says what friends thought: "Ana played this, 9/10 · Pablo is playing this".

**Files:** `lib/sharing/friendItems.ts`, `lib/sharing/friendItems.test.ts`, `components/collection/FriendsLine.tsx`, `components/collection/FriendsLine.test.tsx`

**Changes**
1. `friendItems.ts`: `export function friendScore(cfg: CollectionConfig, item: Item): string | null`. Reads `item[cfg.fields.score]` (`score` in games and books, `rating` in movies). A number gives `"9/10"` or `"7.5/10"`, 0 included; empty or not a number gives null. A score the friend doesn't share isn't in the item, so it's null too.
2. `FriendsLine`: after the verb, `, 9/10` when there is one, with the score in `text-text2 tabular-nums` and kept on one line. It shows whatever the friend's status is, and isn't part of the name button.
3. Tests: whole, half, zero, missing and non-numeric scores; movies read `rating`; the line with a score, without one, and with two friends where only one shares it.

**Don't:** change the order (done first, then name), show an average, colour the score, or change what friends share.

**Verify:** `npm run check`. On `dev:local` with the seed: a game a friend scored, and one whose owner doesn't share scores.

### F5: the line in the Roulette ✅ (2026-12-31)

**Goal:** when the Roulette picks something, you see which friends have it and what they thought, before deciding.

**Files:** `components/collection/RouletteView.tsx`, `components/collection/RouletteView.test.tsx` (new)

**Changes**
1. `spin` calls `friendItems?.load()` (from `useCollectionCtx`) once it isn't blocked. The reel runs for 4.8 s, so the friends are normally there when it stops, and it costs nothing when already loaded.
2. In the winner panel, between the review and the buttons: `<FriendsLine key={winner.id} item={winner} />` inside a `g-rise` wrapper, only when `friendItems?.index` exists. The key resets "+N more" for the next winner. Nothing shows with no friends, while loading or after an error, as in the Library.
3. Tests, with reduced motion so the spin is immediate: nothing is loaded before the first spin; the line shows for a winner a friend has and not for one nobody has; a name opens the friend's card and Escape returns to the same winner; no line without `friendItems`; spinning twice loads once.

**Don't:** put friends on the reel cards or in "Recent spins", filter the pool by friends, or change the spin.

**Verify:** `npm run check`; `npm run verify -- games books movies`. On `dev:local` with the seed: hand-pick one game a friend has, spin, open the card, close it, spin again; the same at phone width.

## Later

- Filter the Roulette pool by what friends liked.
