"use client";

import { SHARING_VISIBILITY_LABELS, type Visibility } from "@/lib/sharing/store";

const ORDER: Visibility[] = ["private", "friends", "public"];

/** Three-way choice of who can see something. Nothing is checked while `value` is undefined. */
export function VisibilityPicker({
  value,
  onChange,
  disabled = false,
  hint,
}: {
  value: Visibility | undefined;
  onChange(v: Visibility): void;
  disabled?: boolean;
  /** Replaces the line under the picker. */
  hint?: string;
}) {
  return (
    <div>
      <div role="radiogroup" aria-label="Who can see this" className="flex gap-[3px] rounded-[9px] border border-wd bg-inset p-[3px]">
        {ORDER.map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            disabled={disabled}
            onClick={() => onChange(v)}
            className="flex-1 cursor-pointer rounded-md px-[14px] py-1.5 text-[12.5px] font-semibold text-muted transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 not-aria-checked:not-disabled:hover:bg-wc not-aria-checked:not-disabled:hover:text-text aria-checked:bg-accent aria-checked:text-on-accent"
          >
            {SHARING_VISIBILITY_LABELS[v]}
          </button>
        ))}
      </div>
      <div className="mt-1.5 text-[11.5px] text-dim">
        {hint ?? (
          <>
            {value === undefined && <div>Uses the library default.</div>}
            <div>What friends and visitors see is set in Settings → Sharing.</div>
          </>
        )}
      </div>
    </div>
  );
}
