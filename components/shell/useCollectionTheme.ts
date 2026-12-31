"use client";

import { useEffect } from "react";
import type { LibraryKey } from "@/config/libraries";
import { usePalettes } from "@/lib/palettes/usePalettes";

/** Applies a library's palette (see config/palettes.ts) while the calling page is mounted. */
export function useCollectionTheme(key: LibraryKey) {
  const palette = usePalettes().choices[key];
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.collection = key;
    root.dataset.palette = palette;
    return () => {
      if (root.dataset.collection !== key) return;
      delete root.dataset.collection;
      delete root.dataset.palette;
    };
  }, [key, palette]);
}
