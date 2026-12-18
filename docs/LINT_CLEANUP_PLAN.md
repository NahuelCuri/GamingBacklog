# Lint baseline cleanup plan

The groups recorded in `eslint-suppressions.json`, worked down one at a time (one rule × one
module per commit, each commit shrinking its own baseline with `npm run lint:prune`).
Done so far: storage (PR #4), floating promises (#5), exhaustive-deps 5 of 11 (#6), refs 50 → 0 (#7), set-state-in-effect 13 → 0 (#8), exhaustive-deps disables 6 → 0 (#9).

## Group: the last three (3)

Three different rules, one hit each, in three modules. Each gets its own commit, and the baseline
file is empty after L3.

| # | File | Rule | What it hides | Tests today |
|---|---|---|---|---|
| L1 | `lib/trips/store.ts:147` | `no-restricted-syntax` (`as unknown as`) | `memoryTripStore.remove` writes to `data[kind]` through a cast | `store.test.tsx` uses the memory store, but not `remove` on it |
| L2 | `components/collection/goal/Goal.tsx:205` | `react-hooks/preserve-manual-memoization` | `useMemo` deps spelled `goals?.goals`: the compiler infers `goals` | `lib/goals.test.ts` covers `goalHistory`; nothing renders `GoalWidget` |
| L3 | `components/collection/CollectionHeader.tsx:79` | `@typescript-eslint/no-misused-promises` | `onSelect: signOut` hands a Promise-returning function to a `() => void` slot | `header.test.tsx` clicks "Sign out" |

### L1. ✅ 2026-12-18 Memory trip store removes without a cast

**Why.** `as unknown as` turns off type checking for the whole expression. Here it lets
`remove` assign any array to `data.trips` or `data.cards`. It's dev-preview and test code, but
agents copy it into real stores.

**Files.** `lib/trips/store.ts`, `lib/trips/store.test.tsx`.

**Changes.**
- First a test in `store.test.tsx` (a new `describe("memoryTripStore")` or the existing one):
  `remove("cards", ["c1"])` drops that card and keeps the others and every trip;
  `remove("trips", ["t1"])` drops that trip and keeps the cards. Run it against the current code
  (it should pass).
- In `remove`:
  ```ts
  async remove(kind: TripKind, ids: string[]) {
    const keep = <T extends { id: string }>(list: T[]) => list.filter((x) => !ids.includes(x.id));
    if (kind === "trips") data.trips = keep(data.trips);
    else data.cards = keep(data.cards);
  },
  ```

**Don't.** Touch `upsert`'s plain `as { id: string }[]` widenings (not flagged, and out of scope).
Change `TripStore`.

**Verify.** `npx vitest run lib/trips/store.test.tsx`, `npm run lint:prune`, `npm run check`.

### L2. ✅ 2026-12-18 GoalWidget's history memo lists what it reads

**Why.** The compiler rule checks that hand-written deps match what the callback reads. Here
`goals?.goals` (optional chain) and the inferred `goals` differ in spelling only, so the fix is a
local variable, not a behaviour change.

**Files.** `components/collection/goal/Goal.tsx`, new `components/collection/goal/Goal.test.tsx`.

**Changes.**
- First a characterization test: render `<GoalWidget />` inside `CollectionContext.Provider`.
  Build the value like `makeCtx` in `components/collection/collection.test.tsx` (copy it; its
  `actions: actions as never` may stay, since GoalWidget doesn't use actions).
  Use `cfg: COLLECTIONS.books` (the only collection with a `goal`, `config/collections/books.ts:452`),
  items with `status: "finished"` and a `finished` date in last year (the goal counts those), and `goals: { goals: { [lastYear]: 2 }, error: null, setGoal: vi.fn() }`.
  Assert last year's row in the history shows its result. Rerender with a goals object whose
  `goals` changed (`[lastYear]: 5`) and assert the row updates. Rerender with `goals: null`: renders nothing.
  Read `GoalWidgetBody` and `goalHistory` (`lib/goals.ts:115`) to pick the text to assert.
- Then in `GoalWidget`: `const saved = goals?.goals;` and
  `const history = useMemo(() => (goal && saved ? goalHistory(goal, items, saved) : []), [goal, items, saved]);`
  and `if (!goal || !saved) return null;` below it.

**Don't.** Remove the `useMemo` (the React Compiler isn't on in `next.config`, so nothing would
memoize it). Change `goalHistory`.

**Verify.** The new test file, `npm run lint:prune`, `npm run check`, `npm run verify -- books`.

### L3. ✅ 2026-12-18 [opus] `signOut` returns nothing

**Why.** `signOut` already swallows its own errors (`lib/auth.tsx:92`), so its promise can never
reject, and no caller awaits it (`grep -rn "await signOut"` finds nothing). Typing it
`Promise<void>` invites every caller to handle a promise that carries nothing. The fix is the type
at the source, not a `() => void signOut()` wrapper in each menu.

**Files.** `lib/auth.tsx`, `components/collection/CollectionHeader.tsx` (no edit expected: the
hit goes away with the type), any test or fake that implements `signOut`.

**Changes.**
- `AuthApi.signOut(): void`. The implementation:
  ```ts
  signOut() {
    const done = () => {
      setUser(null);
      setStatus(sb ? "signedOut" : "unconfigured");
    };
    if (!sb) return done();
    sb.auth.signOut().then(done, done);
  },
  ```
  Same outcome as today: a failed sign-out still clears the user here.
- The preview/dev auth provider (`lib/auth.tsx:115`): `signOut: () => {}`.
- Fakes in tests that return a promise (`vi.fn()` is fine) need no change; fix any typed as `async`.
- Main-session check: Supabase's `auth.signOut()` resolves with `{ error }` rather than rejecting
  on most failures. Today that error is ignored too. Keep it ignored (sign-out must always leave
  the user signed out here), but say so in a comment.

**Don't.** Wrap the call site in `void`. Turn off `checksVoidReturn` for properties.

**Verify.** `npm run check`, `npm run test:db` not needed (no schema). `npm run verify -- --db games`
covers a signed-in page; and in the browser pane against local Supabase: sign out from the
collection menu and from the home page, and land on the sign-in screen.

**Done differently.** L1 and L2 ran in parallel worktrees and L3 here; the branches were merged
and `eslint-suppressions.json` settled at `{}` with one prune. L3 also got `lib/auth.test.tsx` (sign-out
with Supabase succeeding, reporting an error, throwing, and absent): nothing tested `signOut` before.

**Group done 2026-12-18. The lint baseline is empty.**

## Group: `local/no-exhaustive-deps-disable` in `TripMapCanvas.tsx` (6)

**Why it matters.** Each `eslint-disable-next-line react-hooks/exhaustive-deps` hides a value
the effect reads but doesn't list. When that value changes, the effect keeps using the old one.
Agents copy the comment as a way to "stop the effect re-running". The real tool is
`useEffectEvent` (the file already uses it for `sceneNow`, `openNow`, `frameNow`, `overviewNow`):
the dependency list holds what should *trigger* the effect, and everything else is read fresh
through an effect event.

**The six sites** (as `react-hooks/exhaustive-deps` reports them with the comments removed):

| # | Effect | Deps today | Missing | Stale today? |
|---|---|---|---|---|
| 1 | create the map (line 624) | `[]` | `fitPad`, `frame`, `overview`, `padding` | **Yes.** The `resize` handler and `limitZoom` keep the first render's `padding`/`fitPad`. Rotating a phone across the `isMobile` breakpoint re-frames with the wrong padding. |
| 2 | district glow (695) | `[glow?.tick, ready]` | `glow` | No (reads `glow.zone` in the same run its tick changes) |
| 3 | min zoom (713) | `[overviewKey, padding]` | `overview` | No (`overviewKey` is derived from `overview`) |
| 4 | re-frame (729) | `[frameKey, padding]` | `fitPad`, `frame` | No in practice (`fitPad` follows `padding`) |
| 5 | open pin, layout effect (763) | `[open, ready]` | `scene.pins` | **Yes.** `place` keeps the pin's `at` from opening. Moving the open stop (editing its location) leaves the bubble at the old spot until the next open. |
| 6 | nudge (790) | `[nudge]` | `open` | No (a nudge always comes with the current `open`) |

**Tests today:** none. `TripPlanner.test` mocks `./TripMapCanvas` away, and nothing loads
`maplibre-gl` in jsdom. So E0 writes characterization tests against a fake `maplibre-gl`
before anything changes.

Order: tests (E0), then the create-once effect with the padding fix (E1), the three "read
through a key" effects (E2), and the open-pin pair (E3). Each fix step removes its own
comments and runs `npm run lint:prune`, so the baseline count drops 6 → 5 → 2 → 0.

### E0. ✅ 2026-12-18 Characterization tests with a fake MapLibre

**Goal.** Pin down today's behaviour of the six effects, so E1–E3 can't change it by accident.

**Files.** New `components/trips/TripMapCanvas.test.tsx`. No production code.

**Changes.**
- `vi.mock("maplibre-gl", ...)`: a `FakeMap` class that records its constructor options and
  each `new` in a module array `maps`. Methods: `on(ev, fn)`/`off(ev, fn)` (keep handlers so
  tests can `fire(ev, e?)`), `remove`, `addControl`, `addSource`, `addLayer`,
  `getLayer` (truthy for any id once `style.load` fired), `getSource` → `{ setData: vi.fn() }`
  (one per id, kept), `setPaintProperty`, `setLayoutProperty`, `setFilter`,
  `setFeatureState`, `removeFeatureState`, `moveLayer`, `setMinZoom`, `fitBounds`, `easeTo`,
  `getZoom` (returns 10), `project` (returns `{ x: lng, y: lat }`), `getContainer` (a div with
  `clientWidth`/`clientHeight` 800×600), `getCanvas` (a canvas), `queryRenderedFeatures` → `[]`,
  `touchZoomRotate.disableRotation`, `keyboard.disableRotation`, `getStyle` → `{ layers: [] }`
  (enough for `restyle`; read `restyle` and stub whatever else it calls). Also export
  `AttributionControl` as an empty class. All spies are `vi.fn()`.
- A `renderCanvas(props?)` helper with full default `Props` (two pins, one numbered, a 2-point
  `frame`/`overview`, `frameKey: "a"`, `compact: false`, everything else off/null) that returns
  `{ rerender(next), map: maps.at(-1)! }`. A `ready(map)` helper fires `style.load` inside `act`.
- Tests, one `describe` per site; all must pass on the current code:
  1. The map is created once; rerendering with a new `frame`, `overview` and `compact: true`
     doesn't create another or call `remove`. The constructor got bounds from the first `frame`.
  2. A `glow` with a new `tick` writes its rings to `district-glow` (`setData`); rerendering with a
     new `glow` object with the **same** tick writes nothing more.
  3. `setMinZoom` runs when the overview's contents change, not for a new array with the same points.
  4. The first render doesn't call `fitBounds`. A new `frameKey` calls it once with the latest
     `frame`'s bounds; a new `frame` array with the same `frameKey` doesn't call it.
  5. Opening a pin (after `ready`) calls `easeTo` with `center` = that pin's `at` and
     `zoom: 15`. Rerendering with a new `scene` (same pin, edited title) doesn't `easeTo` again.
  6. Bumping `nudge` while a pin is open calls `easeTo` to it (the fake `project` makes it
     "away"). Changing `open` with the same `nudge` doesn't play a nudge (no second `easeTo`
     beyond the one site 5 makes).
