// What the owner would show an audience, built in the browser from their own items and rules
// the way the `*_shared` views build it (the views never show the owner their own friends view).
// See docs/SHARING_PLAN.md, S6.
import type { Item } from "@/lib/collection/types";
import type { Audience, LibrarySharing, ShareableField, SharedItem } from "./store";

/** What `audience` would see of the owner's own items, built like the `*_shared` views. */
export function previewShared(items: Item[], fields: ShareableField[], sharing: LibrarySharing, audience: Audience, profilePublic: boolean): SharedItem[] {
  if (audience === "public" && !profilePublic) return [];
  const byField = new Map(fields.map((f) => [f.field, f]));
  const keys = new Set<string>();
  for (const f of fields) if (f.locked) keys.add(f.key);
  for (const name of sharing.rules[audience]) {
    const f = byField.get(name);
    if (f) keys.add(f.key);
  }
  const out: SharedItem[] = [];
  for (const it of items) {
    const v = it.visibility;
    const seen = audience === "friends" ? v === "friends" || v === "public" : v === "public";
    if (!seen) continue;
    const shown: Item = { id: it.id };
    for (const k of keys) if (it[k] != null) shown[k] = it[k];
    out.push({ audience, item: shown });
  }
  return out;
}
