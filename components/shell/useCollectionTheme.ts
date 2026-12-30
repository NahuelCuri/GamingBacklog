"use client";

import { useEffect } from "react";
import type { LibraryKey } from "@/config/libraries";
import { DEFAULT_PALETTE } from "@/config/palettes";

/** Applies a library's palette (see config/palettes.ts) while the calling page is mounted. */
export function useCollectionTheme(key: LibraryKey) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.collection = key;
    root.dataset.palette = DEFAULT_PALETTE[key];
    return () => {
      if (root.dataset.collection !== key) return;
      delete root.dataset.collection;
      delete root.dataset.palette;
    };
  }, [key]);
}
