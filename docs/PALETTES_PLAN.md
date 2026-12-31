# Plan: a palette per library

Status: C1–C4 built on `feat/palettes` (2026-12-31), not released. The release needs the `library_palettes` migration.

**Goal:** in Settings → Appearance, pick a colour palette for each library (Games, Books, Movies, Expenses, Trips) from a fixed set. The choice follows the account to other devices. Every palette is readable in dark and light.

## Decisions

- **Ready-made palettes, no free colour picking.** A custom accent can come later.
- **Per library**, with "Apply to all" for people who want one colour everywhere. Two libraries may share a palette.
- **Dark/light stays a separate switch**, saved per device as today. Each palette has values for both.
- **You see your own palettes everywhere**, also on a friend's profile. Signed-out visitors see the defaults. Palettes are private: nobody else can read your choice.
- **Home, Settings and sign-in stay neutral.** Home tiles, the library switcher and the page transition use each library's chosen colour.
- **Defaults are today's colours** (user's rule: each library's current colours become a palette, and that palette is its default), so nobody's dark mode changes on release.

## What exists (2026-12-30)

- `app/globals.css`: dark tokens per library under `:root[data-collection="…"]`; light mode has one neutral set for all libraries and keeps the dark accents, except trips.
- `useCollectionTheme(key)` sets `<html data-collection>`; used by `CollectionPage`, `TripsRoute`, `ProfilePage` and the dev preview.
- Library colours are repeated in `LIBRARIES[].color` (`config/libraries.ts`), `theme` in each `config/collections/*.ts`, and literals in `ShellProvider.tsx` (transition).
- Readers of those copies: `LibraryPicker`, `LibraryFab`, `LibrariesSection`, `ShellProvider`, and `cfg.theme.accent` in `StatsView` and `ShareImageDialog`.
- **Existing problem:** light mode uses the pale dark-mode accents as text. Contrast on white is 1.5:1 (games), 1.9:1 (books), 2.1:1 (movies) and 1.7:1 (expenses); readable text needs 4.5:1. Trips was already fixed (4.8:1). This plan fixes the others, so **light mode will look different: darker accents**.

## Palettes

| Key | Name | Origin |
|---|---|---|
| `mint` | Mint | Games today |
| `sand` | Sand | Books today |
| `iris` | Iris | Movies today |
| `sky` | Sky | Expenses today |
| `teal` | Teal | Trips today |
| `pink` | Pink | new |
| `gold` | Gold | new, yellow |
| `graphite` | Graphite | new, no hue |

No red or coral: it would read as `--neg` (expenses, errors, delete).

## Design

- **One source:** `config/palettes.ts` holds every palette's tokens. `paletteCss()` turns them into CSS that `app/layout.tsx` renders in a `<style>` in `<head>`. The `data-collection` colour blocks leave `globals.css`.
- **Selectors** match `[data-palette="x"]` on `<html>` or on any element inside it, for dark and for light, so Settings can show a small preview in a palette without changing the page.
- **Light** palettes set `--accent`, `--accent2` and `--onAccent` only; the light neutrals stay shared.
- **`data-collection` stays** on `<html>` as the library marker; `data-palette` is set next to it.
- **Storage:** new table `library_palettes`, one row per library that differs from its default; "back to default" deletes the row. The database checks only the key's shape, so adding a palette needs no migration, and the app falls back to the default for a key it doesn't know.
- **Device copy:** `backlog:palettes:<uid>` in localStorage is read first, so the page opens in the right colours. The account's values replace it once loaded.

## Steps

### C1. Palette tokens and contrast test ✅ 2026-12-30

Added in review: `--fab-accent`, the dark accent also in light mode, for the library button, which stays dark there.

**Goal:** the colours of each library come from `config/palettes.ts`. Dark mode looks exactly as before; light mode gets darker, readable accents. No picker yet.

**Files:** `config/palettes.ts` (new), `config/palettes.test.ts` (new), `app/layout.tsx`, `app/globals.css`, `components/shell/useCollectionTheme.ts`, `components/shell/useCollectionTheme.test.tsx` (new).

