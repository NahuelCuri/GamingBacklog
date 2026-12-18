// @vitest-environment jsdom
// loadDistricts' kept city bundles: the list of them is asked for once, but a failed ask is tried again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDistricts, mainCity, tripBox, type Districts } from "./districts";
import type { LngLat } from "./map-scene";

const pts: LngLat[] = [
  [2.35, 48.85],
  [2.36, 48.86],
];
const b = tripBox(mainCity(pts));
const paris: Districts = {
  level: 9,
  zones: [{ id: 1, name: "Centre", rings: [[[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n], [b.w, b.s]]] }],
};
const index = [{ name: "paris", file: "paris.json", box: { w: 2.2, s: 48.8, e: 2.5, n: 48.9 } }];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("kept city bundles", () => {
  it("asks for the list again after it failed, instead of going to Overpass for good", async () => {
    let online = false;
    const f = vi.fn(async (url: string) => {
      const u = String(url);
      if (!online) throw new TypeError("offline");
      if (u.endsWith("/districts/index.json")) return { ok: true, json: async () => index };
      if (u.endsWith("/districts/paris.json")) return { ok: true, json: async () => paris };
      return { ok: false, status: 400, json: async () => null };
    });
    vi.stubGlobal("fetch", f);
    await expect(loadDistricts(pts)).rejects.toThrow();

    online = true;
    f.mockClear();
    expect((await loadDistricts(pts))?.zones.map((z) => z.name)).toEqual(["Centre"]);
    expect(f.mock.calls.map(([u]) => String(u).split("/").pop())).toEqual(["index.json", "paris.json"]);

    // Once read, the list is kept.
    f.mockClear();
    await loadDistricts(pts);
    expect(f.mock.calls.map(([u]) => String(u).split("/").pop())).toEqual(["paris.json"]);
  });
});
