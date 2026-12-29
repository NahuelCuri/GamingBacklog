# Plan: formatting in reviews

Status: R1 and R2 done 2026-12-27 on `feat/review-formatting`, not merged. Not checked: a real phone keyboard, Firefox, Safari, pasting from Word or Google Docs.

**Goal:** "My thoughts" can have paragraphs, **bold** and bulleted lists, next to the spoilers it already has (SPOILER_PLAN). While writing, you see the formatting itself, never the marks (decided 2026-12-27).

No database change: the text is stored with marks in it, like spoilers. The user doesn't see them.

## Decisions

- **Formats:** bold, bulleted lists, spoilers, line breaks. Stored as `**bold**`, lines starting with `- ` (`* ` is read too), and `>!text!<`.
- **No italics** (decided 2026-12-27). Reviews keep their all-italic look; `*word*` shows as typed.
- **Not included:** headings, links, images, sizes, colours, numbered or nested lists. Pasted text keeps bold and bullets and loses the rest.
- **Line breaks:** shown as written. Today they collapse, so a review in paragraphs reads as one block. A blank line leaves a gap.
- **Stray characters stay text:** a bold mark needs a partner on the same line and no space just inside it. A review that already has a matching pair will show formatted.
- **Editor library: Tiptap** (decided 2026-12-27) (MIT, supports React 19), instead of a plain text box, which can only show raw text. Writing our own on the browser's `contenteditable` would mean handling cursor, undo, paste and phone keyboards ourselves. Tiptap brings undo, shortcuts, and Enter continuing or ending a list. Measured with only the parts we need: about 116 KB gzipped, loaded only when a form with a review opens. Until it loads, or if it can't, the plain text box is shown.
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

### R1: showing formatting ✅ (2026-12-27)

**Goal:** bold, bullets and line breaks show in the four places reviews appear, with spoilers working as before.

**Files:** `lib/collection/richText.ts` (new), `lib/collection/richText.test.ts` (new), `lib/collection/index.ts`, `components/ui/RichText.tsx` and `components/ui/RichText.test.tsx` (`git mv` from `SpoilerText*`), `components/collection/ItemTable.tsx`, `components/collection/RouletteView.tsx`, `components/profile/SharedLibrary.tsx`, `components/collection/share/ShareCardDialog.tsx`, `components/profile/ProfilePage.test.tsx`.

