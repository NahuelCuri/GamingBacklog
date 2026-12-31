"use client";

// A palette per visible library. A pick applies and saves at once (lib/palettes/sync.ts).
import type { KeyboardEvent } from "react";
import { useShell } from "@/components/shell/ShellProvider";
import { LIBRARIES, LIBRARY_KEYS, type LibraryKey } from "@/config/libraries";
import { DEFAULT_PALETTE, PALETTES, type PaletteKey } from "@/config/palettes";
import type { PaletteChoices } from "@/lib/palettes/store";
import { usePalettes } from "@/lib/palettes/usePalettes";

const textButton =
  "shrink-0 cursor-pointer rounded-md text-[12px] font-semibold text-muted underline underline-offset-2 transition-colors duration-200 not-aria-disabled:hover:text-text aria-disabled:cursor-default aria-disabled:opacity-45";

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function PalettePicker() {
  const { libs } = useShell();
  const { choices, error, choose } = usePalettes();
  const atDefaults = LIBRARY_KEYS.every((k) => choices[k] === DEFAULT_PALETTE[k]);

  return (
    <div className="mt-[9px] flex flex-col gap-[9px]">
      {LIBRARIES.filter((d) => libs.includes(d.key)).map((d) => (
        <LibraryPalette key={d.key} library={d.key} label={d.label} choices={choices} choose={choose} />
      ))}
      <button
        type="button"
        aria-disabled={atDefaults}
        onClick={() => {
          if (!atDefaults) choose(DEFAULT_PALETTE);
        }}
        className={textButton + " self-start"}
      >
        Reset colours
      </button>
      {error && (
        <p role="alert" className="m-0 text-[12px] text-neg">
          Couldn&apos;t save your colours, so they&apos;re back to how they were. Check your connection and try again.
        </p>
      )}
    </div>
  );
}

function LibraryPalette({
  library,
  label,
  choices,
  choose,
}: {
  library: LibraryKey;
  label: string;
  choices: PaletteChoices;
  choose: (changes: Partial<PaletteChoices>) => void;
}) {
  const chosen = choices[library];
  const everywhere = LIBRARY_KEYS.every((k) => choices[k] === chosen);

  const applyToAll = () => {
    if (everywhere) return;
    const all: Partial<PaletteChoices> = {};
    for (const k of LIBRARY_KEYS) all[k] = chosen;
    choose(all);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, from: PaletteKey) => {
    const step = STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const at = PALETTES.findIndex((p) => p.key === from);
    const next = PALETTES[(at + step + PALETTES.length) % PALETTES.length].key;
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-palette="${next}"]`)?.focus();
    choose({ [library]: next });
  };

  return (
    <div className="rounded-xl border border-wd bg-card px-[14px] py-3">
      <div className="flex items-center gap-[13px]">
        <div aria-hidden data-palette={chosen} className="relative flex h-10 w-14 shrink-0 flex-col justify-center gap-[5px] rounded-lg border border-wf bg-bg px-2">
          <div className="h-[3px] w-6 rounded-full bg-text" />
          <div className="h-[3px] w-8 rounded-full bg-muted" />
          <div className="h-2 w-5 rounded-full bg-accent" />
          <div className="absolute top-[7px] right-2 h-[7px] w-[7px] rounded-full bg-(--accent3)" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{label}</div>
          <div className="text-[11.5px] text-muted">{PALETTES.find((p) => p.key === chosen)?.name}</div>
        </div>
        <button type="button" aria-label={`Apply to all: ${label} colours`} aria-disabled={everywhere} onClick={applyToAll} className={textButton}>
          Apply to all
        </button>
      </div>
      <div role="radiogroup" aria-label={`${label} palette`} className="mt-3 flex gap-2">
        {PALETTES.map((p) => (
          // Chosen: a solid ring in the text colour. Focus: dashed and further out, so both show at once.
          <button
            key={p.key}
            type="button"
            role="radio"
            data-palette={p.key}
            aria-checked={chosen === p.key}
            aria-label={p.name}
            title={p.name}
            tabIndex={chosen === p.key ? 0 : -1}
            onClick={() => choose({ [library]: p.key })}
            onKeyDown={(e) => onKeyDown(e, p.key)}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent text-[15px] font-bold text-on-accent aria-checked:shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--text)] focus-visible:outline-dashed! focus-visible:outline-offset-[5px]!"
          >
            {chosen === p.key && <span aria-hidden>✓</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
