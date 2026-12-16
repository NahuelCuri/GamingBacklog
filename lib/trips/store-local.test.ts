// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedTrips } from "./model";
import { localKey, saveLocalCopy } from "./store";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("local backup copy", () => {
  it("keeps trips and cards per account", () => {
    const d = seedTrips();
    saveLocalCopy(d, "u1");
    expect(localKey("u1")).toBe("trip-planner-v1:u1");
    expect(JSON.parse(localStorage.getItem("trip-planner-v1:u1")!)).toEqual({ trips: d.trips, cards: d.cards });
    saveLocalCopy(d);
    expect(localStorage.getItem("trip-planner-v1")).not.toBeNull();
  });

  it("does nothing when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(() => saveLocalCopy(seedTrips(), "u1")).not.toThrow();
  });
});
