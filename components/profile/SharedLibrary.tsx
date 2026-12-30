"use client";

// One collection of someone else's shared items, read-only: a plain grid with the columns
// that have any data, rows that expand to the details and the review. No editing, sharing or
// links; ItemTable is bound to the owner's CollectionContext, so this doesn't use it.
import { useMemo, useState } from "react";
import { COLLECTIONS } from "@/config/collections";
import { cellValue, isEmpty, primaryKey, sorted } from "@/lib/collection";
import type { Item } from "@/lib/collection/types";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import type { SharedCollection } from "@/lib/sharing/store";
import { textInput } from "@/components/ui/Pills";
import { CellView, colEmpty, SharedItemDetail } from "./SharedItem";

const SEARCH_ABOVE = 12;

export function SharedLibrary({ collection, items }: { collection: SharedCollection; items: Item[] }) {
  const cfg = COLLECTIONS[collection];
  const isMobile = useIsMobile();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const title = primaryKey(cfg);

  // Not shared and empty look the same in an item, so a column shows only if some item has a value.
  const columns = useMemo(
    () => cfg.table.columns.filter((c) => (c.primary || items.some((i) => !colEmpty(c, i))) && !(isMobile && c.hideMobile)),
    [cfg, items, isMobile],
  );
  const grid = columns.map((c) => (isMobile && c.mobileWidth ? c.mobileWidth : c.width)).join(" ") + " 22px";

  const ordered = useMemo(() => {
    const ds = cfg.defaultSort;
    if (ds && items.every((i) => !isEmpty(i[ds.key]))) return sorted(cfg, items, { sortKey: "default", sortDir: "asc" });
    return [...items].sort((a, b) => String(a[title] ?? "").localeCompare(String(b[title] ?? "")));
  }, [cfg, items, title]);

  const needle = q.trim().toLowerCase();
  const rows = needle ? ordered.filter((i) => String(i[title] ?? "").toLowerCase().includes(needle)) : ordered;

  return (
    <div>
      {items.length > SEARCH_ABOVE && (
        <input aria-label="Search by title" className={textInput + " mb-3 max-w-[320px]"} placeholder="Search by title" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <div className="grid px-3 pb-[9px] text-[11px] font-semibold tracking-[.08em] text-dim uppercase" style={{ gridTemplateColumns: grid }}>
        {columns.map((c) => (
          <div key={c.key} style={{ textAlign: c.right ? "right" : "left", paddingRight: c.right ? 20 : 0 }}>
            {c.label}
          </div>
        ))}
        <div />
      </div>
      {rows.map((item) => {
        const expanded = open === item.id;
        return (
          <div key={item.id} className={"mb-[2px] overflow-hidden rounded-[9px] " + (expanded ? "bg-wa" : "")}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={"detail-" + item.id}
              onClick={() => setOpen(expanded ? null : item.id)}
              className="group grid w-full cursor-pointer items-center border-b border-wc bg-transparent px-3 py-2.5 text-left text-inherit transition-colors duration-150 hover:bg-wa"
              style={{ gridTemplateColumns: grid }}
            >
              {columns.map((c) => (
                <span key={c.key} className="block min-w-0 overflow-hidden">
                  {colEmpty(c, item) ? null : <CellView cell={cellValue(cfg, c, item)} col={c} />}
                </span>
              ))}
              <span aria-hidden className="flex justify-center text-dim transition-transform duration-200" style={{ transform: expanded ? "rotate(90deg)" : "none" }}>
                ›
              </span>
            </button>
            {expanded && <SharedItemDetail cfg={cfg} item={item} isMobile={isMobile} id={"detail-" + item.id} />}
          </div>
        );
      })}
    </div>
  );
}
