# Plan: Settings as a page

Status: P1 and P2 done (2026-12-19, not released).

Settings is a modal today (`components/settings/SettingsModal.tsx`, rendered by `ShellProvider` while `settingsOpen`). It has grown (theme, profile, friends, libraries, admin usage) and no longer fits a 470px dialog. It becomes its own route, `/settings/`, and the modal goes away.

## Scope

- **New route `/settings/`**, behind `AuthGate`. Static export: `app/settings/page.tsx` → `out/settings/index.html`.
- **Not changing:** the public profile page `/u/?h=` (what friends and visitors see). Settings edits the profile; `/u/` shows it. They link to each other.
- **No database or RLS change.** Every section already saves through `lib/sharing`, `lib/prefs`, `lib/theme` and `lib/admin`.
- **Saving stays immediate** (switches save on click, text fields on blur/Enter). The modal's "Done" button goes; nothing needs a Save button.

## What exists (2026-12-19)

- `SettingsModal.tsx` (207 lines): header ("Settings" + `// email`), Appearance (theme segmented control), `ProfileSection`, `FriendsSection` (both only when `useSharingStore()` is non-null), Libraries (switch rows, at least one stays on), `AdminUsagePanel` (admin only), Done.
- `ProfileSection` / `FriendsSection` each render their own `<Eyebrow>` and `mb-5` wrapper.
- `useShell()` exposes `settingsOpen`, `openSettings()`, `closeSettings()`. Callers of `openSettings`:
  - Header chips (gear + email): `components/home/LibraryPicker.tsx:126`, `components/collection/CollectionHeader.tsx:161` (desktop) and its mobile overflow entry (`:86`), `components/shell/TopBar.tsx:22` (profile page), `components/trips/TripsHome.tsx:29`.
  - "Open Settings" buttons next to "your profile is private" notes: `components/profile/ProfilePage.tsx:206`, `components/trips/TripAudienceSharing.tsx:149`, `components/collection/sharing/LibrarySharingDialog.tsx:101`.
- Tests touching the modal: `components/shell/shell.test.tsx` ("theme" and "settings" describes open it via a test button); the three "Open Settings" tests assert `openSettings` was called.
- `ShellProvider.navigate()` only routes to libraries (with the wipe). Other routes use `router.push` or `<a href={withBase(...)}>`.
- `npm run verify` preview pages live in `app/dev/preview/page.dev.tsx` (`?c=`) and `scripts/verify.mjs` (`PREVIEW_PAGES`, `DB_PAGES`).

## Design

Match the home picker and the profile page: neutral palette (no `data-collection`), `TopBar`, the same card rows, Eyebrow labels, segmented controls and switches the modal uses today. No new colours, fonts or radii.

