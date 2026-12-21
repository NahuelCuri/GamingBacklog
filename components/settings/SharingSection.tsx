"use client";

import { useMemo, useRef, useState } from "react";
import { VisibilityPicker } from "@/components/collection/sharing/VisibilityPicker";
import { useShell } from "@/components/shell/ShellProvider";
import { Eyebrow } from "@/components/ui/Modal";
import { Pill, PillGroup, secondaryButton } from "@/components/ui/Pills";
import { COLLECTIONS } from "@/config/collections";
import { LIBRARIES } from "@/config/libraries";
import { suggestedRules } from "@/lib/sharing/rules";
import { SHARED_COLLECTIONS, SHARING_VISIBILITY_LABELS, type Audience, type SharedCollection, type SharingStore, type Visibility } from "@/lib/sharing/store";
import { useLibrarySharing } from "@/lib/sharing/useSharing";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const AUDIENCES: Audience[] = ["friends", "public"];

const libraryLabel = (c: SharedCollection) => LIBRARIES.find((l) => l.key === c)?.label ?? c;

/** Settings → Sharing: what friends and visitors see per library, and the default for new items. Saves as it changes. */
export function SharingSection({ store }: { store: SharingStore }) {
  const { settingsReturn } = useShell();
  const [c, setC] = useState<SharedCollection>(() => SHARED_COLLECTIONS.find((x) => settingsReturn.href.includes(`/${x}/`)) ?? SHARED_COLLECTIONS[0]);
  const { fields, sharing, profile, unsaved, error, setDefaultVisibility, saveRules } = useLibrarySharing(store, c);
  // The library whose rules were last saved from here, for the quiet "Saved." line.
  const [savedFor, setSavedFor] = useState<SharedCollection | null>(null);
  // What this page last chose, shown at once (saves take three round trips) and kept after the save, so unticking
  // every box doesn't bring the suggestions back. Saves run one after another so a quick second click can't land first.
  const [draft, setDraft] = useState<{ c: SharedCollection; rules: Record<Audience, string[]> } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const labels = useMemo(() => new Map(COLLECTIONS[c].modal.groups.flatMap((g) => g.fields.map((f) => [f.key, f.label] as const))), [c]);
  const labelOf = (key: string) => labels.get(key) ?? key;

  const loaded = fields && sharing && profile;
  const editable = fields?.filter((f) => !f.locked) ?? [];
  // Locked fields the form has no label for (igdb_id, cover_id) aren't shown anywhere, so they aren't listed.
  const locked = fields?.filter((f) => f.locked && labels.has(f.key)) ?? [];
  const mine = draft?.c === c ? draft.rules : null;
  const showSuggested = unsaved && !mine;
  const checks: Record<Audience, string[]> = mine ?? (!sharing ? { friends: [], public: [] } : unsaved ? suggestedRules(fields ?? []) : sharing.rules);

  const save = (rules: Record<Audience, string[]>) => {
    setSavedFor(null);
    setDraft({ c, rules });
    const run = queue.current.then(() => saveRules(rules));
    queue.current = run;
    return run.then((ok) => {
      if (queue.current !== run) return;
      if (ok) setSavedFor(c);
      else setDraft(null);
    });
  };

  const toggle = (audience: Audience, field: string) => {
    const list = checks[audience];
    void save({ ...checks, [audience]: list.includes(field) ? list.filter((f) => f !== field) : [...list, field] });
  };

  const onDefault = async (v: Visibility) => {
    if (v !== "private" && showSuggested) {
      const rules = suggestedRules(fields ?? []);
      setDraft({ c, rules });
      if (!(await saveRules(rules))) return setDraft(null);
    }
    await setDefaultVisibility(v);
  };

  return (
    <div>
      <PillGroup label="Library" className="mb-4 w-fit">
        {SHARED_COLLECTIONS.map((x) => (
          <Pill key={x} active={c === x} onClick={() => setC(x)} className="px-[14px] py-1.5 text-[13px] font-semibold">
            {libraryLabel(x)}
          </Pill>
        ))}
      </PillGroup>

      {error && <div className={errorBox + " mb-4"}>{error}</div>}
      {!loaded ? (
        !error && <div className="text-sm text-dim">Loading sharing…</div>
      ) : (
        <>
          {!profile.isPublic && (
            <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-xl border border-wd bg-card px-[14px] py-3 text-[12.5px] text-muted">
              <span className="min-w-0 flex-1">Your profile is private: only friends see your shared items, even ones marked Public.</span>
              <button
                type="button"
                onClick={() => {
                  location.hash = "profile";
                }}
                className={secondaryButton + " px-3 py-1.5 text-[12.5px]"}
              >
                Profile settings
              </button>
            </div>
          )}

          <div className="mb-5">
            <Eyebrow>New items</Eyebrow>
            <VisibilityPicker
              value={sharing.defaultVisibility}
              onChange={(v) => void onDefault(v)}
              hint="Applies to items you add from now on, here and from the MCP."
            />
          </div>

          <div>
            <Eyebrow>What they see</Eyebrow>
            <div className="mb-2 text-[11.5px] text-dim">Always shown: {locked.map((f) => labelOf(f.key)).join(", ")}</div>
            <div className="rounded-xl border border-wd bg-card px-[14px] py-2">
              <div className="grid grid-cols-[1fr_64px_64px] items-center gap-y-1 text-[13px]">
                <span />
                <span className="text-center text-[11px] font-semibold text-muted">Friends</span>
                <span className="text-center text-[11px] font-semibold text-muted">Public</span>
                {editable.map((f) => (
                  <div key={f.field} className="contents">
                    <span className="text-text2">{labelOf(f.key)}</span>
                    {AUDIENCES.map((au) => (
                      <span key={au} className="flex justify-center">
                        <input
                          type="checkbox"
                          aria-label={`${labelOf(f.key)} (${SHARING_VISIBILITY_LABELS[au]})`}
                          checked={checks[au].includes(f.field)}
                          onChange={() => toggle(au, f.field)}
                          className="size-4 cursor-pointer accent-(--accent)"
                        />
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            {showSuggested && (
              <div className="mt-2 flex flex-wrap items-center gap-2.5 text-[11.5px] text-dim">
                <span className="min-w-0 flex-1">Suggested, not saved yet: friends and visitors see only titles until you change something here.</span>
                <button type="button" onClick={() => void save(checks)} className={secondaryButton + " px-3 py-1 text-[11.5px]"}>
                  Use these
                </button>
              </div>
            )}
            {savedFor === c && (
              <div role="status" className="mt-2 text-xs text-dim">
                Saved.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
