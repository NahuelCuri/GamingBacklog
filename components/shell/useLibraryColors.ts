"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DEFAULT_PALETTE, libraryColors } from "@/config/palettes";
import { readTheme, subscribeTheme } from "@/lib/theme";

/** Each library's colours, for screens outside the library itself. */
export function useLibraryColors() {
  const mode = useSyncExternalStore(subscribeTheme, readTheme, () => "dark" as const);
  return useMemo(() => libraryColors(DEFAULT_PALETTE, mode), [mode]);
}
