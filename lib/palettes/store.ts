// The palette the signed-in user picked for each library (table library_palettes).
// A library without a row uses its default. See docs/PALETTES_PLAN.md, C3.
import { LIBRARY_KEYS, type LibraryKey } from "@/config/libraries";
import { DEFAULT_PALETTE, isPaletteKey, type PaletteKey } from "@/config/palettes";
import type { DB } from "@/lib/supabase";

/** Always complete: libraries without a choice hold their default. */
export type PaletteChoices = Record<LibraryKey, PaletteKey>;

export interface PaletteStore {
  load(): Promise<PaletteChoices>;
  /** Saves the libraries given and leaves the others alone. */
  save(changes: Partial<PaletteChoices>): Promise<void>;
}

/** The defaults with the pairs this version knows applied: the rest may come from a newer one. */
export function toChoices(rows: Iterable<readonly [library: string, palette: unknown]>): PaletteChoices {
  const choices: PaletteChoices = { ...DEFAULT_PALETTE };
  for (const [name, palette] of rows) {
    const library = LIBRARY_KEYS.find((k) => k === name);
    if (library && isPaletteKey(palette)) choices[library] = palette;
  }
  return choices;
}

export function supabasePaletteStore(sb: DB, uid: string): PaletteStore {
  return {
    async load() {
      const { data, error } = await sb.from("library_palettes").select("collection,palette").eq("user_id", uid);
      if (error) throw error;
      return toChoices(data.map((row) => [row.collection, row.palette] as const));
    },
    async save(changes) {
      const picked: { user_id: string; collection: LibraryKey; palette: PaletteKey }[] = [];
      const reset: LibraryKey[] = [];
      for (const collection of LIBRARY_KEYS) {
        const palette = changes[collection];
        if (!palette) continue;
        if (palette === DEFAULT_PALETTE[collection]) reset.push(collection);
        else picked.push({ user_id: uid, collection, palette });
      }
      if (picked.length) {
        const { error } = await sb.from("library_palettes").upsert(picked, { onConflict: "user_id,collection" });
        if (error) throw error;
      }
      if (reset.length) {
        const { error } = await sb.from("library_palettes").delete().eq("user_id", uid).in("collection", reset);
        if (error) throw error;
      }
    },
  };
}
