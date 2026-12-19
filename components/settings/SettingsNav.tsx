"use client";

import type { SettingsKey } from "./SettingsSection";

interface Props {
  sections: { key: SettingsKey; label: string }[];
  current: SettingsKey;
}

/** Section links: a sticky list from `md` up, a scrollable row of chips below it. */
export function SettingsNav({ sections, current }: Props) {
  return (
    <>
      <nav aria-label="Settings sections" className="sticky top-6 hidden w-[180px] shrink-0 self-start md:block">
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {sections.map((s) => (
            <li key={s.key}>
              <a
                href={"#" + s.key}
                aria-current={current === s.key ? "true" : undefined}
                className="relative block rounded-lg px-3 py-2 text-[13px] font-semibold text-muted hover:bg-wc hover:text-text aria-[current=true]:bg-wc aria-[current=true]:text-text aria-[current=true]:before:absolute aria-[current=true]:before:inset-y-1.5 aria-[current=true]:before:left-0 aria-[current=true]:before:w-0.5 aria-[current=true]:before:rounded-full aria-[current=true]:before:bg-accent"
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Settings sections" className="sticky top-0 z-10 -mx-[22px] mb-5 overflow-x-auto bg-bg px-[22px] py-2 md:hidden">
        <ul className="m-0 flex list-none gap-2 p-0">
          {sections.map((s) => (
            <li key={s.key} className="shrink-0">
              <a
                href={"#" + s.key}
                aria-current={current === s.key ? "true" : undefined}
                className="block rounded-[9px] border border-wf bg-chip px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap text-text2 aria-[current=true]:border-transparent aria-[current=true]:bg-accent aria-[current=true]:text-on-accent"
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