- There is no vitest setup file, and jsdom has no `matchMedia`, so `reducedMotion()` (`lib/motion.ts`)
  returns false. Stub `window.matchMedia` in `beforeEach` to report `matches: true`: durations are 0
  and the glow uses its `setTimeout` path, not a rAF loop. Use fake timers where a test waits.

**Don't.** Touch `TripMapCanvas.tsx`. Mock React or the hooks. Use `as` casts to fake MapLibre
types: type the fake with only the members used, and `vi.mock` the module factory.

**Verify.** `npx vitest run components/trips/TripMapCanvas.test.tsx` (all green), `npm run check`.

**Done differently.** The fake also needed `LngLatBounds`, `addImage`, `setLayerZoomRange`, a
mocked `maplibre-gl/dist/maplibre-gl.css`, and a stubbed canvas `getContext` (the label plates draw
on `style.load`); `getStyle` wasn't needed. Real timers: no test waits on one. 8 tests.

### E1. ✅ 2026-12-18 Create-once effect reads its inputs through effect events (site 1)

**Goal.** The map is still created once, but its handlers read the current padding.

**Files.** `TripMapCanvas.tsx`, `TripMapCanvas.test.tsx`.

**Changes.**
- Module constants, so the padding for each layout is one stable object:
  `const PADS = { compact: { edge: 40, fit: { top: 56, bottom: 32, left: 64, right: 64 } }, wide: { edge: 70, fit: { top: 72, bottom: 48, left: 120, right: 120 } } } as const;`
  (keep the existing comment about why fits leave more room). In the component:
  `const pad = compact ? PADS.compact : PADS.wide;` and replace `padding`/`fitPad` uses with
  `pad.edge`/`pad.fit`.
