"use client";

// Floating library switcher (bottom-right): the main button shows the current
// library; opening it fans out "All libraries" plus every visible library.
// It slides away while the page scrolls down (it sat over the last column of
// the rows) and comes back on any scroll up or at the end of the page.
import { useEffect, useState } from "react";
import { FabIcon } from "@/components/icons";
import { useShell } from "@/components/shell/ShellProvider";
import { useLibraryColors } from "@/components/shell/useLibraryColors";
import type { LibraryKey } from "@/config/libraries";
import { NEUTRAL } from "@/config/palettes";

const ITEMS: { key: LibraryKey | "_home"; label: string }[] = [
  { key: "_home", label: "All libraries" },
  { key: "games", label: "Games" },
  { key: "books", label: "Books" },
  { key: "movies", label: "Movies" },
  { key: "expenses", label: "Expenses" },
];

const EASE = "cubic-bezier(.22,1,.36,1)";

export function LibraryFab({ current }: { current: LibraryKey }) {
  const { libs, navigate } = useShell();
  const colors = useLibraryColors();
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const atEnd = y + window.innerHeight >= document.documentElement.scrollHeight - 8;
      if (Math.abs(y - last) < 6 && !atEnd) return;
      setAway(y > last && y > 120 && !atEnd);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const hidden = away && !open;
  const items = ITEMS.filter((d) => d.key === "_home" || libs.includes(d.key) || d.key === current);

  return (
    <div
      className="fixed z-(--z-fab) flex flex-col-reverse items-center gap-3"
      style={{
        right: "max(env(safe-area-inset-right, 0px), 22px)",
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 22px)",
        transform: hidden ? "translateY(calc(100% + 40px))" : "none",
        opacity: hidden ? 0 : 1,
        transition: `transform .32s ${EASE}, opacity .2s ease`,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Switch library"
        aria-label="Switch library"
        aria-expanded={open}
        className="flex h-[54px] w-[54px] cursor-pointer items-center justify-center rounded-full text-[var(--fab-accent)] hover:brightness-125"
        style={{
          background: "var(--fab-bg)",
          boxShadow: "var(--shadow-float)",
          border: "1.5px solid color-mix(in srgb, var(--fab-accent) 45%, transparent)",
          transition: `transform .3s ${EASE}, filter .2s ease`,
          transform: open ? "rotate(90deg)" : "none",
        }}
      >
        <FabIcon name={open ? "_close" : current} size={24} />
      </button>
      {items.map((d, i) => {
        const delay = (open ? i : items.length - 1 - i) * 45;
        // The button stays dark in light mode.
        const color = d.key === "_home" ? NEUTRAL.dark.accent : colors[d.key].onDark;
        return (
          <button
            key={d.key}
            type="button"
            tabIndex={open ? 0 : -1}
            aria-hidden={!open}
            title={d.label}
            aria-label={d.label}
            onClick={() => {
              setOpen(false);
              navigate(d.key === "_home" ? null : d.key);
            }}
            className="flex h-[46px] w-[46px] cursor-pointer items-center justify-center rounded-full hover:brightness-125"
            style={{
              background: "var(--fab-bg)",
              color,
              boxShadow: "var(--shadow-float)",
              border: d.key === current ? `2px solid ${color}` : "1.5px solid var(--wg)",
              opacity: open ? 1 : 0,
              transform: open ? "translateY(0) scale(1)" : "translateY(16px) scale(.4)",
              pointerEvents: open ? "auto" : "none",
              transition: `opacity .3s ${EASE} ${delay}ms, transform .3s ${EASE} ${delay}ms, filter .2s ease`,
            }}
          >
            <FabIcon name={d.key} />
          </button>
        );
      })}
    </div>
  );
}
