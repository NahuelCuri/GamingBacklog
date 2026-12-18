// @vitest-environment jsdom
// Characterization tests for TripMapCanvas against a fake MapLibre: they pin down what the
// map's effects do today (what re-runs them, what they read), so refactors can't change it by accident.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { District } from "@/lib/trips/districts";
import { minZoomFor, type LngLat, type MapPin } from "@/lib/trips/map-scene";
import TripMapCanvas from "./TripMapCanvas";

const { maps, FakeMap, FakeLngLatBounds, FakeAttributionControl } = vi.hoisted(() => {
  type Handler = (e?: unknown) => void;
  type Options = { bounds: FakeLngLatBounds; fitBoundsOptions: unknown; minZoom: number };

  class FakeLngLatBounds {
    sw: [number, number];
    ne: [number, number];
    constructor(sw: [number, number], ne: [number, number]) {
      this.sw = sw;
      this.ne = ne;
    }
  }
  class FakeAttributionControl {}

  class FakeMap {
    options: Options;
    handlers = new Map<string, Handler[]>();
    sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
    loaded = false;
    container = document.createElement("div");
    canvas = document.createElement("canvas");
    constructor(options: Options) {
      this.options = options;
      Object.defineProperty(this.container, "clientWidth", { value: 800 });
      Object.defineProperty(this.container, "clientHeight", { value: 600 });
      maps.push(this);
    }
    on = vi.fn((ev: string, fn: Handler) => {
      this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]);
    });
    off = vi.fn((ev: string, fn: Handler) => {
      this.handlers.set(ev, (this.handlers.get(ev) ?? []).filter((h) => h !== fn));
    });
    fire(ev: string, e?: unknown) {
      if (ev === "style.load") this.loaded = true;
      for (const h of this.handlers.get(ev) ?? []) h(e);
    }
    remove = vi.fn();
    addControl = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn();
    addImage = vi.fn();
    getLayer = vi.fn(() => (this.loaded ? { minzoom: 0, maxzoom: 24 } : undefined));
    getSource = vi.fn((id: string) => {
      if (!this.sources.has(id)) this.sources.set(id, { setData: vi.fn() });
      return this.sources.get(id);
    });
    setPaintProperty = vi.fn();
    setLayoutProperty = vi.fn();
    setLayerZoomRange = vi.fn();
    setFilter = vi.fn();
    setFeatureState = vi.fn();
    removeFeatureState = vi.fn();
    moveLayer = vi.fn();
    setMinZoom = vi.fn();
    fitBounds = vi.fn();
    easeTo = vi.fn();
    getZoom = vi.fn(() => 10);
    project = vi.fn(([x, y]: [number, number]) => ({ x, y }));
    getContainer = vi.fn(() => this.container);
    getCanvas = vi.fn(() => this.canvas);
    queryRenderedFeatures = vi.fn(() => []);
    touchZoomRotate = { disableRotation: vi.fn() };
    keyboard = { disableRotation: vi.fn() };
  }
  const maps: FakeMap[] = [];
  return { maps, FakeMap, FakeLngLatBounds, FakeAttributionControl };
});

vi.mock("maplibre-gl", () => ({
  default: { Map: FakeMap, AttributionControl: FakeAttributionControl },
  LngLatBounds: FakeLngLatBounds,
}));
// The stylesheet import: nothing to load in jsdom.
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

type Props = ComponentProps<typeof TripMapCanvas>;

const pin = (id: string, n: number, at: LngLat, title = id): MapPin => ({ id, n, color: "#fff", at, title, tip: "tip", meta: "meta", day: 1, must: false });
const FRAME: LngLat[] = [[10, 20], [11, 21]];
const baseProps = (): Props => ({
  scene: { pins: [pin("p1", 1, [10, 20]), pin("p2", 0, [11, 21])], route: [[[10, 20], [11, 21]]] },
  frame: FRAME,
  overview: FRAME,
  frameKey: "a",
  hot: null,
  compact: false,
  onHot: () => {},
  districts: null,
  glow: null,
  onDistrict: () => {},
  transit: false,
  stations: false,
  open: null,
  onOpen: () => {},
  nudge: 0,
  bubble: null,
});

function renderCanvas(props: Partial<Props> = {}) {
  const view = render(<TripMapCanvas {...baseProps()} {...props} />);
  const map = maps.at(-1)!;
  return { map, rerender: (next: Partial<Props>) => view.rerender(<TripMapCanvas {...baseProps()} {...props} {...next} />) };
}
/** The style loads: the pins, route and layers exist, and the effects waiting on `ready` run. */
const ready = (map: InstanceType<typeof FakeMap>) => {
  act(() => map.fire("style.load"));
};
const boundsOf = (a: LngLat, b: LngLat) => new FakeLngLatBounds([a[0], a[1]], [b[0], b[1]]);

beforeEach(() => {
  maps.length = 0;
  // jsdom has no canvas: the plate and station marks only need a 2d context that accepts the drawing calls.
  const g = { beginPath() {}, roundRect() {}, fill() {}, stroke() {}, getImageData: () => ({}) };
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: () => g, configurable: true });
  // Reduced motion: durations are 0, the glow uses its setTimeout path and nothing starts a WAAPI animation.
  Object.defineProperty(window, "matchMedia", { value: () => ({ matches: true }), configurable: true, writable: true });
});
afterEach(cleanup);

