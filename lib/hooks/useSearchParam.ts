"use client";

import { useCallback, useSyncExternalStore } from "react";

const subscribe = (changed: () => void) => {
  window.addEventListener("popstate", changed);
  return () => window.removeEventListener("popstate", changed);
};

/**
 * One query parameter of the page's URL: its value, null when the URL doesn't have it, and
 * undefined while that isn't known yet (the prerender, and the first render while the page loads),
 * so "not known" never reads as "missing". Follows back/forward; client-side pushes that don't
 * fire popstate aren't seen (these pages are opened by full loads).
 */
export function useSearchParam(name: string): string | null | undefined {
  const read = useCallback(() => new URLSearchParams(window.location.search).get(name), [name]);
  return useSyncExternalStore(subscribe, read, () => undefined);
}
