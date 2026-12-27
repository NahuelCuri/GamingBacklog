# Plan: formatting in reviews

Status: draft 2026-12-27. Decisions marked **(proposed)** need the user's OK. Steps are expanded just before each is done.

**Goal:** "My thoughts" can have paragraphs, **bold**, *italic* and bulleted lists, next to the spoilers it already has (SPOILER_PLAN).

No database change and no new library: the marks are part of the text, like spoilers.

## Decisions

- **Marks:** `**bold**`, `*italic*`, `***both***`, and a line starting with `- ` or `* ` for a bullet. Spoilers stay `>!text!<`.
- **Line breaks:** shown as written. Today they collapse, so a review in paragraphs reads as one block. A blank line leaves a gap.
- **Not included:** headings, links, images, sizes, colours, numbered or nested lists. Anything else shows as typed.
- **Stray characters stay text:** a mark needs a partner on the same line and no space just inside it, so `5 * 3 * 2` and a lone `*` don't change. A review that already has a matching pair will show formatted.
- **Reviews are no longer all italic (proposed).** Today the whole review is italic in all four places, so italic words couldn't stand out. The text becomes upright, same colour and size.
- **Editing (proposed):** a small row of buttons on the "My thoughts" label: **B**, *I*, list, Spoiler. Ctrl/Cmd+B and Ctrl/Cmd+I do the same. Pressing one again removes the marks. Enter inside a list starts the next bullet; Enter on an empty bullet ends the list. The form shows the marks, not the result; no preview for now.
- **Undo:** a button press must be undoable with Ctrl+Z. Setting the value from code loses the browser's undo history, which the Spoiler button does today; R2 fixes that one too.
- **Where:** games, books and movies, in the library, friends' profiles, the roulette result and share images. Expense notes and trip notes stay as they are.
- **MCP:** no change. It reads and writes the raw text, so Claude can already write reviews with these marks.
- **Search** still matches the raw text: `the butler` won't find `the **butler**`. Accepted for now.

## Rules that must hold

- **A spoiler never leaks.** Spoilers are found first, over the whole text; bold, italic and bullets are applied to what's left and can't uncover part of one. A spoiler that crosses lines or bullets is covered in each of them, and opens and closes as one.
- **No raw HTML.** The parser returns data and React renders it; never `dangerouslySetInnerHTML`.

## Steps

| Step | What | Who |
|---|---|---|
| R1 | Reading: `lib/collection/richText.ts` parses text into paragraphs and lists of styled runs (reusing the spoiler rule); a `RichText` component replaces `SpoilerText` in the four places; upright text. Tests, including spoilers across lines, bullets and bold | implementer |
| R2 | Writing: the button row, shortcuts, list continuation and undo in the item form. Tests, `verify` on desktop and mobile | implementer |

The main session then checks both on `dev:local`: write, save, open, share image, a friend's profile, the roulette, and light mode at phone width.

FRIENDS_LINE_PLAN comes after this, so the friend's card uses `RichText` from the start.
