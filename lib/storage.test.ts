// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys, storageAvailable, readJSON, readSessionString, readString, removeKey, writeJSON, writeSessionString, writeString } from "./storage";

const isNums = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === "number");

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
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
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom, key: boom, length: 1 });
    vi.stubGlobal("sessionStorage", { getItem: boom, setItem: boom });
    expect(readString("a")).toBeNull();
    expect(writeString("a", "x")).toBe(false);
    expect(() => removeKey("a")).not.toThrow();
    expect(keys("a")).toEqual([]);
    expect(readSessionString("a")).toBeNull();
    expect(writeSessionString("a", "x")).toBe(false);
  });

  it("lists keys by prefix as a snapshot that survives removing them", () => {
    writeString("osm:1", "a");
    writeString("osm:2", "b");
    writeString("other", "c");
    const found = keys("osm:");
    expect(found.sort()).toEqual(["osm:1", "osm:2"]);
    found.forEach(removeKey);
    expect(keys("osm:")).toEqual([]);
    expect(readString("other")).toBe("c");
  });

  it("reports blocked storage", () => {
    expect(storageAvailable()).toBe(true);
    vi.stubGlobal("localStorage", undefined);
    expect(storageAvailable()).toBe(false);
  });

  it("keeps session values apart from local ones", () => {
    expect(writeSessionString("flag", "1")).toBe(true);
    expect(readSessionString("flag")).toBe("1");
    expect(readString("flag")).toBeNull();
  });
});
