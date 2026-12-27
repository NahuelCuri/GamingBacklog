import { describe, expect, it } from "vitest";
import { parseSpoilers, wrapSpoiler } from "./spoilers";

const plain = (text: string) => ({ text, spoiler: false });
const hidden = (text: string) => ({ text, spoiler: true });

describe("parseSpoilers", () => {
  it("leaves text without marks alone", () => {
    expect(parseSpoilers("Great run.")).toEqual([plain("Great run.")]);
    expect(parseSpoilers("")).toEqual([]);
  });

  it("splits out one spoiler and drops its marks", () => {
    expect(parseSpoilers("The >!butler!< did it")).toEqual([plain("The "), hidden("butler"), plain(" did it")]);
  });

  it("takes the shortest match for two in a line", () => {
    expect(parseSpoilers(">!a!< and >!b!<")).toEqual([hidden("a"), plain(" and "), hidden("b")]);
  });

  it("spans lines", () => {
    expect(parseSpoilers("x >!one\ntwo!< y")).toEqual([plain("x "), hidden("one\ntwo"), plain(" y")]);
  });

  it("leaves an unclosed mark as text", () => {
    expect(parseSpoilers("so >!it ends")).toEqual([plain("so >!it ends")]);
  });

  it("leaves an empty mark as text without swallowing a later spoiler", () => {
    expect(parseSpoilers(">!!< a >!b!<")).toEqual([plain(">!!< a "), hidden("b")]);
  });

  it("handles a text that is only a spoiler", () => {
    expect(parseSpoilers(">!all!<")).toEqual([hidden("all")]);
  });
});

describe("wrapSpoiler", () => {
  /** Runs it on the text between [ and ], and marks the resulting selection the same way. */
  const press = (marked: string) => {
    const start = marked.indexOf("[");
    const end = marked.indexOf("]") - 1;
    const r = wrapSpoiler(marked.replace("[", "").replace("]", ""), start, end);
    return r.text.slice(0, r.start) + "[" + r.text.slice(r.start, r.end) + "]" + r.text.slice(r.end);
  };

  it("wraps the selection and keeps the words selected", () => {
    expect(press("The [butler] did it")).toBe("The >![butler]!< did it");
  });

  it("leaves spaces and line breaks outside the marks", () => {
    expect(press("The[ butler \n]did it")).toBe("The >![butler]!< \ndid it");
  });

  it("inserts empty marks when nothing but whitespace is selected", () => {
    expect(press("The [] end")).toBe("The >![]!< end");
    expect(press("The[ ]end")).toBe("The>![]!< end");
  });

  it("removes marks selected with the words", () => {
    expect(press("The [>!butler!<] did it")).toBe("The [butler] did it");
  });

  it("removes marks sitting right outside the selection", () => {
    expect(press("The >![butler]!< did it")).toBe("The [butler] did it");
  });

  it("removes the marks from anywhere inside a spoiler", () => {
    expect(press("The >!old [butler] did!< it")).toBe("The [old butler did] it");
    expect(press("The >!but[]ler!< did it")).toBe("The [butler] did it");
    expect(press("The >![]!< end")).toBe("The [] end");
  });

  // Nested marks would show the text after the inner spoiler.
  it("joins the spoilers a selection covers or runs into", () => {
    expect(press("[>!a!< and >!b!<]")).toBe(">![a and b]!<");
    expect(press("so [x >!a] b!< c")).toBe("so >![x a b]!< c");
  });
});
