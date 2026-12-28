// A review's marked text <-> the document the editor works on. Parsing and writing are
// richText.ts's, so the editor and the reader can't disagree. Not re-exported from the index:
// only the lazily loaded editor needs it.
import type { JSONContent } from "@tiptap/core";
import { parseRich, writeRich, type RichLine, type RichRun } from "./richText";

function textNodes(runs: RichRun[]): JSONContent[] {
  // The editor has no spoiler numbers: neighbours that now look the same must be one node.
  const merged: { text: string; bold: boolean; spoiler: boolean }[] = [];
  for (const { text, bold, spoiler } of runs) {
    const hidden = spoiler !== null;
    const last = merged.at(-1);
    if (last && last.bold === bold && last.spoiler === hidden) last.text += text;
    else merged.push({ text, bold, spoiler: hidden });
  }
  return merged.map(({ text, bold, spoiler }) => ({
    type: "text",
    text,
    marks: [...(spoiler ? [{ type: "spoiler" }] : []), ...(bold ? [{ type: "bold" }] : [])],
  }));
}

export function toDoc(text: string): JSONContent {
  const blocks: JSONContent[] = [];
  for (const { bullet, runs } of parseRich(text)) {
    const paragraph: JSONContent = runs.length ? { type: "paragraph", content: textNodes(runs) } : { type: "paragraph" };
    if (!bullet) {
      blocks.push(paragraph);
      continue;
    }
    const item: JSONContent = { type: "listItem", content: [paragraph] };
    const last = blocks.at(-1);
    if (last?.type === "bulletList") last.content?.push(item);
    else blocks.push({ type: "bulletList", content: [item] });
  }
  return { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] };
}

export function fromDoc(doc: JSONContent): string {
  const lines: RichLine[] = [];
  let spoilers = 0;
  // The spoiler of the last text so far: spoiler text right after it, even lines later, joins it.
  // Every other stretch needs its own number, or writeRich would hide what's between them.
  let before: number | null = null;
  const visit = (node: JSONContent, bullet: boolean) => {
    if (node.type !== "paragraph") {
      node.content?.forEach((child) => visit(child, bullet || node.type === "listItem"));
      return;
    }
    const runs: RichRun[] = [];
    for (const { text, marks } of node.content ?? []) {
      if (!text) continue;
      const has = (type: string) => !!marks?.some((m) => m.type === type);
      before = has("spoiler") ? (before ?? spoilers++) : null;
      runs.push({ text, bold: has("bold"), spoiler: before });
    }
    lines.push({ bullet, runs });
  };
  visit(doc, false);
  return writeRich(lines);
}
