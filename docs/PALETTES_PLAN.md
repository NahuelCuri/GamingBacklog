# Plan: a palette per library

Status: planned 2026-12-30, not started.

**Goal:** in Settings → Appearance, pick a colour palette for each library (Games, Books, Movies, Expenses, Trips) from a fixed set. The choice follows the account to other devices. Every palette is readable in dark and light.

## Decisions

- **Ready-made palettes, no free colour picking.** A custom accent can come later.
- **Per library**, with "Apply to all" for people who want one colour everywhere. Two libraries may share a palette.
- **Dark/light stays a separate switch**, saved per device as today. Each palette has values for both.
- **You see your own palettes everywhere**, also on a friend's profile. Signed-out visitors see the defaults. Palettes are private: nobody else can read your choice.
- **Home, Settings and sign-in stay neutral.** Home tiles, the library switcher and the page transition use each library's chosen colour.
- **Defaults are today's colours**, so nobody's dark mode changes on release.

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
| `orchid` | Orchid | new, pink-purple |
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

### C1. Palette tokens and contrast test

- `config/palettes.ts`: `PaletteKey`, `PALETTES`, `DEFAULT_PALETTE: Record<LibraryKey, PaletteKey>`, `paletteCss()`. The five existing palettes copy their dark values exactly.
- `useCollectionTheme` also sets and clears `data-palette`, using the default for now.
- Test for every palette and mode: `accent` and `muted` on `bg` and `card`, and `onAccent` on `accent`, at least 4.5:1; `text` at least 7:1. The light `--muted` is 4.48:1 on the page background today and needs a slight nudge.
- `--dim` is not in the test: it is about 3:1 today in every library, and changing it is a separate job.
- Verify: dark screenshots of all five libraries match the ones before; light ones show the darker accents.

### C2. One place for library colours

- Remove `LIBRARIES[].color`, `theme` from the collection configs and the transition's literals. The shell exposes the active palette and colour of each library, for the current mode.
- Stats and share images use `var(--accent)` instead of `cfg.theme.accent`. Check an exported image, not only the screen.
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
