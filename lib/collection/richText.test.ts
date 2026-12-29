import { describe, expect, it } from "vitest";
import { parseRich, writeRich, type RichLine, type RichRun } from "./richText";

const run = (text: string, bold = false, spoiler: number | null = null): RichRun => ({ text, bold, spoiler });
const plain = (text: string) => run(text);
const bold = (text: string) => run(text, true);
const line = (...runs: RichRun[]): RichLine => ({ bullet: false, runs });
const bullet = (...runs: RichRun[]): RichLine => ({ bullet: true, runs });

describe("parseRich", () => {
  it("reads plain lines, keeping blank ones", () => {
    expect(parseRich("")).toEqual([]);
    expect(parseRich("Great run.")).toEqual([line(plain("Great run."))]);
    expect(parseRich("one\ntwo")).toEqual([line(plain("one")), line(plain("two"))]);
    expect(parseRich("one\r\n\r\ntwo")).toEqual([line(plain("one")), line(), line(plain("two"))]);
  });

  it("reads - and * bullets", () => {
    expect(parseRich("- a\n* b")).toEqual([bullet(plain("a")), bullet(plain("b"))]);
    expect(parseRich("-x\n5 * 3 * 2")).toEqual([line(plain("-x")), line(plain("5 * 3 * 2"))]);
  });

  it("reads bold", () => {
    expect(parseRich("a **b c** d **e**")).toEqual([line(plain("a "), bold("b c"), plain(" d "), bold("e"))]);
    expect(parseRich("***x***")).toEqual([line(bold("*x*"))]);
  });

  it.each(["**open", "** a **", "****", "*word*"])("leaves %s as text", (text) => {
    expect(parseRich(text)).toEqual([line(plain(text))]);
  });

  it("gives a spoiler over lines and bullets one number", () => {
    expect(parseRich("x >!a\n- b\n\nc!< >!d!<")).toEqual([
      line(plain("x "), run("a", false, 0)),
      bullet(run("b", false, 0)),
      line(),
      line(run("c", false, 0), plain(" "), run("d", false, 1)),
    ]);
    expect(parseRich(">!- a!<")).toEqual([bullet(run("a", false, 0))]);
  });

  it("reads bold inside a spoiler, around one and across its edge", () => {
    expect(parseRich(">!a **b**!<")).toEqual([line(run("a ", false, 0), run("b", true, 0))]);
    expect(parseRich("**a >!b!< c**")).toEqual([line(bold("a "), run("b", true, 0), bold(" c"))]);
    expect(parseRich("**a >!b** c!<")).toEqual([line(bold("a "), run("b", true, 0), run(" c", false, 0))]);
  });
});

// In the form writeRich produces.
const standard = [
  "",
  "Great run.",
  "one\n\ntwo\n",
  "- a\n- \n- b",
  "-x and 5 * 3 * 2",
  "a **b c** d",
  "**open, ** a ** and **** and *word*",
  "***x***",
  "x >!a\n- b\n\nc!< >!d!<",
  "- >!a!<",
  ">!a **b**!<",
  "**a >!b!< c**",
  "**a >!b** c!<",
  ">!a **b!< c**",
  ">!**a**!<>!b!<",
  "so >!it ends",
  ">!!< a >!b!<",
];
const other = ["* a\r\n* b", ">!- a\n- b!<", ">!\na\n!<", "**a >!- b** c!<"];

describe("writeRich", () => {
  const written = (t: string) => writeRich(parseRich(t));

  it.each(standard)("gives back %j as it was", (t) => {
    expect(written(t)).toBe(t);
  });

  it.each([...standard, ...other])("loses nothing of %j", (t) => {
    expect(parseRich(written(t))).toEqual(parseRich(t));
  });

  it("writes bullets as - and puts a spoiler's mark after them", () => {
    expect(written("* a")).toBe("- a");
    expect(written(">!- a\n- b!<")).toBe("- >!a\n- b!<");
  });

  it("moves spaces at the ends of bold outside it, across runs", () => {
    expect(writeRich([line(plain("a"), bold(" b"), run("c ", true, 0), plain("d"))])).toBe("a **b>!c** !<d");
    expect(writeRich([line(plain("a"), bold("  "), plain("b"))])).toBe("a  b");
  });

  it.each([
    ["whole", [run("a!<b>!c", false, 0)]],
    ["nested", [run("a!!<<b>>!!c", false, 0)]],
    ["split over runs", [run("a!", false, 0), run("<b>", true, 0), run("!c", false, 0)]],
    ["split and nested", [run("a!", true, 0), run("!<", false, 0), run("<b", true, 0), run("c", false, 0)]],
  ])("never leaves part of a spoiler outside when a mark is %s", (_, runs) => {
    const parsed = parseRich(writeRich([line(...runs)]));
    const all = parsed.flatMap((l) => l.runs);
    expect(all.every((r) => r.spoiler === 0)).toBe(true);
    expect(all.map((r) => r.text).join("")).toBe("abc");
  });
});
