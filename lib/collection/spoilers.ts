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
