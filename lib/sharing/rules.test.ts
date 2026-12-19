import { describe, expect, it } from "vitest";
import { sameRules, suggestedRules } from "./rules";
import type { ShareableField } from "./store";

const fields: ShareableField[] = [
  { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
  { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
  { field: "hours", key: "hours", locked: false, defaultFriends: true, defaultPublic: false },
  { field: "notes", key: "notes", locked: false, defaultFriends: false, defaultPublic: false },
];

describe("suggestedRules", () => {
  it("picks only non-locked defaults, per audience", () => {
    expect(suggestedRules(fields)).toEqual({ friends: ["score", "hours"], public: ["score"] });
  });

  it("is empty without fields", () => {
    expect(suggestedRules([])).toEqual({ friends: [], public: [] });
  });
});

describe("sameRules", () => {
  it("ignores order", () => {
    expect(sameRules({ friends: ["a", "b"], public: ["c"] }, { friends: ["b", "a"], public: ["c"] })).toBe(true);
  });

  it("tells different rules apart", () => {
    expect(sameRules({ friends: ["a"], public: [] }, { friends: ["a", "b"], public: [] })).toBe(false);
    expect(sameRules({ friends: ["a"], public: [] }, { friends: ["b"], public: [] })).toBe(false);
    expect(sameRules({ friends: [], public: ["a"] }, { friends: [], public: [] })).toBe(false);
  });
});
