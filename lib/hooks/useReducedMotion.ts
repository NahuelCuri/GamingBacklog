"use client";

import { REDUCED_MOTION_QUERY } from "@/lib/motion";
import { useMediaQuery } from "./useMediaQuery";

/** Live prefers-reduced-motion. False on the server and while hydrating. */
export function useReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION_QUERY);
}
