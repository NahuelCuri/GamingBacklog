"use client";

// One collection of someone else's shared items, read-only: a plain grid with the columns
// that have any data, rows that expand to the details and the review. No editing, sharing or
// links; ItemTable is bound to the owner's CollectionContext, so this doesn't use it.
import { useMemo, useState } from "react";
import { COLLECTIONS } from "@/config/collections";
import { cellValue, detailRows, isEmpty, primaryKey, reviewOf, sorted } from "@/lib/collection";
import { condMatch } from "@/lib/collection/format";
import type { Item, TableColumn } from "@/lib/collection/types";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import type { SharedCollection } from "@/lib/sharing/store";
import { textInput } from "@/components/ui/Pills";
import { SpoilerText } from "@/components/ui/SpoilerText";

const SEARCH_ABOVE = 12;

const blank = (v: unknown) => isEmpty(v) || (Array.isArray(v) && v.length === 0);
const colEmpty = (col: TableColumn, item: Item) => blank(item[col.key]) && (!col.of || blank(item[col.of]));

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
        const fieldRows = cfg.detail.fields.filter((f) => condMatch(f.showWhen, item));
        const details = detailRows(cfg, item)
          .map((row, i) => ({ row, raw: item[fieldRows[i].key] }))
          .filter((d) => !blank(d.raw));
        const review = reviewOf(cfg, item);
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
            {expanded && (
              <div id={"detail-" + item.id} className="grid gap-[26px] px-[14px] pt-4 pb-5" style={{ gridTemplateColumns: isMobile ? "1fr" : review ? "1.7fr 1fr" : "1fr" }}>
                {review && (
                  <div>
                    <div className="mb-2 text-[11px] font-semibold tracking-[.08em] text-dim uppercase">{cfg.reviewLabel}</div>
                    <div className="max-w-[68ch] text-[13px] leading-[1.65] text-pretty text-text3 italic">
                      <SpoilerText text={review} />
                    </div>
                  </div>
                )}
                {details.length > 0 && (
                  <div className="grid content-start gap-x-4 gap-y-[13px] font-mono" style={{ gridTemplateColumns: "1fr 1fr" }}>
                    {details.map((d) => (
                      <div key={d.row.label}>
                        <div className="mb-1 text-[11px] tracking-[.06em] text-dim uppercase">{d.row.label}</div>
                        <div className="text-[12.5px] text-text2">{d.row.value}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CellView({ cell, col }: { cell: ReturnType<typeof cellValue>; col: TableColumn }) {
  if (cell.kind === "title") return <span className="block truncate pr-2.5 font-medium tracking-[-.01em]">{cell.text}</span>;
  if (cell.kind === "tags") {
    return (
      <span className="flex max-h-6 flex-wrap gap-[5px] overflow-hidden pr-2.5">
        {cell.tags.map((t) => (
          <span key={t} className="rounded-[5px] bg-chip px-[7px] py-[2px] text-[11px] whitespace-nowrap text-muted2">
            {t}
          </span>
        ))}
      </span>
    );
  }
  if (cell.kind === "status") {
    return (
      <span className="flex items-center gap-[7px]">
        <span className="h-[7px] w-[7px] flex-none rounded-full" style={{ background: cell.meta.dot, boxShadow: cell.meta.glow }} />
        <span className="text-xs" style={{ color: cell.meta.text }}>
          {cell.meta.label}
        </span>
      </span>
    );
  }
  return (
    <span
      className="block font-mono whitespace-nowrap"
      title={cell.hint}
      style={{ textAlign: col.right ? "right" : "left", fontSize: cell.strong ? 13 : 12.5, fontWeight: cell.strong ? 600 : 400, color: cell.color, paddingRight: col.right ? (col.kind === "score" ? 14 : 20) : 0 }}
    >
      {cell.hint ? (
        <>
          <span aria-hidden>{cell.text}</span>
          <span className="sr-only">{cell.hint}</span>
        </>
      ) : (
        cell.text
      )}
    </span>
  );
}
