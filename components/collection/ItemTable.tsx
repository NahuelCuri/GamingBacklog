"use client";

// Library table: sortable header, collapsible rows with a detail panel
// (review, actions, metadata, search links), and paging.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon, GlobeIcon } from "@/components/icons";
import { RichText } from "@/components/ui/RichText";
import { cellValue, cornerLink, detailRows, reviewOf, type LibraryFilters, type VisibleRows } from "@/lib/collection";
import type { CollectionConfig, Item } from "@/lib/collection/types";
import { flash, play } from "@/lib/motion";
import { useCollectionCtx } from "./CollectionContext";
import { FriendsLine } from "./FriendsLine";

interface Props {
  view: VisibleRows;
  sort: Pick<LibraryFilters, "sortKey" | "sortDir">;
  onSort(key: string): void;
  expandedId: string | null;
  onToggle(id: string): void;
  onDelete(item: Item): void;
  onTag(tag: string): void;
  onMore(): void;
}

/** Grid template for the header, rows and skeleton: visible columns plus the chevron. */
function tableGrid(cfg: CollectionConfig, isMobile: boolean) {
  const visible = cfg.table.columns.filter((c) => !(isMobile && c.hideMobile));
  const chevron = isMobile && cfg.table.chevron.mobileWidth ? cfg.table.chevron.mobileWidth : cfg.table.chevron.width;
  return { visible, gridCols: [...visible.map((c) => (isMobile && c.mobileWidth ? c.mobileWidth : c.width)), chevron].join(" ") };
}

const smallButton =
  "cursor-pointer rounded-[7px] px-[14px] py-[7px] text-xs font-semibold transition-[color,background-color,border-color,filter,transform] duration-200 active:translate-y-px";
const moreButton =
  "w-full cursor-pointer rounded-[9px] border border-dashed border-wj bg-transparent font-mono text-[12.5px] text-muted transition-[color,border-color,background-color] duration-200 hover:border-wl hover:bg-wa hover:text-text";

/** Rows that fade in when they first appear; the rest (below the fold) just show. */
const ENTER_ROWS = 24;
/** Stagger steps; later rows share the last delay. */
const ENTER_STEPS = 12;
/** More simultaneous changes than this is a reload or sync, not an edit: no flash. */
const MAX_FLASH = 3;

