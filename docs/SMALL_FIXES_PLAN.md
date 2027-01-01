# Plan: small fixes

Status: F1 and F2 built and released 2026-12-31 (`1a15b7c`).

No database change. Decided against: adding Trips to the floating library button (`LibraryFab`).

| Step | What | Who |
|---|---|---|
| F1 | Language: 3 suggestions at most, best match first | implementer |
| F2 | Profile page: back link, top bar lined up with the content | implementer |

## F1: fewer language suggestions ✅ (2026-12-31)

**Goal:** the Language field in the book form shows at most 3 pills. Today it shows up to 12, and typing "S" also offers "Basque" and "Chinese" because they contain an s.

| Typed | Pills |
|---|---|
| nothing | the 3 languages used most in your books (fewer if you use fewer, none that you don't) |
| `S` | Spanish, Swedish |
| `guese` | Portuguese (nothing starts with it, so matches inside the word count) |

**Files:** `lib/collection/types.ts`, `lib/collection/draft.ts`, `lib/collection/draft.test.ts`, `config/collections/books.ts`

**Changes**
1. `ModalField` gets `suggestMax?: number`, documented as "combo: how many suggestions to show (12 when not set)".
2. `comboSuggestions`: once something is typed, keep only the values where a word starts with it (case-insensitive; words split on spaces). If there are none, fall back to values containing it, as today. Keep the exclusion of the exact value and the order (most used, then A to Z). Slice to `f.suggestMax ?? 12`. With `suggestMax` set and nothing typed, leave out seeds nobody used.
3. The Language field in `books.ts` sets `suggestMax: 3`.
4. Tests in `draft.test.ts`: the three rows of the table; most used first with nothing typed; a match on a second word ("rent" finds "Home rent"); no `suggestMax` still gives up to 12; the exact value isn't offered.

**Don't:** cap the expense Category field (its 8 pills are one-tap picks; it does get the better matching), change tag suggestions, the pill styles, or the MCP.

**Verify:** `npm run check`; `npm run verify -- books`. In the book form, look at Language empty, with `S`, and with `guese`.

## F2: profile page ✅ (2026-12-31)

**Goal:** you can get back from a profile to where you came from, and on a wide window the page reads as one column.

**Found 2026-12-31** (`dev:local`, 1300 to 2560 px wide): the content is already centred, 1100 px wide. The top bar isn't: it spans the whole window, so at 1920 px "Backlog" is 410 px left of the name below it. The earlier report of content starting mid-screen didn't reproduce.

**Files:** `lib/sharing/links.ts`, `components/collection/people/PeopleView.tsx`, `components/profile/ProfilePage.tsx`, `components/profile/ProfilePage.test.tsx`, `components/shell/TopBar.tsx`, `components/settings/SettingsPage.tsx`; `PeopleView.test.tsx` if it checks these links

**Changes**
1. **Where you came from goes in the address**, since profile links are full page loads and a reload must keep it. `profileHref(handle, c, from?: "people")` adds `&from=people`. The three links in `PeopleView` pass it; `FriendItemDialog` doesn't.
2. **Back link** in `ProfilePage`, above the content, for signed-in viewers only, in every state (loading, error and missing too). Use `next/link` and the look of the one in `SettingsPage` (`font-mono text-[12px] text-dim hover:text-text`).

   | Address | Link |
   |---|---|
   | `t=games&from=people` | "← Games" to `/games/?view=people` |
   | `t=games` | "← Games" to `/games/` |
   | `t=trips` | "← Trips" to `/trips/` |
   | no `t`, or an unknown one | "← Libraries" to `/` |

   Labels come from `LIBRARIES`. `from=people` counts only with games, books or movies. Switching tabs on the profile doesn't change the link. Signed in, the "missing" state drops its own "Back to Backlog" link, so there's only one; signed out it keeps it.
3. **Top bar:** `TopBar` and `SignedOutHeader` get `mx-auto max-w-[1100px]`, so they line up with the content. `TopBar` is also used by Settings: change that page's `max-w-[1080px]` to `max-w-[1100px]` to match.
4. Tests: each row of the table; no back link signed out; the link stays after switching tabs; a missing profile shows one way back in each case.

**Don't:** use `history.back()` or `document.referrer` (wrong after a reload or a trip to Settings), change the collection header, the Trips page, or the content width.

**Verify:** `npm run check`; `npm run verify -- profile settings`, and again with `--mobile`. On `dev:local` with the seed: Games, People, open a friend, go back, and land on the People tab. Compare the left and right edges of the top bar and the content at 1920 px.
