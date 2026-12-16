import { describe, expect, it } from "vitest";
import { fitLanes } from "./ItineraryTab";

describe("fitLanes", () => {
  it("gives new days fresh ids", () => {
    expect(fitLanes({ ids: [], next: 1, cut: null }, 3)).toEqual({ ids: [1, 2, 3], next: 4, cut: null });
    expect(fitLanes({ ids: [1, 2], next: 3, cut: null }, 3)).toEqual({ ids: [1, 2, 3], next: 4, cut: null });
  });

  it("drops the removed day's own lane, so the others keep their ids", () => {
    expect(fitLanes({ ids: [7, 3, 9], next: 10, cut: 2 }, 2)).toEqual({ ids: [7, 9], next: 10, cut: null });
  });

  it("drops lanes from the end when no single day was removed", () => {
    expect(fitLanes({ ids: [1, 2, 3, 4], next: 5, cut: null }, 2)).toEqual({ ids: [1, 2], next: 5, cut: null });
    expect(fitLanes({ ids: [1, 2, 3, 4], next: 5, cut: 1 }, 2)).toEqual({ ids: [1, 2], next: 5, cut: null });
  });

  it("does not change its input", () => {
    const l = { ids: [1, 2, 3], next: 4, cut: 1 };
    fitLanes(l, 2);
    expect(l).toEqual({ ids: [1, 2, 3], next: 4, cut: 1 });
  });
});
