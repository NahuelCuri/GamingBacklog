// The formatting in reviews: **bold**, lines starting with "- " as bullets, and >!spoilers!<.
// The reader and the editor both go through here, so they can't disagree.
import { parseSpoilers } from "./spoilers";

/** `spoiler`: which spoiler the text belongs to; the same number on several lines is one spoiler. */
export interface RichRun {
  text: string;
  bold: boolean;
  spoiler: number | null;
}

/** One line of the text. A blank line has no runs. */
export interface RichLine {
  bullet: boolean;
  runs: RichRun[];
}

/** One UTF-16 unit of a line and its formats. */
interface Char {
  c: string;
  bold: boolean;
  spoiler: number | null;
}

const BULLET = /^[-*] /;
const BOLD = /\*\*(\S|\S.*?\S)\*\*(?!\*)/g;

const textOf = (chars: Char[]) => chars.map((ch) => ch.c).join("");

function toLine(chars: Char[]): RichLine {
  const bullet = BULLET.test(textOf(chars));
  const rest = bullet ? chars.slice(2) : chars;
  const marks = new Set<number>();
  for (const m of textOf(rest).matchAll(BOLD)) {
    const end = m.index + m[0].length;
    for (const i of [m.index, m.index + 1, end - 2, end - 1]) marks.add(i);
    for (let i = m.index + 2; i < end - 2; i++) rest[i].bold = true;
  }
  const runs: RichRun[] = [];
  rest.forEach(({ c, bold, spoiler }, i) => {
    if (marks.has(i)) return;
    const last = runs.at(-1);
    if (last && last.bold === bold && last.spoiler === spoiler) last.text += c;
    else runs.push({ text: c, bold, spoiler });
  });
  return { bullet, runs };
}

export function parseRich(text: string): RichLine[] {
  if (!text) return [];
  // Spoilers first, over the whole text: nothing found after can uncover part of one.
  const lines: Char[][] = [[]];
  let spoilers = 0;
  for (const part of parseSpoilers(text.replace(/\r\n/g, "\n"))) {
    const spoiler = part.spoiler ? spoilers++ : null;
    for (const c of part.text.split("")) {
      if (c === "\n") lines.push([]);
      else lines[lines.length - 1].push({ c, bold: false, spoiler });
    }
  }
  return lines.map(toLine);
}

/** Removes >! and !< from spoiler text, which would show the rest of it. */
function removeMarks(chars: Char[]) {
  for (let i = 0; i < chars.length - 1; i++) {
    const { spoiler } = chars[i];
    const pair = chars[i].c + chars[i + 1].c;
    if (spoiler === null || chars[i + 1].spoiler !== spoiler || (pair !== ">!" && pair !== "!<")) continue;
    chars.splice(i, 2);
    // Removing one can leave another across the gap, so look again from just before it.
    i = Math.max(i - 2, -1);
  }
}

/** Where each stretch of bold starts and ends, without the spaces at its ends. */
function boldEdges(chars: Char[]): { opens: Set<number>; closes: Set<number> } {
  const opens = new Set<number>();
  const closes = new Set<number>();
  for (let from = 0; from < chars.length; from++) {
    if (!chars[from].bold) continue;
    let to = from;
    while (to + 1 < chars.length && chars[to + 1].bold) to++;
    const stretch = textOf(chars.slice(from, to + 1));
    const words = stretch.trim();
    if (words) {
      const first = from + stretch.length - stretch.trimStart().length;
      opens.add(first);
      closes.add(first + words.length - 1);
    }
    from = to;
  }
  return { opens, closes };
}

export function writeRich(lines: RichLine[]): string {
  const rows = lines.map((line) => {
    const chars: Char[] = line.runs.flatMap(({ text, bold, spoiler }) => text.split("").map((c) => ({ c, bold, spoiler })));
    removeMarks(chars);
    return { bullet: line.bullet, chars };
  });
  const first = new Map<number, Char>();
  const last = new Map<number, Char>();
  for (const ch of rows.flatMap((r) => r.chars)) {
    if (ch.spoiler === null) continue;
    if (!first.has(ch.spoiler)) first.set(ch.spoiler, ch);
    last.set(ch.spoiler, ch);
  }
  return rows
    .map(({ bullet, chars }) => {
      const { opens, closes } = boldEdges(chars);
      let out = bullet ? "- " : "";
      chars.forEach((ch, i) => {
        if (ch.spoiler !== null && first.get(ch.spoiler) === ch) out += ">!";
        if (opens.has(i)) out += "**";
        out += ch.c;
        if (closes.has(i)) out += "**";
        if (ch.spoiler !== null && last.get(ch.spoiler) === ch) out += "!<";
      });
      return out;
    })
    .join("\n");
}
