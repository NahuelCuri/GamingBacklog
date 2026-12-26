# Plan: spoiler text

Status: draft 2026-12-26. Decisions marked **(proposed)** need the user's OK. Steps are expanded just before each is done.

**Goal:** mark part of a review as a spoiler, like Reddit. It shows as a solid bar until you click it.

No database change: the marks are part of the text.

## Decisions

- **Syntax:** Reddit's `>!text!<`. A mark that isn't closed shows as normal text. A spoiler can span lines.
- **Where:** "My thoughts" in games, books and movies. Trip notes later, if wanted.
- **Writing (proposed):** a small "Spoiler" button by the field wraps the selected text (or inserts empty marks at the cursor). Typing the marks works too. The form always shows the raw text.
- **Reading:** covered until clicked; clicking again covers it. Each spoiler opens on its own. It's a real button, so the keyboard works, and screen readers hear "Spoiler, show" rather than the text.
- **Your own reviews (proposed):** covered as well, so you see what others see.
- **Share image:** always covered in the picture, since nobody can click it there.
- **It hides, it doesn't protect:** the text still reaches the browser of anyone the review is shared with. To keep it from someone, don't share the review.
- **Search and the MCP** see the raw text with its marks. No MCP change.

## Where reviews show today

`ItemTable` (expanded row), `RouletteView` (result), `SharedLibrary` (friend's profile) and `ShareCardDialog` (image).

## Steps

| Step | What | Who |
|---|---|---|
| P1 | `lib/collection/spoilers.ts` (`parseSpoilers`, `wrapSpoiler`), a `SpoilerText` component, used in the four places. Tests | implementer |
| P2 | The Spoiler button in the item form. Tests, `verify` | implementer |

If FRIENDS_LINE_PLAN F3 lands first, `SharedLibrary`'s review moves to the shared detail component; use `SpoilerText` there.
