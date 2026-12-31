"use client";

import { useShell } from "@/components/shell/ShellProvider";
import { useLibraryColors } from "@/components/shell/useLibraryColors";
import { Switch } from "@/components/ui/Modal";
import { LIBRARIES } from "@/config/libraries";

const row = "flex items-center gap-[13px] rounded-xl border bg-card px-[14px] py-3";

export function LibrariesSection() {
  const { libs, toggleLib } = useShell();
  const colors = useLibraryColors();
  return (
    <div>
      <div className="flex flex-col gap-[9px]">
        {LIBRARIES.map((d) => {
          const on = libs.includes(d.key);
          const last = on && libs.length <= 1;
          const { accent } = colors[d.key];
          return (
            <button
              key={d.key}
              type="button"
              role="switch"
              aria-checked={on}
              aria-disabled={last}
              onClick={() => toggleLib(d.key)}
              className={
                row +
                " text-left transition-[border-color,opacity,transform] duration-200 not-aria-disabled:active:translate-y-px" +
                (on ? "" : " opacity-65 hover:opacity-100")
              }
              style={{
                borderColor: on ? `color-mix(in srgb, ${accent} 42%, transparent)` : "var(--we)",
                cursor: last ? "not-allowed" : "pointer",
              }}
            >
              <div
                className="h-[30px] w-[30px] shrink-0 rounded-lg transition-[background] duration-200"
                style={{ background: on ? accent : `color-mix(in srgb, ${accent} 20%, transparent)` }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{d.label}</div>
                <div className="text-[11.5px] text-muted">{d.desc}</div>
              </div>
              <Switch on={on} color={accent} />
            </button>
          );
        })}
      </div>
      <div className="mt-[14px] min-h-4 text-[11.5px] text-dim">
        {libs.length <= 1 ? "At least one library must stay visible." : `${libs.length} of ${LIBRARIES.length} libraries shown.`}
      </div>
    </div>
  );
}