**Changes**

1. `config/palettes.ts`, pure, no React:
   - `export type PaletteKey = "mint" | "sand" | "iris" | "sky" | "teal" | "pink" | "gold" | "graphite"`.
   - `Palette = { key: PaletteKey; name: string; dark: DarkTokens; light: LightTokens }`. `DarkTokens` has the 16 tokens the `data-collection` blocks set today (`bg surface card topchip inset chip chip2 text text2 text3 muted2 muted dim dim2 accent2 accent`) plus `onAccent`. `LightTokens` is `accent accent2 onAccent`.
   - `export const PALETTES: Palette[]` in the order of the table above, and `export const DEFAULT_PALETTE: Record<LibraryKey, PaletteKey>` (games mint, books sand, movies iris, expenses sky, trips teal).
   - Dark values of the first five: copy them from `globals.css` unchanged. Mint = the `:root` neutrals with the games accent. `onAccent` is `#0d0f0e`, teal `#06201e`.
   - Dark values of the new three:

     | Token | pink | gold | graphite |
     |---|---|---|---|
     | bg | `#110c0f` | `#0f0e09` | `#0d0e0f` |
     | surface | `#171115` | `#14130d` | `#121415` |
     | card | `#191317` | `#16150e` | `#141617` |
     | topchip | `#1a1418` | `#17160f` | `#151718` |
     | inset | `#130e11` | `#11100a` | `#0f1011` |
     | chip | `#281d24` | `#242115` | `#202325` |
     | chip2 | `#1d161a` | `#1a1810` | `#181a1c` |
     | text | `#efe6eb` | `#ecebe1` | `#e8eaeb` |
     | text2 | `#dccbd4` | `#d8d4be` | `#cbd0d4` |
     | text3 | `#c8b5bf` | `#c2bda6` | `#b8bdc1` |
     | muted2 | `#ae9aa4` | `#a5a089` | `#9ba0a4` |
     | muted | `#9a8791` | `#908b75` | `#8b9094` |
     | dim | `#6e5d66` | `#66624f` | `#5a5f63` |
     | dim2 | `#473a41` | `#423f31` | `#3a3e41` |
     | accent2 | `#f6cfe0` | `#efe4b4` | `#dde1e4` |
     | accent | `#f2a3c7` | `#e6cf73` | `#c6ccd1` |
     | onAccent | `#0d0f0e` | `#0d0f0e` | `#0d0f0e` |

   - Light values, `onAccent` always `#ffffff`:

     | | mint | sand | iris | sky | teal | pink | gold | graphite |
     |---|---|---|---|---|---|---|---|---|
     | accent | `#28754a` | `#8a6028` | `#565cae` | `#1f7080` | `#28766f` | `#b03a78` | `#7d6510` | `#565e64` |
     | accent2 | `#1e5c39` | `#6d4a1c` | `#434891` | `#175866` | `#1f6b65` | `#8f2b5f` | `#62500c` | `#40474c` |

   - `export function paletteCss(): string`: two rules per palette, declaring `--<token>` for each token:
     - dark: `:root:not([data-theme="light"])[data-palette="x"], :root:not([data-theme="light"]) [data-palette="x"]`
     - light: `:root[data-theme="light"][data-palette="x"], :root[data-theme="light"] [data-palette="x"]`