**Changes**
1. `richText.ts` (re-export from `index.ts`):
   ```ts
   /** `spoiler`: which spoiler the text belongs to; the same number on several lines is one spoiler. */
   export interface RichRun { text: string; bold: boolean; spoiler: number | null }
   /** One line of the text. A blank line has no runs. */
   export interface RichLine { bullet: boolean; runs: RichRun[] }
   export function parseRich(text: string): RichLine[]
   export function writeRich(lines: RichLine[]): string
   ```
   - `parseRich`: turn `\r\n` into `\n`. Call `parseSpoilers` on the whole text first, numbering the spoiler parts 0, 1, 2…, then split into lines while keeping which characters belong to which spoiler. On each line, now without spoiler marks: a leading `- ` or `* ` makes it a bullet and is dropped (also when it's inside a spoiler). Then `**bold**` with `/\*\*(\S|\S.*?\S)\*\*(?!\*)/g`; the marks are dropped. Bold may start or end inside a spoiler: every character keeps its own spoiler number, so nothing hidden can show. Merge neighbouring characters with the same bold and spoiler into one run; no empty runs. `""` gives `[]`.
   - `writeRich`: the reverse, lines joined by `\n`, bullets written as `- `. Each spoiler number gets one `>!` before its first character and one `!<` after its last, even when it crosses lines (after the `- ` of a bullet, not before). Each stretch of bold in a line, across runs, gets one pair of `**`, with spaces at its ends moved outside; bold that is only spaces gets none. Where marks meet: close bold, close spoiler, open spoiler, open bold. Spoiler text must not contain `>!` or `!<`, or the rest would show: remove them from it, repeating until none are left (`!!<<` leaves another after one pass), also when split over two runs.
2. `RichText({ text, covered = false }: { text: string; covered?: boolean })` replaces `SpoilerText`, with its bar look, click, keys, labels and stopped propagation unchanged.
   - Lines that aren't bullets are `<div>`s; a blank one holds a `<br />` so it keeps its height. Neighbouring bullets share one `<ul className="list-disc pl-[1.4em]">` with an `<li>` each. Bold is `<strong className="font-bold">`.
   - Neighbouring runs with the same spoiler number on a line are inside one spoiler span, so bold in a spoiler doesn't split the bar.
   - Which spoilers are open lives in `RichText`, by number: opening one opens every piece of it, on all its lines. It resets when `text` changes.
3. Use `RichText` in the four places (`covered` in `ShareCardDialog`). They stay italic. `SpoilerText` is gone.
4. Tests:
   - `parseRich`: plain; two lines; a blank line; `- ` and `* ` bullets; `-x` and `5 * 3 * 2` stay text; bold; `**` unclosed, `** a **` and `****` stay text; `*word*` stays text; `***x***` is bold `*x*`; a spoiler over lines and bullets has one number; bold in a spoiler, around one, and crossing its edge.
   - `writeRich`: for a list of samples of all of the above, `parseRich(writeRich(parseRich(t)))` equals `parseRich(t)`; for text in the standard form, `writeRich(parseRich(t)) === t`; spaces at the ends of bold; `!<` typed inside a spoiler, whole, nested (`!!<<`) and split over runs, never leaves part of it outside.
   - `RichText`: the existing `SpoilerText` tests, moved; bold, list and blank line render; a spoiler over two bullets opens both with one click; bold in a spoiler is one button; opening resets on new text; `covered` with several lines has no button.
   - `ProfilePage.test.tsx`: still passes; add bold to the shared review it uses.

**Don't:** touch the item form or `wrapSpoiler` (R2), add a library, use `dangerouslySetInnerHTML`, or change the italic look.

**Verify:** `npm run check`; `npm run verify -- games`.

### R2: the editor ✅ (2026-12-27)

**Goal:** "My thoughts" for games, books and movies shows bold, bullets and spoilers as you write them. The draft still holds the marked text.

**Files:** `package.json` and lockfile, `lib/collection/reviewDoc.ts` and test (new), `components/collection/ReviewEditor.tsx` and test (new), `components/collection/ReviewField.tsx` (new), `components/collection/ItemModal.tsx`, `components/collection/ItemModal.spoiler.test.tsx` (rename to `ItemModal.review.test.tsx`), `lib/collection/spoilers.ts` and test, `lib/hooks/useDialog.ts`, `app/globals.css`.

**Changes**
1. Dependencies, all the same version, `^3.35.3`: `@tiptap/react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/extension-document`, `-paragraph`, `-text`, `-bold`, `-list`, and `@tiptap/extensions` (`UndoRedo`, `Placeholder`). Not `starter-kit`.
2. `reviewDoc.ts`, pure, only type imports from Tiptap (`JSONContent`), **not** re-exported from `lib/collection/index.ts`:
   - `toDoc(text: string): JSONContent`: `parseRich` lines to a `doc`; a line is a `paragraph`, neighbouring bullets share a `bulletList` of `listItem`s with one paragraph each. Marks `bold` and `spoiler`. `""` gives one empty paragraph.
   - `fromDoc(doc: JSONContent): string`: back to `RichLine[]`, then `writeRich`. Spoiler text that touches the spoiler text before it, on the same line or at the end of the last line that has text, is the same spoiler; otherwise it gets a new number.
3. `ReviewEditor.tsx` (default export; the only file importing Tiptap at run time). Props `{ value: string; onChange(text: string): void; label: string; placeholder?: string; className: string; head: ReactNode; autoFocus?: boolean }`; `head` is the field's label, shown left of the buttons.
   - Schema: Document, Paragraph, Text, Bold, BulletList, ListItem with `content: "paragraph"` (no nesting, so Tab leaves the editor), a `Spoiler` mark (`span[data-spoiler]`, tinted `bg-text3/25` and rounded, text readable; an input rule turns a typed `>!text!<` into one; `toggleMark`), UndoRedo, Placeholder. Shift+Enter does what Enter does.
   - `onUpdate` calls `onChange(fromDoc(json))`. If the document equals the one built from the text it was opened with, pass that original text back unchanged, so undoing everything leaves the draft clean. Never call `onChange` on mount.
   - When `value` changes from outside (another draft in the docked panel, a field blanked by a status change), replace the content without emitting and without adding to the undo history.
   - Paste: plain text goes through `toDoc` (`clipboardTextParser`), keeping blank lines and reading marks; copying as plain text gives the marked text (`clipboardTextSerializer`). In pasted HTML a `<br>` starts a new line; anything outside the schema loses its formatting but keeps its words.
   - Attributes: `role="textbox"`, `aria-multiline="true"`, `aria-label={label}`, and `className`, the text box's look.
   - Buttons, right of the label: **B** ("Bold", title with the shortcut), a list icon ("Bulleted list"), "Spoiler". `chipBtn` look, `aria-pressed` and an accent tint when active (`useEditorState`), `onMouseDown` prevents default so the selection stays.
4. `ReviewField.tsx`: loads `ReviewEditor` with a dynamic `import()` when it mounts, keeping it in module scope so the next form has it at once. Until then, or if loading fails, it shows today's textarea with the label and no buttons. If the textarea has focus when the editor arrives, the editor takes the focus, cursor at the end.
5. `ItemModal.tsx`: `ReviewField` when `f.key === cfg.detail.reviewField && c !== null`; other long texts keep the textarea. Remove `markSpoiler`, the ref and `flushSync`. Remove `wrapSpoiler` and its tests.
6. `useDialog.ts`: add `[contenteditable="true"]` to `FOCUSABLE`.
7. `globals.css`: give the editor the textarea's focus ring, the 16px size on phones (iOS zooms in on smaller text), list bullets and the placeholder colour.
8. Tests:
   - `reviewDoc`: `fromDoc(toDoc(t)) === t` for text in the standard form, with blank lines, bullets, bold and spoilers over several lines; a spoiler over two lines is one; two apart on a line are two.
   - `ReviewEditor` (jsdom): shows `<strong>`, `<li>` and the spoiler without marks; no `onChange` on mount; each button changes the text and pressing it again takes it back; undo after a button gives the exact original text; a new `value` from outside replaces the content without `onChange`; plain and HTML paste keep line breaks.
   - Item form: the buttons are there once for a book (by the review, not the synopsis), not for expenses; saving a game with an untouched review saves the same text; if the editor can't load, the textarea works.

**Don't:** change how reviews are shown (R1), the MCP, the database, or expense/trip notes. Don't store HTML or JSON. If jsdom lacks something Tiptap needs, stub it in the test file only.

**Verify:** `npm run check`; `npm run verify -- games books`; `npm run build` with the editor in its own chunk, not in the page's first load.
