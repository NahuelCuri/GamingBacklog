# Lint baseline cleanup plan

The groups recorded in `eslint-suppressions.json`, worked down one at a time (one rule × one
module per commit, each commit shrinking its own baseline with `npm run lint:prune`).
Done so far: storage (PR #4), floating promises (#5), exhaustive-deps 5 of 11 (#6), refs 50 → 0 (#7).

## Group: `react-hooks/set-state-in-effect` (13)

**Why it matters.** A `setState` that runs synchronously in an effect body renders the
component twice: once with the stale value, then again. Usually the value could be known
during render (derived, read from a subscription, or tagged with the request it answers).
Agents copy these patterns readily, especially `useIsMobile` and "set loading, then fetch".

**Three fix patterns** (the steps below say which one each hit uses):

- **P1, subscribe:** a browser value (media query, URL, theme in storage) read with
  `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)`. The server snapshot keeps
  the static export's prerender and hydration exactly as today. Client-side mounts get the
  right value on the first render instead of a flash.
- **P2, tag the result:** fetched state stores the key it answers (`{ key, data, status }`).
  "Loading" is derived (`state.key !== key`), so nothing has to be reset before fetching. The
  effect only sets state in its `.then`/`.catch`, which the rule allows.
- **P3, derive or adjust during render:** state that only follows a prop is computed from it,
  or stored with the prop value it was made for and treated as empty when that value changes.

| Hit | Pattern | Tests today |
|---|---|---|
| `lib/hooks/useIsMobile.ts:16` | P1 | none (stubbed in others) |
| `lib/hooks/useReducedMotion.ts:12` | P1 | none |
| `app/dev/preview/page.dev.tsx:29` | P1 (URL) | verify script |
| `components/auth/OAuthConsent.tsx:28` | P1 (URL) + P2 | none |
| `components/shell/ShellProvider.tsx:71` theme | P1 | shell.test |
| `components/shell/ShellProvider.tsx:78` libs per user | P3 | shell.test |
| `components/shell/ShellProvider.tsx:121` wipe reveal | P3 | shell.test |
| `components/trips/FxPanel.tsx:34` | P2 | none |
| `lib/hooks/useGoals.ts:35` | P2 | none |
| `components/settings/SettingsModal.tsx:120` | P2 | none |
| `components/trips/TripMap.tsx:293` districts | P2 | none (map mocked) |
| `components/trips/TripMap.tsx:352` day closes bubbles | P3 | TripPlanner.test (side bubble) |
| `components/trips/TripMapCanvas.tsx:455` ready reset | decision, see S5 | none (mocked) |

Order: highest copy-risk and smallest first (S1), then the fetch pattern (S2), then the
stateful shell (S3), then auth (S4), then the map (S5).

### S1. ✅ 2026-12-16 Media queries via `useSyncExternalStore` (2)

- **Goal:** `useIsMobile` and `useReducedMotion` read `matchMedia` without an effect.
- **Files:** `lib/hooks/useMediaQuery.ts` (new), `lib/hooks/useIsMobile.ts`,
  `lib/hooks/useReducedMotion.ts`, `lib/hooks/useMediaQuery.test.tsx` (new).
- **Changes:** `useMediaQuery(query: string, serverValue = false): boolean` with
  `subscribe = (cb) => { const m = matchMedia?.(query); m?.addEventListener("change", cb); return () => m?.removeEventListener("change", cb) }`,
  `getSnapshot = () => matchMedia?.(query)?.matches ?? serverValue`, server snapshot
  `serverValue`. Callbacks memoized per `query` (`useCallback`). `useIsMobile(query)` and
  `useReducedMotion()` become one-line wrappers; exports and signatures unchanged.
- **Tests first:** current behaviour: false without `matchMedia`, follows `change` events.
  Then add: the first client render already has the live value.
- **Don't:** change any caller, or the server value (false), which would change the prerender.
- **Verify:** `npm run check`; `npm run verify` and `npm run verify -- --mobile`.

### S2. ✅ 2026-12-16 Fetches tag their result (4)

- **Goal:** no reset-before-fetch in `FxPanel`, `useGoals`, `SettingsModal`'s admin usage,
  or TripMap's districts.
- **Files:** `components/trips/FxPanel.tsx`, `lib/hooks/useGoals.ts`,
  `components/settings/SettingsModal.tsx`, `components/trips/TripMap.tsx`, plus new tests
  `components/trips/FxPanel.test.tsx` and `lib/hooks/useGoals.test.tsx`.
- **Changes:**
  - FxPanel: `useState<{ key: string; rate: { rate: number; updated: string } | null; failed: boolean } | null>`, key
    `${from}>${to}`; status derived: `fx?.key !== key ? "loading" : fx.failed ? "error" : "idle"`.
    The effect only calls `fetchFx` and sets state in its callbacks (dropping results whose
    key isn't current).
  - useGoals: `{ for: string; goals: Goals; error: string | null }` where `for` names
    collection + store; `goals` returned as null when `for` doesn't match. `setGoal`'s
    optimistic update and rollback keep working on the current entry.
  - SettingsModal: `busy` starts true; the effect calls a fetch that only sets state when
    it settles; the Refresh button sets `busy` itself before fetching (an event handler).
  - TripMap districts: drop the `setZones(... "loading")` call: `loadState` already reads
    "loading" when `zones.key !== zKey`. A retry after an error needs a key change, so the
    key gains the retry count (`${zKey}#${retries}`), compared the same way.
- **Tests first:** FxPanel (loads the saved pair, shows the rate, error state, switching
  pair shows loading then the new rate, a late reply for the old pair is ignored); useGoals
  (loads, a failure reads as no goals with the reason, switching collection drops the old
  goals, setGoal rolls back on failure).
- **Don't:** change `fetchFx`, `GoalStore`, `fetchAdminUsage` or `loadDistricts`.
- **Verify:** `npm run check`; `npm run verify -- --db games trips` (goals and the
  FX panel read real stores); open the map's districts layer in the browser pane and
  retry after a forced failure (offline).

- **Done differently:** FxPanel's key also carries a retry count (`${from}>${to}#${retries}`) so
  Refresh refetches; useGoals keeps `store` and `collection` as two fields instead of one `for`
  string; a failed `setGoal` now puts back only that year, from the value at the time of the
  change (the old rollback depended on when React ran the updater and lost it when the save
  failed at once). SettingsModal's fetch sets state in `.then` callbacks: an async function that
  sets state after an `await` is still flagged.
- **Found and fixed after S2:** `bundleList()` in `lib/trips/districts.ts` caches a failed
  `index.json` fetch as `[]` until reload, so after one offline moment the kept city bundles are
  skipped and every retry went to Overpass. It now forgets a failed read (`districts-bundles.test.ts`).

### S3. ✅ 2026-12-16 ShellProvider (3)

- **Goal:** theme, visible libraries and the wipe reveal without setState in effects.
- **Files:** `lib/theme.ts`, `components/shell/ShellProvider.tsx`, `components/shell/shell.test.tsx`.
- **Changes:**
  - Theme (P1): `lib/theme.ts` gains `subscribeTheme(cb)` and notifies from `applyTheme`
    (and on the `storage` event, so another tab's change shows). ShellProvider reads
    `useSyncExternalStore(subscribeTheme, readTheme, () => "dark")`; `setThemeMode` calls
    `applyTheme` only. The inline pre-paint script is untouched.
  - Libraries (P3): `useState<{ uid: string | null; libs: LibraryKey[] }>`; during render,
    when `uid` changed, replace it with `loadVisibleLibs(uid)` (uid is null until auth
    loads on the client, so the prerender never reads storage). The auto-open
    `router.replace` stays in its effect, which no longer sets state.
  - Wipe (P3): the reveal is derived:
    `phase = wipe.phase === "cover" && wipe.pushed && current === wipe.target ? "reveal" : wipe.phase`.
    The reveal timer effect keys off the derived phase.
- **Tests first:** add to shell.test: the theme from storage shows after mount and follows a
  change from another tab; signing in as another user loads that user's libraries; the
  wipe reveals when the route arrives, not before.
- **Don't:** touch `lib/storage.ts`, the theme inline script, or the wipe timings.
- **Verify:** `npm run check`; `npm run verify`; in the browser pane switch theme and move
  between libraries (the wipe), with reduced motion off and on.

- **Done differently:** one commit (one rule × one module). `subscribeTheme`'s storage handler
  also sets `data-theme`, so another tab's change repaints the page, not just React state; it
  reacts to `key === null` (another tab's `localStorage.clear()`). Signing out resets the
  libraries to all, instead of keeping the last user's list. The theme following another tab
  is new behaviour (it was read once on mount).

### S4. ✅ 2026-12-16 [opus] OAuthConsent (1)

- **Goal:** the consent page reads `authorization_id` without an effect.
- **Why opus:** it's the MCP's OAuth approval screen; a wrong state could approve or strand a
  login. It has no tests.
- **Changes:** `useSearchParam(name)` (new, `lib/hooks/useSearchParam.ts`, P1 with a `null`
  server snapshot) used by OAuthConsent and the dev preview page. "Missing id" becomes a
  render-time state; the effect only loads the authorization and sets state when it settles.
  The redirect stays where it is.
- **Tests first:** `components/auth/OAuthConsent.test.tsx` with `lib/oauth.ts` mocked: missing
  id → error; already approved → redirects; pending → asks; load failure → error.
- **Verify:** `npm run check`; the OAuth flow against the local stack (no production).

- **Done differently:** `useSearchParam` answers `undefined` on the server and in the first render
  while the page loads (not `null`), so "not read yet" never shows as "missing id": the prerendered
  consent page still says loading (tested). The local stack has `oauth_server.enabled: false`,
  so the full flow wasn't run; 7 consent tests (written first, all passing on the old code) cover
  missing id, approved before, ask + Allow, private + Go back, load failure, decision failure, and
  the prerender.

### S5. ✅ 2026-12-16 Map (2), with one decision

- **TripMap day change (P3):** `opened` and `side` store the day they were opened on
  (`{ id, day }`); a different day reads as closed, so nothing resets in an effect.
  TripPlanner.test's side-bubble test covers it; add "another day closes the bubble".
- **TripMapCanvas `setReady(false)` / `setPainted(false)`: drop them** (decided by the user,
  2026-12-16). They only matter when the effect re-runs on the same component instance:
  Fast Refresh in development. A real remount starts with fresh state anyway. Accepted cost:
  after a Fast Refresh of this file the effects may see `ready` from the old map for a moment
  (dev only; a reload fixes it). Rejected: keeping the map instance in state, too much churn
  in an untested file.
- **Verify:** `npm run check`; in the browser pane switch days with a bubble open, and
  load the map tab fresh.

- **Done differently:** the day chip is the only place the day changes, so its handler closes
  the open stop (no `{ id, day }` needed); test "picking another day closes the open stop's
  card". Dropping the reset uncovered a third hit in the same effect: `setFailed("webgl")` when
  the map can't be created. WebGL failing is now a module-level store (a fact about the browser)
  read with `useSyncExternalStore`; tile failures stay state, set in the map's error handler.
  Checked in the browser pane by turning WebGL off.

**Group done 2026-12-16:** `react-hooks/set-state-in-effect` has no baseline entries.

When the group is done the rule has no baseline entries, and `npm run lint:baseline` keeps
it at zero.