describe("create the map once", () => {
  it("doesn't rebuild or remove the map when frame, overview or compact change", () => {
    const { map, rerender } = renderCanvas();
    expect(maps).toHaveLength(1);
    expect(map.options.bounds).toEqual(boundsOf([10, 20], [11, 21]));
    rerender({ frame: [[30, 40], [32, 42]], overview: [[30, 40], [32, 42]], compact: true });
    expect(maps).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();
    expect(map.options.bounds).toEqual(boundsOf([10, 20], [11, 21]));
  });

  it("its resize handler reads the current layout's padding, not the first render's", () => {
    // minZoom isn't exported: recompute it from minZoomFor with the component's constants (max 15, 2 out, floor 10).
    // The box has no layout in jsdom, so the component measures the window.
    // The overview is wide enough that the padding changes the result.
    const overview: LngLat[] = [[0, 0], [40, 5]];
    const minZoom = (pad: number) => minZoomFor(overview, innerWidth, innerHeight, pad, { maxZoom: 15, outPast: 2, floor: 10 });
    expect(minZoom(40)).not.toBe(minZoom(70));
    const { map, rerender } = renderCanvas({ overview });
    ready(map);
    rerender({ overview, compact: true });
    map.setMinZoom.mockClear();
    map.fitBounds.mockClear();
    act(() => map.fire("resize"));
    expect(map.setMinZoom).toHaveBeenLastCalledWith(minZoom(40));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds.mock.calls[0][0]).toEqual(boundsOf([10, 20], [11, 21]));
    expect(map.fitBounds.mock.calls[0][1]).toMatchObject({ padding: { top: 56, bottom: 32, left: 64, right: 64 } });
  });
});

describe("district glow", () => {
  const zone: District = { id: 7, name: "Chuo", rings: [[[10, 20], [11, 20], [11, 21], [10, 20]]] };
  const written = { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[[[10, 20], [11, 20], [11, 21], [10, 20]]]] } };

  it("writes the zone once per tick, not for a new glow object with the same tick", () => {
    const { map, rerender } = renderCanvas({ glow: { zone, tick: 1 } });
    ready(map);
    const setData = map.getSource("district-glow")!.setData;
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData).toHaveBeenCalledWith(written);
    rerender({ glow: { zone: { ...zone }, tick: 1 } });
    expect(setData).toHaveBeenCalledTimes(1);
    rerender({ glow: { zone, tick: 2 } });
    expect(setData).toHaveBeenCalledTimes(2);
  });
});

describe("min zoom", () => {
  it("is set when the overview's points change, not for a new array of the same points", () => {
    const { map, rerender } = renderCanvas();
    map.setMinZoom.mockClear();
    rerender({ overview: [[10, 20], [11, 21]] });
    expect(map.setMinZoom).not.toHaveBeenCalled();
    rerender({ overview: [[10, 20], [12, 22]] });
    expect(map.setMinZoom).toHaveBeenCalledTimes(1);
  });
});

describe("re-frame", () => {
  it("doesn't fit on the first render; a new frameKey fits the latest frame once", () => {
    const { map, rerender } = renderCanvas();
    expect(map.fitBounds).not.toHaveBeenCalled();
    rerender({ frame: [[30, 40], [32, 42]], frameKey: "b" });
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds.mock.calls[0][0]).toEqual(boundsOf([30, 40], [32, 42]));
  });

  it("doesn't fit for a new frame array under the same frameKey", () => {
    const { map, rerender } = renderCanvas();
    rerender({ frame: [[30, 40], [32, 42]] });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
});

describe("open pin", () => {
  it("flies to the pin at zoom 15, and not again for an edit to the scene", () => {
    const { map, rerender } = renderCanvas();
    ready(map);
    rerender({ open: "p2" });
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo.mock.calls[0][0]).toMatchObject({ center: [11, 21], zoom: 15 });
    rerender({ open: "p2", scene: { pins: [pin("p1", 1, [10, 20]), pin("p2", 0, [11, 21], "renamed")], route: [] } });
    expect(map.easeTo).toHaveBeenCalledTimes(1);
  });
  it("the bubble follows the open pin to where an edit moved it", () => {
    const { map, rerender } = renderCanvas({ bubble: <p>card</p> });
    ready(map);
    rerender({ open: "p2", bubble: <p>card</p> });
    const el = screen.getByText("card").parentElement!.parentElement!;
    // The fake project() maps [lng, lat] to { x: lng, y: lat }; an unnumbered pin's bubble sits 11px up.
    expect(el.style.transform).toBe("translate(11px, 10px) translate(-50%, -100%)");
    rerender({ open: "p2", bubble: <p>card</p>, scene: { pins: [pin("p1", 1, [10, 20]), pin("p2", 0, [50, 60])], route: [] } });
    act(() => map.fire("move"));
    expect(el.style.transform).toBe("translate(50px, 49px) translate(-50%, -100%)");
    expect(map.easeTo).toHaveBeenCalledTimes(1);
  });
});

describe("nudge", () => {
  it("bumping nudge while a pin is open eases back to it", () => {
    const { map, rerender } = renderCanvas({ open: "p1" });
    ready(map);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    rerender({ open: "p1", nudge: 1 });
    expect(map.easeTo).toHaveBeenCalledTimes(2);
    expect(map.easeTo.mock.calls[1][0]).toMatchObject({ center: [10, 20], zoom: 15 });
  });

  it("opening another pin with the same nudge plays no nudge", () => {
    const { map, rerender } = renderCanvas({ nudge: 1 });
    ready(map);
    rerender({ nudge: 1, open: "p1" });
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    rerender({ nudge: 1, open: "p2" });
    expect(map.easeTo).toHaveBeenCalledTimes(2);
    expect(map.easeTo.mock.calls[1][0]).toMatchObject({ center: [11, 21], zoom: 15 });
  });
});
