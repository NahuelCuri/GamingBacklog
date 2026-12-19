import { describe, expect, it } from "vitest";
import type { Trip } from "@/lib/trips/model";
import { sharedTripDates } from "./tripDates";

const trip = (t: Partial<Trip> = {}): Trip => ({ id: "t", name: "Japan", start: "2027-05-03", end: "2027-05-12", dayCount: 10, ...t });
const line = (t: Trip, mode: Parameters<typeof sharedTripDates>[1]) => sharedTripDates(t, mode, "en-US");

describe("sharedTripDates", () => {
  it("shows the exact range with the year and the day count", () => {
    expect(line(trip(), "exact")).toBe("May 3 – 12, 2027 · 10 days");
  });

  it("shows only the month, or both months across two", () => {
    expect(line(trip({ start: "2027-05-01", end: "2027-05-01" }), "month")).toBe("May 2027 · 10 days");
    expect(line(trip({ start: "2027-05-01", end: "2027-06-01", dayCount: 40 }), "month")).toBe("May – June 2027 · 40 days");
  });

  it("shows only the number of days, singular for one", () => {
    expect(line(trip({ start: undefined, end: undefined }), "duration")).toBe("10 days");
    expect(line(trip({ dayCount: 1 }), "duration")).toBe("1 day");
  });

  it("derives the day count from the dates when none is stored", () => {
    expect(line(trip({ dayCount: undefined }), "exact")).toBe("May 3 – 12, 2027 · 10 days");
  });

  it("shows nothing when hidden or when the dates are missing", () => {
    expect(line(trip(), "hidden")).toBe("");
    expect(line(trip({ start: undefined, end: undefined }), "exact")).toBe("");
    expect(line(trip({ start: undefined, end: undefined, dayCount: undefined }), "duration")).toBe("");
  });
});
