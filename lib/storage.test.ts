// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readJSON, readString, removeKey, writeJSON, writeString } from "./storage";

const isNums = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === "number");

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("storage", () => {
  it("round-trips strings and validated JSON", () => {
    expect(writeString("a", "x")).toBe(true);
    expect(readString("a")).toBe("x");
    writeJSON("n", [1, 2]);
    expect(readJSON("n", isNums)).toEqual([1, 2]);
    removeKey("a");
    expect(readString("a")).toBeNull();
  });

  it("reads malformed or unexpected JSON as unset", () => {
    writeString("bad", "{not json");
    writeJSON("wrong", { a: 1 });
    expect(readJSON("bad", isNums)).toBeNull();
    expect(readJSON("wrong", isNums)).toBeNull();
  });

  it("survives storage that throws", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
    expect(readString("a")).toBeNull();
    expect(writeString("a", "x")).toBe(false);
    expect(() => removeKey("a")).not.toThrow();
  });
});