2. `app/layout.tsx`: render `<style dangerouslySetInnerHTML={{ __html: paletteCss() }} />` in `<head>`.
3. `app/globals.css`: delete the five `:root[data-collection="…"]` blocks and the light trips override. The `:root` neutrals, the light neutrals and the no-library light accent stay. Light `--muted` becomes `#687069`. Update the header comment and the "Light swaps…" comment to describe the new arrangement.
4. `useCollectionTheme(key)`: also set `dataset.palette = DEFAULT_PALETTE[key]`, and clear both on unmount only when the library marker is still its own.
5. Tests:
   - `palettes.test.ts`: a small WCAG contrast helper inside the test. For each palette: dark `accent`, `accent2` and `muted` on `bg` and `card` ≥ 4.5; dark `text` on `bg` and `card` ≥ 7; `onAccent` on `accent` ≥ 4.5 in both modes; light `accent` and `accent2` on the light `--bg` and `--card` ≥ 4.5. Read the light neutrals out of `globals.css` rather than repeating them, and check light `--muted` ≥ 4.5 and `--text` ≥ 7 on them too. Also: keys are unique, every library's default exists, `paletteCss()` has both rules for every palette.
   - `useCollectionTheme.test.tsx`: sets both attributes, switches when the key changes, clears both on unmount.

**Don't:** touch `LIBRARIES[].color`, the collection configs' `theme`, `ShellProvider` or any other component (C2); change any dark value of the first five palettes; add a picker or storage; loosen a contrast threshold (if one fails, stop and report it).

**Verify:** `npm run check`, then `npm run verify -- games books movies expenses trips`, then `git checkout tsconfig.json` if verify rewrote it.

`--dim` is not in the test: it is about 3:1 today in every library, and changing it is a separate job.

### C2. Every library colour follows the palette ✅ 2026-12-30

Also done: the export-backup dialog's library dots (missed in the list below), and an empty donut's ring, which was white on white in light mode.

**Goal:** no screen reads a library colour from anywhere but `config/palettes.ts`, so switching a palette recolours all of it. Dark mode with the default palettes looks the same as today, apart from the small shifts listed under "Accepted dark changes".

**Changes**

1. **Two more tokens in every palette, dark and light:** `accent3` (deeper: status dots, chart bars, donut segments) and `accent4` (softer: small text and secondary bars).

   | | mint | sand | iris | sky | teal | pink | gold | graphite |
   |---|---|---|---|---|---|---|---|---|
   | dark accent3 | `#5b9e73` | `#b08a5a` | `#7d82c0` | `#5a9ba3` | `#41877f` | `#b96a90` | `#a8954a` | `#868d93` |
   | dark accent4 | `#7fb894` | `#c3a878` | `#9a9ed0` | `#7fbac1` | `#70b3ac` | `#d08cad` | `#c4b266` | `#a5acb2` |
   | light accent3 | `#3f8a5e` | `#a27a45` | `#7277c4` | `#3b8a99` | `#3f8f88` | `#c65b93` | `#978032` | `#767e85` |
   | light accent4 | `#3a7552` | `#80633c` | `#5f64a6` | `#33717d` | `#33756f` | `#a5487a` | `#766329` | `#5f676d` |

   Contrast test, in both modes, on `bg` and `card`: `accent3` ≥ 3 (graphics, not text), `accent4` ≥ 4.5.