- Replace `frameNow` and `overviewNow` with one `const latest = useEffectEvent(() => ({ frame, overview, pad }));`.
  In the create effect, read `const init = latest()` at the top for the constructor's
  `bounds`/`fitBoundsOptions`/`minZoom`. `limitZoom` and the `resize` handler call `latest()`
  each time instead of closing over `padding`/`fitPad`.
- Delete the two comment lines above `}, []);`.
- New test in the site 1 `describe`: after `ready`, rerender with `compact: true`, `fire("resize")`;
  `fitBounds` gets the compact `fit` padding and `setMinZoom` is computed with 40. This test must
  **fail** on the old code: run it before the fix and say so in the report.

**Don't.** Add `frame`/`overview`/`pad` to the create effect's deps (it would rebuild the map).
Change site 3/4 yet (they keep `padding` until E2: there, use `pad.edge` only where E1 renamed it).

**Verify.** The file's tests, `npm run lint:prune`, `npm run check`, `npm run verify -- trips` and
`npm run verify -- --mobile trips`.

**Done differently.** Sites 3 and 4 list `pad.edge` (the old `padding`) in their deps until E2.
The new test uses a 40°-wide overview, since a small one clamps both paddings to the same floor zoom;
it failed on the old code with the wide layout's min zoom (1.958 instead of 2.053).

