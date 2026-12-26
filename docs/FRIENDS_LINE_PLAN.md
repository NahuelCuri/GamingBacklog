# Plan: friends on an item

Status: draft 2026-12-26. Decisions marked **(proposed)** need the user's OK. Steps are expanded just before each is done.

**Goal:** opening an item in your library shows a line about the friends who have it too, for example "Ana played this · Pablo is playing this", names underlined. Clicking a name shows that friend's version of the item.

No database change: everything comes from `<c>_shared`, which already returns only what each friend shares.

## Decisions

- **Where (proposed):** the expanded row in the Library tab (`ItemTable`), under the review. Not in the collapsed rows. Games, books and movies only.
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

## Later

- The same line in the Roulette result.
- Friends' scores in the line.