```
┌ TopBar: Backlog // settings ........................ [⚙ email] [Sign out] ┐
│                                                                            │
│  ← Back to Games                                                           │
│  Settings                                   (h1, 34/46px like home's h1)   │
│  // you@example.com · Changes save as you make them.   (mono, dim)         │
│                                                                            │
│  ┌ nav (sticky) ┐   ┌ content, max-w 640 ───────────────────────────────┐  │
│  │ Account      │   │ Account          h2 + one-line description        │  │
│  │ Profile      │   │  [row: email · Sign out]                          │  │
│  │ Friends      │   │ Profile                                           │  │
│  │ Appearance   │   │  [handle] [display name] [public switch]          │  │
│  │ Libraries    │   │  View public profile →                            │  │
│  │ Admin*       │   │ Friends …  Appearance …  Libraries …  Admin* …    │  │
│  └──────────────┘   └───────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

- **Container:** `mx-auto max-w-[1080px] px-[22px] pb-16` (as the profile page). Two columns from `md` (≥768px): nav `w-[180px] shrink-0 sticky top-6 self-start`, content `min-w-0 flex-1 max-w-[640px]`.
- **Page header:** date-line slot holds the back link (`font-mono text-[12px] text-dim hover:text-text`); `h1` uses home's classes (`m-0 text-[34px] leading-none font-bold tracking-[-.035em] md:text-[46px]`); subline `mt-3 font-mono text-[11px] text-dim`. Entrance uses home's `g-rise` with `--i` 0..2 (respecting reduced motion, as home already does).
- **Section:** `<section id="<key>" aria-labelledby="settings-<key>" className="scroll-mt-6 mb-9">`, heading `h2` styled like the modal's "Administration" title (`text-[15px] font-bold tracking-[-.01em]`), description `mb-4 text-[12.5px] text-muted`, then the existing rows (`rounded-xl border border-wd bg-card px-[14px] py-3`).
- **Nav, desktop:** a vertical list of links (`href="#<key>"`), `rounded-lg px-3 py-2 text-[13px] font-semibold text-muted hover:bg-wc hover:text-text`, current one `aria-current="true"` → `bg-wc text-text` with a 2px accent bar on the left. The current section follows scroll (IntersectionObserver) and the URL hash.
- **Nav, mobile (<768px):** the same links as a horizontal, scrollable row of chips, sticky under the TopBar, styled like the profile page's collection tabs (`rounded-[9px] border border-wf bg-chip px-3.5 py-1.5 text-[13px] font-semibold text-text2`, current → `border-transparent bg-accent text-on-accent`).
- **Header chip on this page:** the gear/email chip shows it's the current page (`aria-current="page"`, `border-accent text-text`).
- **Back:** "← Back to <Library>" returns to the page the user came from (pathname + search). Opened directly (no previous page), it reads "← Back to libraries" and goes home.

## Decisions

- **`openSettings(section?)` stays on `useShell()`** but navigates instead of opening a modal: `router.push("/settings/" + (section ? "#" + section : ""))`. Programmatic callers keep working; the "Open Settings" buttons pass `"profile"` so they land on the public switch.
- **Header chips become links** (`next/link` `<Link href="/settings/">`), so middle-click / open-in-new-tab work. `Link` adds the base path itself.
- **Return address lives in `ShellProvider`**: an effect records `pathname + location.search` whenever the route isn't `/settings/`; `settingsReturn` (`{ href, label }`) is exposed on the context. A ref plus state is enough; it doesn't need to survive a reload.
- **No wipe transition** into or out of Settings (that's the library-switch signature). The page's `g-rise` entrance is the transition.
- **Account section is new**: email (read-only, mono) and a Sign out button. It's the only addition beyond what the modal has.

## Steps

| Step | What | Who |
|---|---|---|
| P1 | Settings page beside the modal: split sections out, build the page, route, preview, tests | implementer |
| P2 | Switch over: `openSettings` navigates, chips become links, delete the modal, update tests | implementer |

### P1: build the Settings page ✅ (2026-12-19)

- **Goal:** `/settings/` renders every section with the design above. The modal still works and still opens from the headers (no user-visible change outside the new URL).
- **Files:**
  - new `components/settings/SettingsSection.tsx`
  - new `components/settings/AppearanceSection.tsx`, `LibrariesSection.tsx`, `AccountSection.tsx`, `AdminUsagePanel.tsx`
  - new `components/settings/SettingsNav.tsx`, `SettingsPage.tsx`, `SettingsRoute.tsx`
  - new `app/settings/page.tsx`
  - edit `components/settings/ProfileSection.tsx`, `FriendsSection.tsx`, `SettingsModal.tsx`
  - edit `app/dev/preview/page.dev.tsx`, `scripts/verify.mjs`, `.claude/skills/verify/SKILL.md` (page list line)
  - new `components/settings/SettingsPage.test.tsx`; edit `ProfileSection.test.tsx` / `FriendsSection.test.tsx` only if they query the Eyebrow text
- **Changes:**
  1. `SettingsSection({ id, title, description, children }: { id: SettingsKey; title: string; description?: string; children: ReactNode })` renders the section markup from Design. Also export `type SettingsKey = "account" | "profile" | "friends" | "appearance" | "libraries" | "admin"` and `const SETTINGS_SECTIONS: { key: SettingsKey; label: string }[]` (labels: Account, Profile, Friends, Appearance, Libraries, Administration).
  2. Move the modal's Appearance block into `AppearanceSection()` (reads `useShell()`), the Libraries block + the "N of M libraries shown" line into `LibrariesSection()`, and `AdminUsagePanel` as is into its own file (drop its top `border-t … pt-5` and its own title row: the section supplies the title; keep the Refresh button, placed at the top right of the section body). Each renders its rows only, **no Eyebrow, no outer margin**.
  3. `ProfileSection` / `FriendsSection`: remove their `<Eyebrow>` and the `mb-5` wrapper (return the inner content). Rename the "View profile" link text to "View public profile →".
  4. `SettingsModal` keeps working by wrapping each piece in `<Eyebrow>` + `mb-5` itself, so it looks as today until P2 deletes it.
  5. `AccountSection()`: one row: email (`font-mono text-[12.5px]`) and, right-aligned, `secondaryButton` "Sign out" calling `useAuth().signOut`.
  6. `SettingsNav({ sections, current })`: desktop list + mobile chip row (two renderings, toggled with `md:` classes) per Design. Links are plain `<a href={"#" + key}>`.
  7. `SettingsPage({ sharing }: { sharing: SharingStore | null })`: page header, nav, sections in order Account, Profile*, Friends*, Appearance, Libraries, Admin† (* only when `sharing`, † only when `isAdmin(user?.id)`). Current section: state initialised from `location.hash`, updated by an `IntersectionObserver` (`rootMargin: "-20% 0px -70% 0px"`) over the section elements; skip the observer when `typeof IntersectionObserver === "undefined"` (jsdom). Back link: until P2 adds `settingsReturn`, render "← Back to libraries" calling `useShell().navigate(null)`.
  8. `SettingsRoute()`: `<AuthGate><SettingsPage sharing={useSharingStore()} /></AuthGate>` (call the hook outside the JSX, at the top of the component). Wrap it in a `TopBar kicker="// settings"` page shell like `ProfilePage` does (`min-h-dvh`).
  9. `app/settings/page.tsx`: `metadata = { title: "Settings · Backlog" }`, renders `<SettingsRoute />`.
  10. Preview: `?c=settings` renders `<TopBar kicker="// settings" />` + `<SettingsPage sharing={memorySharingStore({ profile: { userId: "me", handle: "preview_me", displayName: "Preview Me", isPublic: true }, friends: [one accepted, one incoming pending] })} />` (store created once with `useState`). Add `settings: "/dev/preview/?c=settings"` to `PREVIEW_PAGES` and `settings: "/settings/"` to `DB_PAGES`.
  11. `SettingsPage.test.tsx` (render inside the same providers/mocks `shell.test.tsx` uses): shows the sections and nav links; hides Profile/Friends with `sharing={null}`; library switches persist to `backlog:libs:<uid>` and keep one on; theme buttons switch `data-theme`; Administration only for `ADMIN_UID`; Sign out calls `signOut`.
- **Don't:** touch `ShellProvider`, the headers or the "Open Settings" callers (that's P2). Don't add new colour tokens or CSS to `globals.css`; use existing utilities. Don't import supabase anything into components (lint enforces it).
- **Verify:** `npm run check`; `npm run verify -- settings home` and `npm run verify -- --mobile settings`; open both settings screenshots and compare against home/profile for spacing and colours.

### P2: switch over and delete the modal ✅ (2026-12-19)

- **Goal:** every way into Settings lands on `/settings/`; the modal is gone.
- **Files:** `components/shell/ShellProvider.tsx`, `components/shell/TopBar.tsx`, `components/home/LibraryPicker.tsx`, `components/collection/CollectionHeader.tsx`, `components/trips/TripsHome.tsx`, `components/profile/ProfilePage.tsx`, `components/trips/TripAudienceSharing.tsx`, `components/collection/sharing/LibrarySharingDialog.tsx`, `components/settings/SettingsPage.tsx`; delete `components/settings/SettingsModal.tsx`; tests `components/shell/shell.test.tsx`, `components/settings/SettingsPage.test.tsx`, and the mocks in `header.test.tsx`, `LibrarySharingDialog.test.tsx`, `ProfilePage.test.tsx`, `TripAudienceSharing.test.tsx`, `TripPlanner.test.tsx` (add `settingsReturn` only where a component now reads it).
- **Changes:**
  1. `ShellContextValue`: remove `settingsOpen`, `closeSettings`; change to `openSettings(section?: SettingsKey): void` (pushes `/settings/` or `/settings/#<section>`); add `settingsReturn: { href: string; label: string }`. Remove the `SettingsModal` import/render and the `settingsOpen` state.
  2. Return tracking: `const SETTINGS_PATH = "/settings/"`; in an effect on `pathname`, when `pathname !== SETTINGS_PATH` store `{ href: pathname + location.search, label }`, where label is the library's `LIBRARIES` label for `libraryFromPath(pathname)`, `"profile"` for `/u/`, otherwise `"libraries"` with href `"/"`. Default `{ href: "/", label: "libraries" }`.
  3. `SettingsPage` back link: `<Link href={settingsReturn.href}>← Back to {label}</Link>` (label shown as "Games", "profile", "libraries").
  4. Header chips in `LibraryPicker`, `CollectionHeader` (desktop chip), `TripsHome`, `TopBar`: `<Link href="/settings/">` with the same classes, `title="Settings"`, `aria-label="Settings"`. `TopBar` sets `aria-current="page"` + `border-accent text-text` when `usePathname() === "/settings/"`. `TripsHome` uses its `Button` look: if `Button` can't render as a link, use an `<Link>` with the classes `Button` produces for `size="sm" variant="secondary"` (read `components/trips/ui`) rather than nesting a button in a link.
  5. `CollectionHeader` mobile overflow "Settings" entry: `onSelect: () => openSettings()` (unchanged behaviour shape).
  6. "Open Settings" buttons in `ProfilePage`, `TripAudienceSharing`, `LibrarySharingDialog`: `openSettings("profile")`. Their tests assert `toHaveBeenCalledWith("profile")`.
  7. `shell.test.tsx`: drop the "settings" and "theme" describes' modal parts (moved into `SettingsPage.test.tsx` in P1; keep the cross-tab theme test there too); add: `openSettings()` pushes `/settings/`, `openSettings("profile")` pushes `/settings/#profile`, and `settingsReturn` follows the last non-settings route (`/games/` → Games, `/u/` with search → profile, `/settings/` doesn't overwrite).
  8. Update `docs/SHARING_PLAN.md`'s "What exists" note only if it states the modal as current fact for unfinished steps; finished steps stay as written.
- **Don't:** route Settings through `navigate()` / the wipe. Don't keep a modal fallback. Don't leave `closeSettings` as a no-op.
- **Verify:** `npm run check`; `npm run verify -- home games trips profile settings` and `--mobile` for `games settings`; in the browser click the chip from Games and from Trips, check the back link returns there; open `/settings/#profile` directly and check it lands scrolled to Profile with Profile current in the nav. (The profile preview has no owner, so the "Open Settings" buttons are covered by their unit tests, or by `--db` if the local stack is up.)
