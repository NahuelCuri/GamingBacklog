"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A stable function that always runs the latest `fn`: for effects that should re-run
 * on a few triggers but read everything else fresh. List the triggers and the returned
 * function as the effect's dependencies, instead of silencing exhaustive-deps.
 *
 * Stand-in for React's `useEffectEvent`, which is stable from React 19.2 but missing from
 * the React that Next 15.5 bundles. On Next 16, swap each call for `useEffectEvent` and
 * drop it from the dependency lists.
 *
 * Call it only from effects and event handlers, not during render; declare it above
 * the effects that use it, so it is current when they run.
 */
export function useLatest<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
