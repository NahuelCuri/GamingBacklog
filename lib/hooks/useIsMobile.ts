"use client";

import { useMediaQuery } from "./useMediaQuery";

/** Legacy breakpoint: phones and narrow windows. */
export const MOBILE_QUERY = "(max-width: 720px)";

/** The Trip Planner switches layout a little later (legacy: innerWidth < 760). */
export const TRIPS_MOBILE_QUERY = "(max-width: 759px)";

export function useIsMobile(query = MOBILE_QUERY): boolean {
  return useMediaQuery(query);
}
