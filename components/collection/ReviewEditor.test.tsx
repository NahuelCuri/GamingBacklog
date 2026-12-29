// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import ReviewEditor from "./ReviewEditor";

// jsdom has no layout, which ProseMirror asks for to keep the cursor in view.
beforeAll(() => {
  const none = () => Object.assign([], { item: () => null });
  Range.prototype.getClientRects = none;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  HTMLElement.prototype.getClientRects = none;
  document.elementFromPoint = () => null;
});

afterEach(cleanup);

const onChange = vi.fn<(text: string) => void>();
const props = { label: "My thoughts", placeholder: "What did you think?", className: "box", head: <div>My thoughts</div> };

function Field({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  return (
    <ReviewEditor
      {...props}
      value={value}
      onChange={(text) => {
        onChange(text);
        setValue(text);
      }}
    />
  );
}

function setup(start = "") {
  onChange.mockClear();
  render(<Field start={start} />);
  const box = screen.getByRole<HTMLElement & { editor: Editor }>("textbox", { name: "My thoughts" });
  return { box, editor: box.editor };
}

const last = () => onChange.mock.lastCall?.[0];
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const undo = (box: HTMLElement) => fireEvent.keyDown(box, { key: "z", ctrlKey: true });
const select = (editor: Editor, from: number, to = from) => act(() => void editor.commands.setTextSelection({ from, to }));
const type = (editor: Editor, text: string) =>
  act(() => {
    for (const c of text) {
      const { view } = editor;
      const { from, to } = view.state.selection;
      const insert = () => view.state.tr.insertText(c, from, to);
      if (!view.someProp("handleTextInput", (f) => f(view, from, to, c, insert))) view.dispatch(insert());
    }
  });
const paste = (box: HTMLElement, data: { "text/plain"?: string; "text/html"?: string }) =>
  fireEvent.paste(box, { clipboardData: { getData: (t: string) => data[t as keyof typeof data] ?? "", files: [], items: [] } });

describe("ReviewEditor", () => {
  it("shows the formatting, not the marks, and changes nothing on opening", () => {
    const { box } = setup("a **bold** word\n\n- item\n\nthe >!butler!< *did* it >!!<");
    expect(box.querySelector("strong")?.textContent).toBe("bold");
    expect(box.querySelector("li")?.textContent).toBe("item");
    expect(box.querySelector("[data-spoiler]")?.textContent).toBe("butler");
    expect(box.textContent).toBe("a bold worditemthe butler *did* it >!!<");
    expect(box.getAttribute("aria-multiline")).toBe("true");
    expect(box.className).toContain("box");
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["Bold", "one **two** three"],
    ["Spoiler", "one >!two!< three"],
    ["Bulleted list", "- one two three"],
  ])("%s formats and unformats", (name, expected) => {
    const { editor } = setup("one two three");
    select(editor, 5, 8);
    press(name);
    expect(last()).toBe(expected);
    expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("true");
    press(name);
    expect(last()).toBe("one two three");
    expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
  });

  it("gives back the exact original text when a change is undone", () => {
    // Not in the standard form: rewriting it would change it.
    const original = "* one\r\n>!two!<>!three!<";
    const { box, editor } = setup(original);
    select(editor, 3, 6);
    press("Bold");
    expect(last()).not.toBe(original);
    undo(box);
    expect(last()).toBe(original);
  });

  it("takes a new value from outside without reporting it or adding it to undo", () => {
    onChange.mockClear();
    const view = render(<ReviewEditor {...props} value="first" onChange={onChange} />);
    const box = screen.getByRole("textbox");
    view.rerender(<ReviewEditor {...props} value="**second**" onChange={onChange} />);
    expect(box.querySelector("strong")?.textContent).toBe("second");
    undo(box);
    expect(box.textContent).toBe("second");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("formats what's typed with the stored marks only", () => {
    const { editor } = setup();
    type(editor, "__a__ **b** >!c!< d");
    expect(last()).toBe("__a__ **b** >!c!< d");
    expect(editor.getText()).toBe("__a__ b c d");
  });

  it("starts, continues and ends a list, with Shift+Enter like Enter", () => {
    const { box, editor } = setup();
    type(editor, "- a");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    type(editor, "b");
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(box, { key: "Enter" });
    type(editor, "c");
    expect(last()).toBe("- a\n- b\nc");
  });

  it("leaves Tab alone inside a list", () => {
    const { box } = setup("- a\n- b");
    expect(fireEvent.keyDown(box, { key: "Tab" })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps blank lines and reads marks in pasted plain text", () => {
    const { box } = setup();
    paste(box, { "text/plain": "one\r\n\r\n**two**\n- >!three!<\n__four__" });
    expect(last()).toBe("one\n\n**two**\n- >!three!<\n__four__");
  });

  it("keeps a paste inside a spoiler hidden", () => {
    const { box, editor } = setup(">!ab!<");
    select(editor, 2);
    paste(box, { "text/plain": "x" });
    expect(last()).toBe(">!axb!<");
    paste(box, { "text/html": "<p><b>y</b><br>z</p>", "text/plain": "unused" });
    expect(last()).toBe(">!ax**y**\nzb!<");
  });

  it.each([
    ["<p>one<br>two</p>", "one\ntwo"],
    ["<div>one<br>\n<br>two</div>", "one\n\ntwo"],
    ["one<br><b>two</b>", "one\n**two**"],
    ["<p>one</p><br><p>two<br></p>", "one\n\ntwo"],
    ["<div>one</div><div><br></div><div>two</div>", "one\n\ntwo"],
    ["<ul><li>one<br>two</li></ul>", "- one\n- two"],
    ["<h1>one</h1><p><em>two</em> <a href='x'>three</a></p>", "one\ntwo three"],
  ])("keeps the lines of pasted HTML %j", (html, expected) => {
    const { box } = setup();
    paste(box, { "text/html": html, "text/plain": "unused" });
    expect(last()).toBe(expected);
  });

  it("copies as the marked text", () => {
    const { editor } = setup("a **b**\n\n- >!c!<\n- d");
    const copied = () => editor.view.serializeForClipboard(editor.state.selection.content()).text;
    act(() => void editor.commands.selectAll());
    expect(copied()).toBe("a **b**\n\n- >!c!<\n- d");
    // Inside one bullet: its words alone.
    select(editor, 10, 11);
    expect(copied()).toBe(">!c!<");
  });
});