2. **`app/globals.css`:** in `:root`, `--accent3: var(--accent); --accent4: var(--accent);` for pages without a palette. New `--note: #e0b86a`, light `#8a5f10` (hints and warnings that aren't errors), exposed to Tailwind as `--color-note`. Light `--neg` becomes `#ae4d48`. The contrast test covers light `--neg` and `--note` ≥ 4.5 on the light `bg` and `card`.
3. **`config/collections/*.ts`:** remove the `theme` block (and `Theme` / `theme` from `lib/collection/types.ts`), and replace every fixed colour. Write tokens as plain `var(--x)`: the hex fallbacks in `var(--accent,#9ce6b0)` go too.
   - games: `#5b9e73` and `#6f9a7d` → accent3; `#7fb894` → accent4; `#8b938d` → muted.
   - books: `#b08a5a` → accent3; `#c3a878` → accent4; `#948873` and `#8a7a5a` → muted; `#d8ccbb` → text2; `#c3b6a4` → text3; `#6f6250` → dim; `#453d30` → dim2; the "Dropped" text `#6b5f4d` → muted.
   - movies: `#7d82c0` → accent3; `#9598b0` → muted2; `#83879c` → muted; `#cccedd` → text2; `#b7b9cc` → text3; `#565a72` → dim, but → muted where it is `text`; `#383b4c` → dim2; `#8a6f8f` → muted as `negColor`, accent4 as `barColor`.
   - expenses: `#d98f8f` and `#e2b0b0` → neg.
   - the hollow rings (`inset 0 0 0 1.5px #…` in `glow`) → `var(--dim)`.
   - **Every `oklch()` colour stays**, here and in `lib/collection`, `lib/spending.ts`, `ShareImageDialog` and `StatWidget`: they tell categories apart (bought, pirated, money, accounts, spending categories) and must not move with the palette.
   - Any other fixed colour not listed here: stop and ask.
4. **`{accent}`:** the donut segments that use the `{accent}` placeholder use `var(--accent)` directly. Remove `accent` from `StatsContext`, the `accent` parameter of `shareModules`, and the arguments passed for them.
5. **`lib/collection`:** `share.ts` `#5b9e73` → `var(--accent3)`, `#7fb894` → `var(--accent4)` (they are green in every library today); `library.ts` and `months.ts` `#d98f8f` → `var(--neg)`.
6. **`#e0b86a`** in `CollectionHeader`, `Goal`, `ItemModal`, `LibraryView` and `StatsView` → the `note` token (`text-note`, `border-note/35`, `bg-note/8`).
7. **`lib/trips/model.ts`:** only the budget colour (`raw > 100 ? … : TRIP_ACCENT`) → `var(--accent)`. `TRIP_ACCENT` stays for the map, which needs a real colour.
8. **Library colours outside a library's own pages:**
   - `config/palettes.ts` exports `NEUTRAL: Record<ThemeMode, { bg: string; accent: string }>` (dark `#0d0f0e` / `#d6d8d6`, light `#f2f4ef` / `#7c847e`; a test checks they equal `globals.css`) and `libraryColors(palettes: Record<LibraryKey, PaletteKey>, mode: ThemeMode): Record<LibraryKey, LibraryColors>` with `LibraryColors = { accent: string; onDark: string; bg: string }`. `accent` is for the mode, `onDark` is always the dark accent, `bg` is the palette's dark bg or the light neutral bg.
   - `components/shell/useLibraryColors.ts` (new): `useLibraryColors()` returns that for `DEFAULT_PALETTE` and the current mode (`useSyncExternalStore(subscribeTheme, readTheme, () => "dark")`), memoised. Not part of `useShell`: many tests mock it. C4 will feed it the user's choice.
   - Remove `LIBRARIES[].color` and `LIBRARY_ICON_COLOR`. `LibraryPicker` and `LibrariesSection` use `accent`; the small buttons in `LibraryFab` use `onDark`, on a button that is always dark; `ShellProvider`'s `WipeOverlay` uses `accent` and `bg`, and `NEUTRAL` for home. `LibraryFab`'s "All libraries" uses `NEUTRAL.dark.accent`. `TRIPS_BG` goes. The wipe's thin `bar` colours stay.
   - `LibraryPicker`'s hover wash keeps the hovered library's key in state, not its colour, so it follows a theme change.
9. **A test that keeps it this way** (`config/palettes.test.ts`): no `#rgb`/`#rrggbb` or `rgb(` in `config/collections/*.ts`, `config/libraries.ts`, `lib/collection/*.ts` (tests excluded). If a remaining use there is legitimate, stop and report it.

Update existing tests and snapshots that name the old colours to the tokens; don't weaken what they check.

**Accepted dark changes:** trips' home tile icon and switcher icon take the trips accent instead of a lighter teal; Movies' "longest in backlog" bar and its below-IMDb bars; Books "Paused" dot and "Dropped" text; the hollow rings; expense value text.

**Don't:** touch the trip map, trip status and card-type colours, trip covers, `lib/admin.ts`, `app/dev`, or `components/ui/Modal.tsx`'s Switch; add a picker, storage or database code; change any existing palette value.

**Verify:** `npm run check`; `npm run verify -- games books movies expenses trips`; open Stats for games, books and movies in dark and light and look at the bars and donuts; export a share image from Stats (html-to-image) and confirm its colours are right, not black or missing. `git checkout tsconfig.json` if verify rewrote it.

### C3. [opus] `library_palettes` table and store ✅ 2026-12-30

**Goal:** the account can remember a palette per library. Nothing on screen uses it yet (C4). Built by the main session: it is a new table with RLS.

**Files:** a new migration (`npx supabase migration new library_palettes`), `lib/db/types.ts` (generated), `lib/palettes/store.ts`, `lib/palettes/store.test.ts`, `lib/palettes/usePaletteStore.ts`, `tests/db/library-palettes.db.test.ts`, and `eslint.config.mjs` (the folder joins the data layer; UI may not import `supabasePaletteStore`).

**Changes**

1. Migration, in one transaction:

   ```sql
   begin;

   -- The palette someone picked for a library. No row = that library's default,
   -- which lives in the app (config/palettes.ts), as do the palettes themselves:
   -- the check is only on the key's shape, so adding one needs no migration.
   create table public.library_palettes (
     user_id    uuid not null references auth.users on delete cascade,
     collection text not null check (collection in ('games', 'books', 'movies', 'expenses', 'trips')),
     palette    text not null check (palette ~ '^[a-z]{2,20}$'),
     updated_at timestamptz not null default now(),
     primary key (user_id, collection)
   );

   create trigger library_palettes_set_updated_at before update on public.library_palettes
     for each row execute function public.set_updated_at();

   -- Private: only the owner reads or writes. No anon access at all.
   alter table public.library_palettes enable row level security;

   create policy library_palettes_own on public.library_palettes
     for all to authenticated
     using (user_id = (select auth.uid()))
     with check (user_id = (select auth.uid()));

   revoke all on public.library_palettes from public, anon, authenticated;
   grant select, insert, update, delete on public.library_palettes to authenticated;

   commit;
   ```

   Why not a column on `library_settings`: that table only takes the three shareable libraries and carries `default_visibility`, which must not exist for expenses.
2. `lib/palettes/store.ts`:
   - `export type PaletteChoices = Record<LibraryKey, PaletteKey>` (always complete: defaults filled in).
   - `export interface PaletteStore { load(): Promise<PaletteChoices>; save(changes: Partial<PaletteChoices>): Promise<void> }`.
   - `load` starts from `DEFAULT_PALETTE` and applies the rows it recognises. An unknown library or palette key (written by a newer version of the app) is skipped, not an error.
   - `save` sends only what changed: upserts the libraries whose palette differs from the default (`onConflict: "user_id,collection"`), then deletes the rows of those set back to their default. "Apply to all" and "Reset colours" are both one `save`. An empty change sends nothing. Errors throw.
   - `supabasePaletteStore(sb: DB, uid: string): PaletteStore`, always filtering by `user_id` as well as relying on RLS.
   - An `isPaletteKey(v: unknown): v is PaletteKey` guard goes in `config/palettes.ts`; C4 uses it for the device copy too.
3. `lib/palettes/usePaletteStore.ts`: `usePaletteStore(): PaletteStore | null`, built like `useSharingStore` (null when signed out or without a database).
4. `store.test.ts`, with a stubbed client as in `lib/sharing/store.test.ts`: defaults with no rows; known rows applied; unknown keys skipped; `save` splits upserts and deletes; empty `save` sends nothing; an error throws.
5. `tests/db/library-palettes.db.test.ts`:
   - the owner inserts, changes and deletes; `updated_at` moves; all five libraries are accepted;
   - another user, **a friend** and a user viewing **a public profile** read no rows, and can't insert for, update or delete the owner's;
   - the owner can't move a row to another user;
   - anonymous is denied select, insert, update and delete;
   - a bad library (`wines`) and bad keys (empty, uppercase, `a;b`, 21 letters) are refused with `23514`;
   - deleting the user deletes the rows;
   - `supabasePaletteStore` against the real table: load, save two, reset one, load again.

**Don't:** push the migration to production, add palettes to any `*_shared` view or to the MCP server, or make them readable from a profile.

**Verify:** `npm run db:reset` (it empties the local database: re-run `npm run db:seed` afterwards), `npm run db:types`, `npm run test:db`, `npm run check`.

### C4. The picker ✅ 2026-12-31

**Goal:** Settings → Appearance lets the user pick a palette per visible library. The choice applies at once everywhere, is saved to the account, opens without a flash on this device, and follows in other tabs.

**Files:** new `lib/palettes/sync.ts`, `lib/palettes/sync.test.ts`, `lib/palettes/usePalettes.tsx` (+ its test), `components/settings/PalettePicker.tsx`, `components/settings/PalettePicker.test.tsx`; edits to `lib/palettes/store.ts`, `components/shell/useCollectionTheme.ts` (+ its test), `components/shell/useLibraryColors.ts`, `components/settings/AppearanceSection.tsx`, `components/settings/SettingsPage.tsx` (one description), `app/providers.tsx`.

**Changes**

1. `lib/palettes/store.ts`: export `toChoices(rows: Iterable<readonly [library: string, palette: unknown]>): PaletteChoices`: starts from a copy of `DEFAULT_PALETTE` and applies the pairs it recognises. `load` uses it; the device copy will too.
2. `lib/palettes/sync.ts`, no React: one user's choices, on this device and in the account.
   - `export const palettesKey = (uid: string) => "backlog:palettes:" + uid`.
   - `export interface PaletteState { choices: PaletteChoices; error: boolean }`.
   - `export interface PaletteSync { get(): PaletteState; subscribe(cb: () => void): () => void; start(): () => void; choose(changes: Partial<PaletteChoices>): void }`.
   - `export function paletteSync(uid: string | null, store: PaletteStore | null): PaletteSync`.
   - Holds `saved: PaletteChoices` (what the account is believed to hold; starts as the device copy, else the defaults) and `pending: Partial<PaletteChoices>` (picked, not saved yet). `choices` is always `{ ...saved, ...pending }`. `get()` returns the same object until something changes (`useSyncExternalStore` needs that).
   - Device copy: the complete `choices` as JSON under `palettesKey(uid)`, through `lib/storage.ts`, read with `readJSON` + `toChoices`. Written on every change of `choices` made here. Nothing is read or written with a null `uid`.
   - `start()`: listens to `storage` events for its key (another tab wrote it: `saved` becomes that copy; a removed or unreadable copy is ignored; don't write it back) and loads from the store: on success `saved` is the result, on failure it stays as it is, silently. Returns a stop function that removes the listener; a load that finishes after stop is ignored. Must be safe to start, stop and start again (Strict Mode).
   - `choose(changes)`: clears `error`, merges into `pending`, notifies, then saves. Without a store (signed out, dev preview) it merges into `saved` and is done.
   - Saving is one loop at a time, so quick clicks can't arrive out of order: wait for the load in flight, if any; while `pending` isn't empty, take a copy as the batch, `await store.save(batch)`, move the batch into `saved`, and drop from `pending` the keys whose value is still the batch's. On an error: `pending = {}`, `error = true`, `saved` = a fresh `store.load()` if that works (half of a save may have gone through), else unchanged. A save keeps going after stop.
   - No floating promises: the loop handles its own errors.
   - `start()` also remembers the user (`backlog:palettesLast`; removed when `uid` is null). While auth is still `"loading"`, the provider uses `lastPaletteUser()`, since library pages render before the session is confirmed and would flash the defaults. (Found in review.)
3. `lib/palettes/usePalettes.tsx`, client: `PaletteProvider` makes the sync with `useMemo` from `useAuth()`'s user id and `usePaletteStore()`, starts it in an effect, and reads it with `useSyncExternalStore` (server snapshot: the defaults, no error). `usePalettes(): { choices: PaletteChoices; error: boolean; choose(changes: Partial<PaletteChoices>): void }`. The context's default value is the defaults with a `choose` that does nothing, so components rendered without the provider (many tests) keep working.
4. `app/providers.tsx`: `<PaletteProvider>` inside `AuthProvider`, around `ShellProvider`.
5. `useCollectionTheme(key)` sets `data-palette` from `usePalettes().choices[key]` and follows changes while mounted. `useLibraryColors()` passes `choices` instead of `DEFAULT_PALETTE`.
6. `components/settings/PalettePicker.tsx`, shown by `AppearanceSection` under the Theme row (`mt-[9px]`, same gap between rows). One card per **visible** library (`useShell().libs`, in `LIBRARIES` order), in the style of the Theme row:
   - First line: a small `aria-hidden` preview, the library's label, the chosen palette's name in `text-muted`, and at the right a text button "Apply to all".
   - The preview is a box of about 56×40 with `data-palette={chosen}`, so the CSS tokens inside it are that palette's: `bg-bg`, a border, a short line in the text colour and one in `muted`, a small accent pill and a status dot in `accent3`. No colour values in the file.
   - Second line: `role="radiogroup"` with `aria-label="<Library> palette"` and 8 `role="radio"` buttons in `PALETTES` order, each with `data-palette={p.key}`, `bg-accent text-on-accent`, round, 32px, `aria-label` and `title` = the palette's name, `aria-checked`. The chosen one shows a check icon (reuse one from `components/icons` or `components/ui/Tick.tsx`) and a ring with a gap. They fit on one line on a 390px phone. A visible `focus-visible` style that differs from the chosen ring.
   - Keyboard: one tab stop per group (the chosen one). Right/Down and Left/Up move, wrap, focus and pick.
   - "Apply to all" sets that palette on all five libraries, hidden ones too. It is `aria-disabled` (dimmed, does nothing) when they already all have it. Its accessible name starts with its text and says which library: "Apply to all: Games colours".
   - Under the rows, "Reset colours" as a text button, `aria-disabled` when all five are at their default. (Disabled rather than hidden, so keyboard focus isn't lost after using them.)
   - When `error`: a `role="alert"` line in `text-neg`: "Couldn't save your colours, so they're back to how they were. Check your connection and try again."
7. Text: the Appearance section's description becomes "Dark or light, and the colours of each library."; the Theme row's becomes "Dark or light, on this device."; the picker needs no intro text.
8. Tests:
   - `sync.test.ts` (jsdom), with a fake store whose promises the test settles: device copy first, then the account's values and the copy updated; bad JSON, unknown libraries and unknown palettes in the copy; failed load keeps the copy with no error; a pick made before the load finishes survives it, and only that pick is saved; two quick picks end on the last and never overlap; failure reverts, sets `error`, fixes the device copy, and the next pick clears the error; another tab's change arrives; null uid touches no storage; start/stop/start.
   - `useCollectionTheme.test.tsx`: follows a change of palette while mounted.
   - `PalettePicker.test.tsx`, inside `PaletteProvider` and `ShellProvider`, mocks as in `SettingsPage.test.tsx`: a group per visible library, not for hidden ones; click checks it; arrow keys wrap and only one tab stop; Apply to all and Reset, both disabled states; a failed save shows the alert and goes back.

**Don't:** put colour values in components, use `localStorage` directly, change `config/palettes.ts` values, the migration or the store's `save`, or add a save button or toast.

**Verify:** `npm run check`, then `npm run verify -- settings home games` and `npm run verify -- --mobile settings`, and look at the Settings screenshots. The main session then checks on `dev:local`: palettes in dark and light, phone, a failed save, another tab, sign out and in as another user, and reload without a flash.

## Release

C3 adds a table, so production needs a backup, then `supabase db push`, then the app, each with the user's go-ahead. Until the table exists the app must still open: a failed load keeps the device copy or the defaults.

## Later

- Custom accent colour, with the contrast corrected automatically.
- The trip map's district colour following the palette.
- Tinted light backgrounds per palette.
- Raising the contrast of `--dim`.
- Checking the contrast of the `oklch()` category colours as text in light mode.
