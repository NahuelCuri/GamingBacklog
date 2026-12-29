"use client";

// "My thoughts" shown as formatted text while it's written. The value in and out is still the
// marked text. Loaded on demand by ReviewField: nothing else may import Tiptap at run time.
import { Extension, Mark, markInputRule, mergeAttributes, Node as TiptapNode, type JSONContent } from "@tiptap/core";
import { Bold, starInputRegex } from "@tiptap/extension-bold";
import { Document } from "@tiptap/extension-document";
import { BulletList, ListItem } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Fragment, Slice, type Mark as DocMark, type Node as DocNode, type ResolvedPos } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formChip } from "@/components/ui/Pills";
import { fromDoc, toDoc } from "@/lib/collection/reviewDoc";

const Spoiler = Mark.create({
  name: "spoiler",
  // Outside bold, so bold text doesn't split the tint.
  priority: 101,
  parseHTML() {
    return [{ tag: "span[data-spoiler]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-spoiler": "", class: "rounded bg-text3/25" }), 0];
  },
  addInputRules() {
    return [markInputRule({ find: />!((?:(?!>!|!<).)+)!<$/, type: this.type })];
  },
});

/** A pasted <br>, only until splitBreaks turns it into a new line. */
const PastedBreak = TiptapNode.create({
  name: "pastedBreak",
  group: "inline",
  inline: true,
  parseHTML() {
    return [{ tag: "span[data-break]" }];
  },
  renderHTML() {
    return ["span", { "data-break": "" }];
  },
});

const ShiftEnter = Extension.create({
  name: "shiftEnter",
  addKeyboardShortcuts() {
    return { "Shift-Enter": () => this.editor.commands.keyboardShortcut("Enter") };
  },
});

const EXTENSIONS = [
  Document,
  Paragraph,
  Text,
  // Only ** is a stored mark: typing __name__ stays as typed.
  Bold.extend({
    addInputRules() {
      return [markInputRule({ find: starInputRegex, type: this.type })];
    },
  }),
  BulletList,
  // No nested lists, so Tab is left to move to the next field.
  ListItem.extend({
    content: "paragraph",
    addKeyboardShortcuts() {
      return { Enter: () => this.editor.commands.splitListItem(this.name) };
    },
  }),
  Spoiler,
  PastedBreak,
  ShiftEnter,
  UndoRedo,
];

/** The inline content of a paragraph, cut at its pasted breaks. */
function cutAtBreaks(content: Fragment): Fragment[] {
  const rows: DocNode[][] = [[]];
  content.forEach((node) => {
    if (node.type.name === "pastedBreak") rows.push([]);
    else rows[rows.length - 1].push(node);
  });
  // As in a browser, a break at the very end shows nothing.
  if (rows.length > 1 && !rows[rows.length - 1].length) rows.pop();
  return rows.map((row) => Fragment.fromArray(row));
}

/** A pasted block with a new paragraph (or bullet) after each of its breaks. */
function splitBreaks(node: DocNode): DocNode[] {
  if (node.type.name === "paragraph") return cutAtBreaks(node.content).map((row) => node.copy(row));
  const children = node.content.content.flatMap(splitBreaks);
  if (node.type.name === "listItem") return children.map((child) => node.copy(Fragment.from(child)));
  return [node.copy(Fragment.fromArray(children))];
}

/** Anything pasted inside a spoiler is part of it, so a paste can't uncover the middle of one. */
function transformPasted(slice: Slice, view: EditorView): Slice {
  const spoiler = view.state.selection.$from.marks().filter((mark) => mark.type.name === "spoiler");
  const { content, openStart, openEnd } = splitPasted(slice);
  return new Slice(Fragment.fromArray(content.content.map((node) => withMarks(node, spoiler))), openStart, openEnd);
}

function splitPasted(slice: Slice): Slice {
  const first = slice.content.firstChild;
  if (!first?.isInline) return new Slice(Fragment.fromArray(slice.content.content.flatMap(splitBreaks)), slice.openStart, slice.openEnd);
  const rows = cutAtBreaks(slice.content);
  if (rows.length === 1) return new Slice(rows[0], slice.openStart, slice.openEnd);
  const { paragraph } = first.type.schema.nodes;
  return new Slice(Fragment.fromArray(rows.map((row) => paragraph.create(null, row))), 1, 1);
}

function withMarks(node: DocNode, marks: readonly DocMark[]): DocNode {
  if (node.isText) return node.mark(marks.reduce((set, mark) => mark.addToSet(set), node.marks));
  return node.copy(Fragment.fromArray(node.content.content.map((child) => withMarks(child, marks))));
}

