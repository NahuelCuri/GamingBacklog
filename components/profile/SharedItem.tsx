"use client";

// How one shared item reads, for the profile's rows and the friend's card: a column's cell, and the
// review beside the details. Only what has a value: not shared and empty look the same in an item.
import { cellValue, detailRows, isEmpty, reviewOf } from "@/lib/collection";
import { condMatch } from "@/lib/collection/format";
import type { CollectionConfig, Item, TableColumn } from "@/lib/collection/types";
import { RichText } from "@/components/ui/RichText";

export const blank = (v: unknown) => isEmpty(v) || (Array.isArray(v) && v.length === 0);
export const colEmpty = (col: TableColumn, item: Item) => blank(item[col.key]) && (!col.of || blank(item[col.of]));

/** The detail fields that have a value, leaving out the keys in `skip`. */
export function sharedDetails(cfg: CollectionConfig, item: Item, skip: string[] = []) {
  const fields = cfg.detail.fields.filter((f) => condMatch(f.showWhen, item));
  return detailRows(cfg, item)
    .map((row, i) => ({ row, key: fields[i].key }))
    .filter((d) => !blank(item[d.key]) && !skip.includes(d.key));
}

export function SharedItemDetail({ cfg, item, isMobile, id, skip }: { cfg: CollectionConfig; item: Item; isMobile: boolean; id?: string; skip?: string[] }) {
  const details = sharedDetails(cfg, item, skip);
  const review = reviewOf(cfg, item);
  return (
    <div id={id} className="grid gap-[26px] px-[14px] pt-4 pb-5" style={{ gridTemplateColumns: isMobile ? "1fr" : review ? "1.7fr 1fr" : "1fr" }}>
      {review && (
        <div>
          <div className="mb-2 text-[11px] font-semibold tracking-[.08em] text-dim uppercase">Review</div>
          <div className="max-w-[68ch] text-[13px] leading-[1.65] text-pretty text-text3 italic">
            <RichText text={review} />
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
  );
}

/** `wrap` shows every tag; a table row keeps to one line of them. */
export function CellView({ cell, col, wrap }: { cell: ReturnType<typeof cellValue>; col: TableColumn; wrap?: boolean }) {
  if (cell.kind === "title") return <span className="block truncate pr-2.5 font-medium tracking-[-.01em]">{cell.text}</span>;
  if (cell.kind === "tags") {
    return (
      <span className={"flex flex-wrap gap-[5px] pr-2.5" + (wrap ? "" : " max-h-6 overflow-hidden")}>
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
