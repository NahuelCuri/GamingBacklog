# Plan: a palette per library

Status: in progress on `feat/palettes` (started 2026-12-30).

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

### C2. One place for library colours

- Remove `LIBRARIES[].color`, `theme` from the collection configs and the transition's literals. The shell exposes the active palette and colour of each library, for the current mode.
- Stats and share images use `var(--accent)` instead of `cfg.theme.accent`. Check an exported image, not only the screen.
- **Status and chart colours in `config/collections/*.ts` are fixed shades of the old accent** (found reviewing C1): on a pink Books library, "Finished", "Paused" and most chart bars would stay tan, and in light mode they are too pale. Replace each with a token:
  - values equal to a neutral token of that library's palette (`#948873` = muted, `#d8ccbb` = text2, `#453d30` = dim2…) become that token;
  - in-between shades (`#5b9e73`, `#b08a5a`, `#7d82c0`…) need a new middle accent token in every palette, dark and light, with contrast checked. The existing palettes keep today's dark values where the token allows.
  - expense reds stay red (`--neg`).
- The library switcher keeps the dark-mode colours: its button stays dark in light mode.
- Don't touch the trip map and the trip status colours: the map is always dark, and "Confirmed" teal is a status, not the theme.

### C3. [opus] `library_palettes` table and store

- Migration: `user_id` (references `auth.users`, cascade), `collection` (the five libraries), `palette` (`^[a-z]{2,20}$`), `updated_at`; primary key `(user_id, collection)`. RLS in the same migration: only the owner reads and writes; anonymous gets nothing.
- `lib/palettes/store.ts`: load, set one, set all, reset.
- `tests/db`: owner, other user, anonymous, a bad library and a bad key.

### C4. The picker

- Settings → Appearance: under Theme, a row per visible library with its name, a small preview in its palette, and the 8 swatches as a radio group (arrow keys, names read aloud, a check on the chosen one, not colour alone).
- Each row has "Apply to all"; "Reset colours" shows when anything differs from the defaults.
- Applies on click. If saving fails, it goes back to the previous palette and says so.
- Other open tabs follow, as the theme does.
- Verify on `dev:local`: every palette in dark and light, desktop and phone, sign out and in as another user, reload without a flash of the old colour.

## Release

C3 adds a table, so production needs a backup, then `supabase db push`, then the app, each with the user's go-ahead. Until the table exists the app must still open: a failed load keeps the device copy or the defaults.

## Later

- Custom accent colour, with the contrast corrected automatically.
- The trip map's district colour following the palette.
- Tinted light backgrounds per palette.
- Raising the contrast of `--dim`.