/** Pasted plain text, read like a stored review: blank lines stay, marks become formatting. */
function clipboardTextParser(text: string, $context: ResolvedPos): Slice {
  const doc = $context.doc.type.schema.nodeFromJSON(toDoc(text.replace(/\r\n?/g, "\n")));
  // Like typing, it takes on the formatting around it.
  const { content } = withMarks(doc, $context.marks());
  // A paragraph at either end joins the line it's pasted into; a list stays a list.
  const open = (node: DocNode | null) => (node?.type.name === "paragraph" ? 1 : 0);
  return new Slice(content, open(content.firstChild), open(content.lastChild));
}

/** Copying as plain text gives the marked text. */
function clipboardTextSerializer(slice: Slice): string {
  let { content, openStart, openEnd } = slice;
  // Part of one line: its words, without the bullet around them.
  while (content.childCount === 1 && content.firstChild && !content.firstChild.isTextblock && openStart > 0 && openEnd > 0) {
    content = content.firstChild.content;
    openStart--;
    openEnd--;
  }
  const nodes: JSONContent[] = content.toJSON() ?? [];
  return fromDoc({ type: "doc", content: content.firstChild?.isInline ? [{ type: "paragraph", content: nodes }] : nodes });
}

function transformPastedHTML(html: string): string {
  return html.replace(/<br class="Apple-interchange-newline">/g, "").replace(/<br\b[^>]*>[ \t\r\n]*/gi, "<span data-break></span>");
}

const activeTint = {
  color: "var(--accent)",
  background: "color-mix(in srgb, var(--accent) 13%, transparent)",
  borderColor: "color-mix(in srgb, var(--accent) 30%, transparent)",
};

export default function ReviewEditor({
  value,
  onChange,
  label,
  placeholder,
  className,
  head,
  autoFocus = false,
}: {
  value: string;
  onChange(text: string): void;
  label: string;
  placeholder?: string;
  className: string;
  /** The field's label, shown left of the buttons. */
  head: ReactNode;
  autoFocus?: boolean;
}) {
  const [initial] = useState(() => ({
    content: toDoc(value),
    extensions: [...EXTENSIONS, Placeholder.configure({ placeholder: placeholder ?? "" })],
  }));
  /** The text the content was loaded from: back at that content, it's returned untouched. */
  const opened = useRef(value);
  /** The text the content stands for now, to tell an outside change from our own. */
  const shown = useRef(value);

  const editor = useEditor({
    // Only ever rendered in the browser (ReviewField loads it from an effect).
    immediatelyRender: true,
    extensions: initial.extensions,
    content: initial.content,
    // They'd turn pasted __x__ into bold; pasted marks are read by clipboardTextParser.
    enablePasteRules: false,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: "g-editor " + className },
      clipboardTextParser,
      clipboardTextSerializer,
      transformPasted,
      transformPastedHTML,
    },
    onUpdate: ({ editor }) => {
      const untouched = editor.state.doc.eq(editor.schema.nodeFromJSON(toDoc(opened.current)));
      const text = untouched ? opened.current : fromDoc(editor.getJSON());
      shown.current = text;
      onChange(text);
    },
  });

  useEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    opened.current = value;
    editor
      .chain()
      .command(({ tr }) => {
        tr.setMeta("addToHistory", false);
        return true;
      })
      .setContent(toDoc(value), { emitUpdate: false })
      .run();
  }, [editor, value]);

  useEffect(() => {
    if (autoFocus) editor.commands.focus("end");
  }, [editor, autoFocus]);

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({ bold: editor.isActive("bold"), list: editor.isActive("bulletList"), spoiler: editor.isActive("spoiler") }),
  });

  const button = (name: string, title: string, on: boolean, press: () => void, face: ReactNode) => (
    <button
      type="button"
      aria-label={name}
      aria-pressed={on}
      title={title}
      // Keeps the selection in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={press}
      className={formChip + " flex min-h-[26px] min-w-[30px] items-center justify-center"}
      style={on ? activeTint : undefined}
    >
      {face}
    </button>
  );

  return (
    <>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        {head}
        <div className="flex gap-1.5">
          {button("Bold", "Bold (Ctrl/Cmd+B)", active.bold, () => editor.chain().focus().toggleBold().run(), <span className="font-bold">B</span>)}
          {button("Bulleted list", "Bulleted list", active.list, () => editor.chain().focus().toggleBulletList().run(), <ListGlyph />)}
          {button("Spoiler", "Hide the selected text until it's clicked", active.spoiler, () => editor.chain().focus().toggleMark("spoiler").run(), "Spoiler")}
        </div>
      </div>
      <EditorContent editor={editor} />
    </>
  );
}

function ListGlyph() {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden>
      <path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />
    </svg>
  );
}
