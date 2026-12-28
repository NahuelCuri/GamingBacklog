# Plan: formatting in reviews

Status: draft 2026-12-27. Decisions marked **(proposed)** need the user's OK. Steps are expanded just before each is done.

**Goal:** "My thoughts" can have paragraphs, **bold** and bulleted lists, next to the spoilers it already has (SPOILER_PLAN). While writing, you see the formatting itself, never the marks (decided 2026-12-27).

No database change: the text is stored with marks in it, like spoilers. The user doesn't see them.

## Decisions

- **Formats:** bold, bulleted lists, spoilers, line breaks. Stored as `**bold**`, lines starting with `- ` (`* ` is read too), and `>!text!<`.
- **No italics** (decided 2026-12-27). Reviews keep their all-italic look; `*word*` shows as typed.
- **Not included:** headings, links, images, sizes, colours, numbered or nested lists. Pasted text keeps bold and bullets and loses the rest.
- **Line breaks:** shown as written. Today they collapse, so a review in paragraphs reads as one block. A blank line leaves a gap.
- **Stray characters stay text:** a bold mark needs a partner on the same line and no space just inside it. A review that already has a matching pair will show formatted.
- **Editor library (proposed): Tiptap** (MIT, supports React 19), instead of a plain text box, which can only show raw text. Writing our own on the browser's `contenteditable` would mean handling cursor, undo, paste and phone keyboards ourselves. Tiptap brings undo, shortcuts, and Enter continuing or ending a list. Measured with only the parts we need: about 116 KB gzipped, loaded only when a form with a review opens. Until it loads, or if it can't, the plain text box is shown.
- **Buttons:** **B**, list and Spoiler on the "My thoughts" label, each lit when the cursor is inside that format. Ctrl/Cmd+B for bold.
- **Spoilers while writing:** readable, on a tinted background, so you can edit them. They're covered everywhere else.
- **Undo:** Ctrl+Z undoes typing and buttons alike. This replaces today's Spoiler button, which sets the value from code and so loses the browser's undo history.
- **Where:** games, books and movies, in the library, friends' profiles, the roulette result and share images. Expense notes, trip notes and book synopses stay as they are.
- **MCP:** no change. It reads and writes the stored text, so Claude can write reviews with these marks.
- **Search** still matches the stored text: `the butler` won't find `the **butler**`. Accepted for now.

## Rules that must hold

- **A spoiler never leaks.** Spoilers are found first, over the whole text; bold and bullets are applied to what's left and can't uncover part of one. A spoiler that crosses lines or bullets is covered in each of them, and opens and closes as one.
- **Opening a review changes nothing.** The draft only changes when the user edits, so there's no false "unsaved changes" and no silent rewrite of old reviews.
- **Nothing is lost on a round trip.** Text → editor → text keeps every word, bold, bullet, spoiler and blank line. One parser serves both the reader and the editor, so they can't disagree.
- **No raw HTML.** The parser returns data and React renders it; never `dangerouslySetInnerHTML`.

## Steps

| Step | What | Who |
|---|---|---|
| R1 | Reading: `lib/collection/richText.ts` parses text into paragraphs and lists of runs (bold, spoiler) and writes them back to text; a `RichText` component replaces `SpoilerText` in the four places. Tests, including round trips and spoilers across lines, bullets and bold | implementer |
| R2 | Writing: add Tiptap; a lazily loaded `ReviewEditor` with the buttons, converting through `richText.ts`; it replaces the review text box and `wrapSpoiler`. Tests, `verify` on desktop and mobile | implementer |

The main session then checks both on `dev:local`: write, undo, paste, save, reopen, share image, a friend's profile, the roulette, and light mode at phone width. Typing on a real phone keyboard needs the user.

FRIENDS_LINE_PLAN comes after this, so the friend's card uses `RichText` from the start.
