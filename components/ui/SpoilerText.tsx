"use client";

// Text with >!spoilers!<, each covered by a bar until clicked.
import { useState, type KeyboardEvent } from "react";
import { parseSpoilers } from "@/lib/collection";

const base = "rounded-[4px] box-decoration-clone px-[3px] transition-colors duration-150";
const hidden = " bg-text3/25 text-transparent select-none";

/** `covered`: a plain bar that can't be opened, for pictures. */
export function SpoilerText({ text, covered = false }: { text: string; covered?: boolean }) {
  return (
    <>
      {parseSpoilers(text).map((p, i) => {
        if (!p.spoiler) return p.text;
        const key = i + ":" + p.text;
        if (!covered) return <Spoiler key={key} text={p.text} />;
        return (
          <span key={key} className={base + hidden}>
            {p.text}
          </span>
        );
      })}
    </>
  );
}

// A span, not a <button>: a button is an inline block and wouldn't wrap like the text around it.
function Spoiler({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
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
      {text}
    </span>
  );
}
