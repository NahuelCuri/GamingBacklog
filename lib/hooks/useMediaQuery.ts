"use client";

import { useCallback, useSyncExternalStore } from "react";

const listFor = (query: string): MediaQueryList | null => (typeof window === "undefined" ? null : (window.matchMedia?.(query) ?? null));

/**
 * Live answer to a CSS media query. The prerender (and hydration) use `serverValue`;
 * after that, and on any later mount, it's the browser's answer from the first render.
 */
export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const l = listFor(query);
      l?.addEventListener("change", changed);
      return () => l?.removeEventListener("change", changed);
    },
    [query],
  );
  const read = useCallback(() => listFor(query)?.matches ?? serverValue, [query, serverValue]);
  return useSyncExternalStore(subscribe, read, () => serverValue);
}
