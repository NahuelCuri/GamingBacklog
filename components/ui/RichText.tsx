"use client";

// A review as it reads: paragraphs, bold, bulleted lists and >!spoilers!<, each covered by a bar
// until clicked.
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { parseRich, type RichLine, type RichRun } from "@/lib/collection";

const base = "rounded-[4px] box-decoration-clone px-[3px] transition-colors duration-150";
const hidden = " bg-text3/25 text-transparent select-none";

interface Props {
  text: string;
  /** A plain bar that can't be opened, for pictures. */
  covered?: boolean;
}

export function RichText({ text, covered = false }: Props) {
  // The key closes every spoiler when the text changes.
  return <Lines key={text} text={text} covered={covered} />;
}

function Lines({ text, covered }: Required<Props>) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set<number>());
  const toggle = (n: number) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(n)) next.add(n);
      return next;
    });

  const inline = (runs: RichRun[]) =>
    bySpoiler(runs).map(({ spoiler, runs: group }, i) => {
      const content = group.map((r, j) =>
        r.bold ? (
          <strong key={j} className="font-bold">
            {r.text}
          </strong>
        ) : (
          r.text
        ),
      );
      if (spoiler === null) return content;
      if (!covered)
        return (
          <Spoiler key={i} open={open.has(spoiler)} toggle={() => toggle(spoiler)}>
            {content}
          </Spoiler>
        );
      return (
        <span key={i} className={base + hidden}>
          {content}
        </span>
      );
    });

  return byList(parseRich(text)).map(({ bullet, lines }, i) =>
    bullet ? (
      <ul key={i} className="list-disc pl-[1.4em]">
        {lines.map((line, j) => (
          <li key={j}>{inline(line.runs)}</li>
        ))}
      </ul>
    ) : (
      lines.map((line, j) => <div key={i + ":" + j}>{line.runs.length ? inline(line.runs) : <br />}</div>)
    ),
  );
}

/** Neighbouring lines that are all bullets, or all not. */
function byList(lines: RichLine[]) {
  const groups: { bullet: boolean; lines: RichLine[] }[] = [];
  for (const line of lines) {
    const last = groups.at(-1);
    if (last && last.bullet === line.bullet) last.lines.push(line);
    else groups.push({ bullet: line.bullet, lines: [line] });
  }
  return groups;
}

/** Neighbouring runs of the same spoiler, so bold inside one doesn't split its bar. */
function bySpoiler(runs: RichRun[]) {
  const groups: { spoiler: number | null; runs: RichRun[] }[] = [];
  for (const run of runs) {
    const last = groups.at(-1);
    if (last && last.spoiler === run.spoiler) last.runs.push(run);
    else groups.push({ spoiler: run.spoiler, runs: [run] });
  }
  return groups;
}

// A span, not a <button>: a button is an inline block and wouldn't wrap like the text around it.
function Spoiler({ open, toggle, children }: { open: boolean; toggle: () => void; children: ReactNode }) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    toggle();
  };
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={open ? undefined : "Spoiler, show"}
      aria-expanded={open}
      title={open ? "Hide spoiler" : "Show spoiler"}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
      onKeyDown={onKeyDown}
      className={base + " cursor-pointer" + (open ? " bg-wc" : hidden + " hover:bg-text3/40")}
    >
      {children}
    </span>
  );
}
