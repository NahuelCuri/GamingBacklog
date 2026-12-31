"use client";

import { MoonIcon } from "@/components/icons";
import { useShell } from "@/components/shell/ShellProvider";
import { PalettePicker } from "./PalettePicker";

const row = "flex items-center gap-[13px] rounded-xl border border-wd bg-card px-[14px] py-3";

export function AppearanceSection() {
  const { themeMode, setThemeMode } = useShell();
  return (
    <div>
      <div className={row}>
        <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg border border-wf bg-inset text-accent">
          <MoonIcon />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Theme</div>
          <div className="text-[11.5px] text-muted">Dark or light, on this device.</div>
        </div>
        <div role="group" aria-label="Theme" className="flex shrink-0 gap-[3px] rounded-[9px] border border-wd bg-inset p-[3px]">
          {(["dark", "light"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={themeMode === m}
              onClick={() => setThemeMode(m)}
              className="cursor-pointer rounded-md px-[14px] py-1.5 text-[12.5px] font-semibold text-muted transition-colors duration-200 not-aria-pressed:hover:bg-wc not-aria-pressed:hover:text-text aria-pressed:bg-accent aria-pressed:text-on-accent"
            >
              {m === "dark" ? "Dark" : "Light"}
            </button>
          ))}
        </div>
      </div>
      <PalettePicker />
    </div>
  );
}
