import { describe, expect, it } from "vitest";
import { baselineGrowth } from "./check-baseline.mjs";

const c = (count: number) => ({ count });

describe("baseline growth", () => {
  const base = { "a.ts": { r1: c(2) }, "old.ts": { r2: c(1) } };

  it("allows a baseline that shrinks or stays", () => {
    expect(baselineGrowth(base, { "a.ts": { r1: c(1) } })).toEqual([]);
    expect(baselineGrowth(base, base)).toEqual([]);
  });

  it("flags a higher count, a new file and a new rule in a known file", () => {
    expect(baselineGrowth(base, { "a.ts": { r1: c(3), r2: c(1) }, "b.ts": { r1: c(1) } })).toEqual([
      { file: "a.ts", rule: "r1", was: 2, count: 3 },
      { file: "a.ts", rule: "r2", was: 0, count: 1 },
      { file: "b.ts", rule: "r1", was: 0, count: 1 },
    ]);
  });

  it("follows renamed files", () => {
    const renamed = new Map([["new.ts", "old.ts"]]);
    expect(baselineGrowth(base, { "new.ts": { r2: c(1) } }, renamed)).toEqual([]);
    expect(baselineGrowth(base, { "new.ts": { r2: c(2) } }, renamed)).toHaveLength(1);
  });

  it("lets a rule the base config didn't have be baselined", () => {
    expect(baselineGrowth(base, { "b.ts": { fresh: c(4) } }, new Map(), (r) => r === "fresh")).toEqual([]);
  });
});
