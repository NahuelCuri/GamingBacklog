// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REDUCED_MOTION_QUERY } from "@/lib/motion";
import { MOBILE_QUERY, TRIPS_MOBILE_QUERY, useIsMobile } from "./useIsMobile";
import { useReducedMotion } from "./useReducedMotion";

/** A matchMedia whose answers the test sets, firing `change` like the browser does. */
function fakeMedia(initial: Record<string, boolean>) {
  const matches = { ...initial };
  const listeners = new Map<string, Set<(e: MediaQueryListEvent) => void>>();
  const lists = new Map<string, MediaQueryList>();
  vi.stubGlobal("matchMedia", (query: string) => {
    let l = lists.get(query);
    if (!l) {
      const set = listeners.get(query) ?? new Set();
      listeners.set(query, set);
      l = {
        media: query,
        get matches() {
          return !!matches[query];
        },
        addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => set.add(cb),
        removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => set.delete(cb),
      } as unknown as MediaQueryList;
      lists.set(query, l);
    }
    return l;
  });
  return {
    set(query: string, value: boolean) {
      matches[query] = value;
      act(() => listeners.get(query)?.forEach((cb) => cb({ matches: value, media: query } as MediaQueryListEvent)));
    },
    listening: (query: string) => listeners.get(query)?.size ?? 0,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("useIsMobile", () => {
  it("is false where matchMedia doesn't exist", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderHook(() => useIsMobile()).result.current).toBe(false);
  });

  it("follows the query as it changes, and stops listening on unmount", () => {
    const media = fakeMedia({ [MOBILE_QUERY]: true });
    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
    media.set(MOBILE_QUERY, false);
    expect(result.current).toBe(false);
    unmount();
    expect(media.listening(MOBILE_QUERY)).toBe(0);
  });

  it("has the live answer on its first render, so a phone never draws the desktop layout first", () => {
    fakeMedia({ [MOBILE_QUERY]: true });
    const seen: boolean[] = [];
    renderHook(() => seen.push(useIsMobile()));
    expect(seen[0]).toBe(true);
  });

  it("answers for the query it's given", () => {
    fakeMedia({ [MOBILE_QUERY]: false, [TRIPS_MOBILE_QUERY]: true });
    expect(renderHook(() => useIsMobile(TRIPS_MOBILE_QUERY)).result.current).toBe(true);
  });
});

describe("useReducedMotion", () => {
  it("follows prefers-reduced-motion", () => {
    const media = fakeMedia({ [REDUCED_MOTION_QUERY]: false });
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    media.set(REDUCED_MOTION_QUERY, true);
    expect(result.current).toBe(true);
  });
});