export function ItemTable({ view, sort, onSort, expandedId, onToggle, onDelete, onTag, onMore }: Props) {
  const { cfg, isMobile, money, openEdit, openShare, editingId, dockOpen, setDockSlot, friendItems } = useCollectionCtx();
  // With the form docked, a row click loads that row in it instead of expanding the row.
  const pick = (g: Item) => (dockOpen ? openEdit(g) : onToggle(g.id));
  const { visible, gridCols } = tableGrid(cfg, isMobile);
  const body = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLDivElement>());
  const prevRows = useRef<Map<string, Item> | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  // Detail panels are built the first time their row is opened: rendering all
  // of them up front cost thousands of nodes, and a pulsing link animation
  // each, for panels nobody had asked to see. Once built one stays mounted so
  // closing still animates. (Adjusted during render, not in an effect, so the panel
  // exists on the same render that opens it.)
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  if (expandedId && !opened.has(expandedId)) setOpened(new Set(opened).add(expandedId));

  // Friends' items are read when the first row opens; later calls do nothing.
  const loadFriends = friendItems?.load;
  useEffect(() => {
    if (expandedId) loadFriends?.();
  }, [expandedId, loadFriends]);

  // New rows fade in (staggered); an edited row flashes and its status dot pops.
  useLayoutEffect(() => {
    const prev = prevRows.current;
    prevRows.current = new Map(view.rows.map((g) => [g.id, g]));
    let step = 0;
    view.rows.forEach((g, i) => {
      if (i >= ENTER_ROWS || prev?.has(g.id)) return;
      play(rowEls.current.get(g.id), [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], {
        duration: 320,
        delay: Math.min(step++, ENTER_STEPS) * 20,
      });
    });
    if (!prev) return;
    const changed = view.rows.filter((g) => prev.has(g.id) && prev.get(g.id) !== g);
    if (changed.length > MAX_FLASH) return;
    for (const g of changed) {
      const el = rowEls.current.get(g.id);
      flash(el?.querySelector("[data-flash]"));
      if (prev.get(g.id)![cfg.statusField] !== g[cfg.statusField]) {
        play(el?.querySelector("[data-dot]"), [{ transform: "scale(1)" }, { transform: "scale(1.8)", offset: 0.35 }, { transform: "scale(1)" }], { duration: 420 });
      }
    }
  }, [view.rows, cfg.statusField]);

  // Re-sorting: a short fade on the whole body instead of moving every row.
  const sortSig = sort.sortKey + ":" + sort.sortDir;
  const lastSort = useRef(sortSig);
  useEffect(() => {
    if (lastSort.current === sortSig) return;
    lastSort.current = sortSig;
    play(body.current, [{ opacity: 0.35 }, { opacity: 1 }], { duration: 160 });
  }, [sortSig]);

  // Opening a row: its detail content follows the height a beat later.
  const lastOpen = useRef(expandedId);
  useEffect(() => {
    if (expandedId && expandedId !== lastOpen.current) {
      play(rowEls.current.get(expandedId)?.querySelector("[data-detail]"), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], {
        duration: 260,
        delay: 60,
      });
    }
    lastOpen.current = expandedId;
  }, [expandedId]);

  // Delete (Undo brings it back): collapse the row first, then remove it.
  const deleteRow = (g: Item) => {
    const el = rowEls.current.get(g.id);
    const anim = el
      ? play(el, [{ height: el.offsetHeight + "px", marginBottom: "2px", opacity: 1 }, { height: "0px", marginBottom: "0px", opacity: 0 }], {
          duration: 240,
          fill: "forwards",
        })
      : null;
    if (!anim) return onDelete(g);
    setLeaving(g.id);
    // Runs whether the animation finishes or is cancelled.
    void anim.finished
      .catch(() => {})
      .then(() => {
        onDelete(g);
        setLeaving(null);
        // If the row is still there (removal failed), bring it back once React has committed.
        requestAnimationFrame(() => requestAnimationFrame(() => anim.cancel()));
      });
  };

  return (
    <div className="relative">
      {/* The docked form's lane: from the column heads to the last row; the form sticks inside it as you scroll. */}
      {setDockSlot && <div ref={setDockSlot} className="absolute inset-y-0 left-[calc(100%+var(--dock-gap))] w-(--dock-w)" />}
      <div
        className="grid px-3 pb-[9px] text-[11px] font-semibold tracking-[.08em] text-dim uppercase"
        style={{ gridTemplateColumns: gridCols }}
      >
        {visible.map((c) => {
          const active = sort.sortKey === c.key;
          const Arrow = sort.sortDir === "asc" ? ArrowUpIcon : ArrowDownIcon;
          const style = { textAlign: c.right ? ("right" as const) : ("left" as const), paddingRight: c.right ? 20 : 0 };
          if (!c.sortable) return <div key={c.key} style={style}>{c.label}</div>;
          const label = !active ? "Sort by " + c.label : `Sorted by ${c.label}, ${sort.sortDir === "asc" ? "ascending" : "descending"} — reverse`;
          return (
            <div key={c.key} style={style}>
              <button
                type="button"
                onClick={() => onSort(c.key)}
                aria-label={label}
                className={
                  "-my-2.5 inline-flex cursor-pointer items-center gap-1 border-none bg-transparent px-0 py-2.5 uppercase transition-colors duration-200 [font:inherit] [letter-spacing:inherit] " +
                  (active ? "text-accent" : "text-dim hover:text-text2")
                }
              >
                {c.label}
                {active && <Arrow size={10} />}
              </button>
            </div>
          );
        })}
        <div />
      </div>

      <div ref={body}>
        {view.rows.map((g) => {
          const open = expandedId === g.id;
          const editing = editingId === g.id;
          const built = open || opened.has(g.id);
          const review = reviewOf(cfg, g);
          const corner = cornerLink(cfg, g);
          const title = String(g[cfg.modal.titleField] || g.title || "Row");
          return (
            <div
              key={g.id}
              ref={(el) => {
                if (el) rowEls.current.set(g.id, el);
                else rowEls.current.delete(g.id);
              }}
              aria-current={editing || undefined}
              className={
                "relative isolate mb-[2px] overflow-hidden rounded-[9px] transition-[background-color,box-shadow] duration-200 " +
                (editing ? "bg-accent/10 shadow-[inset_3px_0_0_var(--accent)]" : open ? "bg-wa" : "")
              }
            >
              <span data-flash aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-accent/10 opacity-0" />
              {/* The whole row opens on a click; for the keyboard and screen readers the title is
                  the button, so the tag buttons beside it aren't nested inside another control. */}
              <div
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest("button, a")) pick(g);
                }}
                className="group grid cursor-pointer items-center border-b border-wc px-3 transition-colors duration-150 hover:bg-wa"
                style={{ gridTemplateColumns: gridCols, paddingTop: "var(--rowpad)", paddingBottom: "var(--rowpad)" }}
              >
                {visible.map((c) => {
                  const cell = cellValue(cfg, c, g, money);
                  return (
                    <div key={c.key} className="min-w-0 overflow-hidden">
                      {cell.kind === "title" && (
                        <button
                          type="button"
                          aria-expanded={dockOpen ? undefined : open}
                          aria-controls={dockOpen ? undefined : "detail-" + g.id}
                          title={title}
                          onClick={() => pick(g)}
                          className="block w-full cursor-pointer truncate rounded-[5px] border-none bg-transparent p-0 pr-2.5 text-left font-medium tracking-[-.01em] text-inherit"
                        >
                          {cell.text}
                        </button>
                      )}
                      {cell.kind === "tags" && (
                        <div className="flex max-h-6 flex-wrap gap-[5px] overflow-hidden pr-2.5">
                          {cell.tags.map((t, i) => (
                            <button
                              key={i}
                              type="button"
                              aria-label={"Filter by tag " + t}
                              onClick={(e) => {
                                e.stopPropagation();
                                onTag(t);
                              }}
                              className="cursor-pointer rounded-[5px] border-none bg-chip px-[7px] py-[2px] text-[11px] whitespace-nowrap text-muted2 transition-colors duration-150 hover:text-accent"
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      )}
                      {cell.kind === "status" && (
                        <div className="flex items-center gap-[7px]">
                          <span data-dot className="h-[7px] w-[7px] flex-none rounded-full" style={{ background: cell.meta.dot, boxShadow: cell.meta.glow }} />
                          <span className="text-xs" style={{ color: cell.meta.text }}>
                            {cell.meta.label}
                          </span>
                        </div>
                      )}
                      {cell.kind === "value" && (
                        <div
                          className="font-mono whitespace-nowrap"
                          title={cell.hint}
                          style={{
                            textAlign: c.right ? "right" : "left",
                            fontSize: cell.strong ? 13 : 12.5,
                            fontWeight: cell.strong ? 600 : 400,
                            color: cell.color,
                            paddingRight: c.kind === "money" ? 0 : c.kind === "score" ? (c.right ? 14 : 0) : c.right ? 20 : 0,
                          }}
                        >
                          {/* Screen readers get the named version ("30h played · HLTB 15h"), not "30h slash 15h". */}
                          {cell.hint ? (
                            <>
                              <span aria-hidden>{cell.text}</span>
                              <span className="sr-only">{cell.hint}</span>
                            </>
                          ) : (
                            cell.text
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div
                  aria-hidden
                  className="flex justify-center text-dim transition-[transform,color] duration-250 group-hover:text-text2"
                  style={{ transform: open ? "rotate(90deg)" : "none" }}
                >
                  <CaretRightIcon size={12} />
                </div>
              </div>

              <div className="grid transition-[grid-template-rows] duration-[280ms] ease-out" style={{ gridTemplateRows: open ? "1fr" : "0fr" }}>
                <div id={"detail-" + g.id} className="overflow-hidden" inert={!open}>
                  {built && (
                    <div data-detail className="relative grid gap-[26px] px-[14px] pt-4 pb-5" style={{ gridTemplateColumns: isMobile ? "1fr" : "1.7fr 1fr" }}>
                      <div>
                        <div className="mb-2 text-[11px] font-semibold tracking-[.08em] text-dim uppercase">{cfg.reviewLabel}</div>
                        <div className="max-w-[68ch] text-[13px] leading-[1.65] text-pretty" style={{ color: review ? "var(--text3)" : "var(--dim)", fontStyle: review ? "italic" : "normal" }}>
                          {review ? <RichText text={review} /> : cfg.reviewEmpty}
                        </div>
                        {friendItems?.index && <FriendsLine item={g} />}
                        <div className="mt-4 flex gap-2">
                          <button type="button" onClick={() => openEdit(g)} className={smallButton + " border-none bg-accent text-on-accent hover:brightness-110"}>
                            Edit
                          </button>
                          <button type="button" onClick={() => openShare(g)} className={smallButton + " border border-wf bg-chip text-text2 hover:border-wi hover:text-text"}>
                            Share
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteRow(g)}
                            disabled={leaving === g.id}
                            className={smallButton + " border border-neg/40 bg-transparent text-neg hover:border-neg hover:bg-neg/10"}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <div className="grid content-start gap-x-4 gap-y-[13px] font-mono" style={{ gridTemplateColumns: "1fr 1fr" }}>
                        {detailRows(cfg, g, money).map((f) => (
                          <div key={f.label}>
                            <div className="mb-1 flex items-center gap-[5px]">
                              <span className="text-[11px] tracking-[.06em] text-dim uppercase">{f.label}</span>
                              {f.link && (
                                <a
                                  href={f.link.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={f.link.title}
                                  aria-label={f.link.title}
                                  onClick={(e) => e.stopPropagation()}
                                  className="-m-2 inline-flex items-center p-2 leading-none"
                                  // Accent while there's nothing yet to look up; no pulsing, it's a hint, not an alert.
                                  style={{ color: f.link.pulse ? "var(--accent)" : "var(--dim)" }}
                                >
                                  <GlobeIcon size={11} />
                                </a>
                              )}
                            </div>
                            <div className="text-[12.5px] text-text2">{f.value}</div>
                          </div>
                        ))}
                      </div>
                      {corner && (
                        <a
                          href={corner.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={
                            "rounded-md border px-[9px] py-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-200 hover:text-text " +
                            // In the single-column mobile layout it sits in the flow instead of over the metadata.
                            (isMobile ? "justify-self-start" : "absolute right-[14px] bottom-[14px]")
                          }
                          style={{
                            color: corner.pulse ? "var(--accent)" : "var(--muted)",
                            borderColor: corner.pulse ? "color-mix(in srgb, var(--accent) 40%, transparent)" : "var(--wh)",
                          }}
                        >
                          {corner.label}
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {view.more.show && (
        <button
          type="button"
          onClick={onMore}
          className={moreButton + " mt-2 p-3 tabular-nums"}
        >
          Showing {view.more.shown} of {view.more.total} · load {view.more.remaining} more
        </button>
      )}
    </div>
  );
}

/** Placeholder rows in the table's own grid while the library loads. */
export function ItemTableSkeleton({ rows = 9 }: { rows?: number }) {
  const { cfg, isMobile } = useCollectionCtx();
  const { visible, gridCols } = tableGrid(cfg, isMobile);
  return (
    <div aria-busy="true">
      <span className="sr-only">loading…</span>
      <div aria-hidden className="grid px-3 pb-[9px]" style={{ gridTemplateColumns: gridCols }}>
        {visible.map((c) => (
          <div key={c.key} className="flex h-[13px] items-center" style={{ justifyContent: c.right ? "flex-end" : "flex-start", paddingRight: c.right ? 20 : 0 }}>
            <div className="h-2 w-10 rounded-sm bg-wb" />
          </div>
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          aria-hidden
          className="mb-[2px] grid items-center border-b border-wc px-3 py-[11px] motion-safe:animate-pulse"
          style={{ gridTemplateColumns: gridCols, animationDelay: r * 70 + "ms" }}
        >
          {visible.map((c, i) => (
            <div key={c.key} className="flex pr-2.5" style={{ justifyContent: c.right ? "flex-end" : "flex-start" }}>
              <div
                className="h-2.5 rounded-[4px] bg-wd"
                // Titles vary in length like real data; other cells stay short.
                style={{ width: i === 0 ? 48 + ((r * 37) % 40) + "%" : c.right ? 28 : "55%" }}
              />
            </div>
          ))}
          <div />
        </div>
      ))}
    </div>
  );
}
