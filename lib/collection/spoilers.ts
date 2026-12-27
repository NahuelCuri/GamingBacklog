// Spoiler marks in free text, Reddit's >!text!<. The marks are stored as part of the text.

export interface TextPart {
  text: string;
  spoiler: boolean;
}

const MARKED = />!([\s\S]*?)!</g;

/** Splits on >!…!< (shortest match, across lines); unclosed and empty marks stay as text. */
export function parseSpoilers(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let done = 0;
  // `*?` so an empty >!!< matches as itself instead of running on into the next spoiler.
  for (const m of text.matchAll(MARKED)) {
    if (!m[1]) continue;
    if (m.index > done) parts.push({ text: text.slice(done, m.index), spoiler: false });
    parts.push({ text: m[1], spoiler: true });
    done = m.index + m[0].length;
  }
  if (done < text.length) parts.push({ text: text.slice(done), spoiler: false });
  return parts;
}

/**
 * The Spoiler button: wraps the selection in marks. Inside one spoiler it removes that spoiler's
 * marks instead. Marks never nest (the text after the inner one would show), so a selection that
 * runs into other spoilers grows to cover them and becomes one. Returns the new text and selection.
 */
export function wrapSpoiler(text: string, start: number, end: number): { text: string; start: number; end: number } {
  const selected = text.slice(start, end);
  const words = selected.trim();
  // Spaces and line breaks at the ends stay outside the marks.
  let from = words ? start + selected.length - selected.trimStart().length : start;
  let to = from + words.length;
  const touched = [...text.matchAll(MARKED)].map((m) => ({ from: m.index, to: m.index + m[0].length, inner: m[1] })).filter((m) => from < m.to && to > m.from);
  if (touched.length === 1 && from >= touched[0].from && to <= touched[0].to) {
    const m = touched[0];
    return { text: text.slice(0, m.from) + m.inner + text.slice(m.to), start: m.from, end: m.from + m.inner.length };
  }
  for (const m of touched) {
    from = Math.min(from, m.from);
    to = Math.max(to, m.to);
  }
  const inner = text.slice(from, to).replace(/>!|!</g, "");
  return { text: text.slice(0, from) + ">!" + inner + "!<" + text.slice(to), start: from + 2, end: from + 2 + inner.length };
}