### E2. ✅ 2026-12-18 Glow, min zoom and re-frame trigger on a key (sites 2–4)

**Goal.** Each effect lists its trigger, and reads the object behind it through an effect event.

**Files.** `TripMapCanvas.tsx`.

**Changes.**
- Site 2: `const glowTick = glow?.tick;` and `const glowNow = useEffectEvent(() => glow);`. The
  effect starts `const g = glowNow(); if (!m || !ready || glowTick == null || !g) return;` and
  uses `g.zone`. Deps `[glowTick, ready]`.
- Site 3: body uses `latest().overview` and `latest().pad.edge`. Deps `[overviewKey, pad]`.
- Site 4: body uses `latest().frame` and `latest().pad.fit`. Deps `[frameKey, pad]`.
- Delete the three comment pairs.

**Don't.** Memoize `glow`/`overview`/`frame` in `TripMap.tsx` instead. The keys already exist,
and memoizing on a string key would trip `preserve-manual-memoization`.

**Verify.** The file's tests (sites 2–4 unchanged), `npm run lint:prune`, `npm run check`,
`npm run verify -- trips`.

### E3. ✅ 2026-12-18 [opus] Open pin and nudge (sites 5–6)

**Goal.** The open-pin effect still re-runs only for another pin, but the bubble follows the pin
where it is now.

**Files.** `TripMapCanvas.tsx`, `TripMapCanvas.test.tsx`.

**Changes.**
- Site 5: `const pinNow = useEffectEvent((id: string) => scene.pins.find((p) => p.id === id));`.
  The layout effect takes `const pin = open ? pinNow(open) : undefined` for the camera move.
  `place` looks the pin up again on every call (`const p = pinNow(pin.id); if (!p) return;`), so
  an edited location moves the bubble on the next `move`/`resize`. Main-session check: an effect
  event called from a layout effect sees this render's props (React updates effect events before
  layout effects run; a test proves it).
- Site 6: `openNow()` in place of `open`. Deps stay `[nudge]`.
- Delete both comment pairs.
- New test: open a pin, rerender with that pin's `at` moved, `fire("move")`: the bubble's
  `transform` uses the new point. It must fail on the old code.

**Don't.** Add `scene` to site 5's deps (the camera would fly back to the pin on every edit).

**Verify.** The file's tests, `npm run lint:prune` (baseline: `TripMapCanvas.tsx` gone),
`npm run check`, `npm run verify -- trips`, and in the browser pane: open a stop's bubble on the
map, edit its location, check the bubble moves with the pin.

**Done differently.** In the app, saving a new location from the editor closes the bubble, so the
stale position only showed for changes arriving while it stays open (another trip member's edit).
The new test failed on the old code (bubble stayed at the pin's old point). An effect event called
from the layout effect did see the new props (the test opens and checks in the same render).

**Group done 2026-12-18.** `TripMapCanvas.tsx` is out of the baseline.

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
