"use client";

import { useMemo, useSyncExternalStore } from "react";
import { libraryColors } from "@/config/palettes";
import { usePalettes } from "@/lib/palettes/usePalettes";
import { readTheme, subscribeTheme } from "@/lib/theme";

/** Each library's colours, for screens outside the library itself. */
export function useLibraryColors() {
  const mode = useSyncExternalStore(subscribeTheme, readTheme, () => "dark" as const);
  const { choices } = usePalettes();
  return useMemo(() => libraryColors(choices, mode), [choices, mode]);
}
