# Plan: spoiler text

Status: P1 and P2 merged into `next` 2026-12-27 (`872f5b5`), not released.

**Goal:** mark part of a review as a spoiler, like Reddit. It shows as a solid bar until you click it.

No database change: the marks are part of the text.

## Decisions

- **Syntax:** Reddit's `>!text!<`. A mark that isn't closed shows as normal text. A spoiler can span lines.
- **Where:** "My thoughts" in games, books and movies. Trip notes later, if wanted.
- **Writing:** a small "Spoiler" button by the field wraps the selected text (or inserts empty marks at the cursor). Typing the marks works too. The form always shows the raw text.
- **Reading:** covered until clicked; clicking again covers it. Each spoiler opens on its own. It's a real button, so the keyboard works, and screen readers hear "Spoiler, show" rather than the text.
- **Your own reviews:** covered as well, so you see what others see.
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

### P1: show spoilers ✅ (2026-12-27)

**Goal:** `>!text!<` in a review shows as a bar that opens on click, in the four places above.

**Files:** `lib/collection/spoilers.ts` (new), `lib/collection/spoilers.test.ts` (new), `lib/collection/index.ts` (only if it re-exports modules by name), `components/ui/SpoilerText.tsx` (new), `components/ui/SpoilerText.test.tsx` (new), `components/collection/ItemTable.tsx`, `components/collection/RouletteView.tsx`, `components/profile/SharedLibrary.tsx`, `components/collection/share/ShareCardDialog.tsx`, `components/profile/ProfilePage.test.tsx`.

**Changes**
1. `spoilers.ts`:
   - `export interface TextPart { text: string; spoiler: boolean }`
   - `parseSpoilers(text: string): TextPart[]`: splits on `>!…!<`, shortest match, across lines. Marks are dropped from spoiler parts. No empty parts. An unclosed `>!` and an empty `>!!<` stay as normal text; an empty one must not swallow a later spoiler (`>!!< a >!b!<` hides only `b`).
2. `SpoilerText({ text, covered = false }: { text: string; covered?: boolean })`: normal parts as text, spoiler parts as `Spoiler`. No wrapper element.
   - `Spoiler` is a `<span role="button" tabIndex={0}>`, not a `<button>`: a button is an inline block and wouldn't wrap across lines like the text around it. Local `useState` for open.
   - Covered: `aria-label="Spoiler, show"`, `aria-expanded={false}`, text transparent and not selectable on a `bg-text3/25` bar (solid was too bright), `title="Show spoiler"`. Open: no `aria-label`, `aria-expanded`, a faint `bg-wc`, `title="Hide spoiler"`. Both: `cursor-pointer rounded-[4px] px-[3px]`, `box-decoration-clone`, a short colour transition.
   - Click, Enter and Space toggle it. Space must not scroll. Stop propagation of the click and of those keys, so a row behind it doesn't react.
   - `covered`: a plain `<span>` with the covered look, no role, no tabIndex, no handlers (share image).
   - Reset when the text changes: key each spoiler by its index and text.
3. Use `<SpoilerText text={…} />` for the review in `ItemTable` (keep `cfg.reviewEmpty` when there's none), `RouletteView` and `SharedLibrary`; `<SpoilerText text={…} covered />` in `ShareCardDialog`.
4. Tests:
   - `parseSpoilers`: none, one, two in a line, across lines, unclosed, empty followed by a real one, only a spoiler.
   - `SpoilerText`: covered at first; click, Enter and Space toggle; two are independent; `covered` renders no button; a click doesn't reach a parent handler.
   - `ProfilePage.test.tsx`: a shared review with a spoiler shows the "Spoiler, show" button when the row is expanded.

**Don't:** touch the form, the database, search, the MCP, or trip notes. Don't use `dangerouslySetInnerHTML`.

**Verify:** `npm run check`; `npm run verify -- games`.

### P2: the Spoiler button ✅ (2026-12-27)

**Goal:** select text in "My thoughts", press Spoiler, and it's wrapped in marks.

**Files:** `lib/collection/spoilers.ts`, `lib/collection/spoilers.test.ts`, `components/collection/ItemModal.tsx`, `components/collection/ItemModal.spoiler.test.tsx` (new; follow the setup of `ItemModal.feature.test.tsx`).

**Changes**
1. `wrapSpoiler(text: string, start: number, end: number): { text: string; start: number; end: number }`, returning the new text and selection:
   - A selection is wrapped in marks; the same words stay selected, without the marks.
   - Spaces and line breaks at the selection's ends stay outside the marks.
   - Nothing (or only whitespace) selected: insert `>!!<` at `start`, cursor between the marks.
   - The selection or cursor is inside one spoiler: remove its marks and select its words.
   - The selection runs into other spoilers: they join into one. Marks never nest, since the text after the inner one would show (review fix).
2. `ItemModal`, `longtext` case, only when `f.key === cfg.detail.reviewField` and the library is in `SHARED_COLLECTIONS` (so not expenses, nor a book's synopsis): the label row becomes a flex row with the label on the left and a small `type="button"` "Spoiler" on the right, in the `chipBtn` style, `title="Hide the selected text until it's clicked"`. The other longtext fields don't change.
   - A ref to the textarea. On click: read its selection, `set(f.key, next.text)`, then focus it and restore the selection once React has written the new value.
   - `onMouseDown` prevents default, so the selection stays visible.
3. Tests: `wrapSpoiler` for each case above. The form: select words, press Spoiler, the textarea has the marks; pressing again removes them; the expenses form has no Spoiler button.

**Don't:** change saving, or add a preview.

**Verify:** `npm run check`; `npm run verify -- games`, and again with `--mobile`.
