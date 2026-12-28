import { describe, expect, it } from "vitest";
import { fromDoc, toDoc } from "./reviewDoc";

describe("reviewDoc", () => {
  it("builds paragraphs, one list for neighbouring bullets, and marks", () => {
    expect(toDoc("a **b**\n\n- c\n- >!d!<")).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "a ", marks: [] }, { type: "text", text: "b", marks: [{ type: "bold" }] }] },
        { type: "paragraph" },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "c", marks: [] }] }] },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "d", marks: [{ type: "spoiler" }] }] }] },
          ],
        },
      ],
    });
    expect(toDoc("")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it.each([
    "",
    "Great run.",
    "one\n\ntwo\n\n\nthree\n",
    "- a\n- b\n\n- c",
    "- ",
    "intro\n- **bold** and *stars* 5 * 3\n- x\noutro",
    "The >!butler!< did it",
    ">!one\ntwo!<",
    ">!one\n\ntwo!< three",
    "x >!a\n- b\n- c!< y",
    ">!a **b** c!<",
    "**a >!b!< c**",
    "**a >!b** c!<",
    ">!a!< and >!b!<",
    ">!a!< x\n>!b!<",
  ])("keeps %j through the editor's document", (text) => {
    expect(fromDoc(toDoc(text))).toBe(text);
  });

  it("makes one spoiler of pieces that touch, on a line or over lines", () => {
    expect(fromDoc(toDoc(">!a!<>!b!<"))).toBe(">!ab!<");
    expect(fromDoc(toDoc(">!a!<\n\n>!b!<"))).toBe(">!a\n\nb!<");
    expect(fromDoc(toDoc("x >!a!<\n>!b!< y"))).toBe("x >!a\nb!< y");
  });

  it("gives spoilers with text between them their own marks", () => {
    expect(fromDoc(toDoc(">!a!< b >!c!<"))).toBe(">!a!< b >!c!<");
    expect(fromDoc(toDoc(">!a!<\nb\n>!c!<"))).toBe(">!a!<\nb\n>!c!<");
  });
});
