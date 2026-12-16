// @vitest-environment jsdom
// loadDistricts' browser cache: the step between the kept city bundles and Overpass.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDistricts, mainCity, tripBox, type Districts } from "./districts";
import type { LngLat } from "./map-scene";

const pts: LngLat[] = [
  [2.35, 48.85],
  [2.36, 48.86],
];
const b = tripBox(mainCity(pts));
const cacheKey = "trip-districts:v1:" + [b.s, b.w, b.n, b.e].map((v) => v.toFixed(5)).join(",");
const cached: Districts = { level: 9, zones: [] };

/** No kept cities; any Overpass call fails, so a result can only come from the cache. */
function stubFetch() {
  const f = vi.fn(async (url: string) => (String(url).endsWith("/districts/index.json") ? { ok: true, json: async () => [] } : { ok: false, status: 400, json: async () => null }));
  vi.stubGlobal("fetch", f);
  return f;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("district cache", () => {
  it("answers from this browser's cache without asking Overpass", async () => {
    localStorage.setItem(cacheKey, JSON.stringify(cached));
    const f = stubFetch();
    expect(await loadDistricts(pts)).toEqual(cached);
    expect(f.mock.calls.every(([u]) => String(u).endsWith("/districts/index.json"))).toBe(true);
  });

  it("goes to Overpass when the cached value is unreadable", async () => {
    localStorage.setItem(cacheKey, "{not json");
    const f = stubFetch();
    await expect(loadDistricts(pts)).rejects.toThrow();
    expect(f.mock.calls.some(([u]) => !String(u).endsWith("/districts/index.json"))).toBe(true);
  });
});
