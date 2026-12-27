import { describe, expect, it } from "vitest";
import { parseSpoilers } from "./spoilers";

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
