"use client";

import { useMemo, useState } from "react";
import { useShell } from "@/components/shell/ShellProvider";
import { LIBRARIES } from "@/config/libraries";
import { Eyebrow, Modal } from "@/components/ui/Modal";
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import { useLibrarySharing } from "@/lib/sharing/useSharing";
import { SHARED_COLLECTIONS, SHARING_VISIBILITY_LABELS, type Audience, type SharingStore, type Visibility } from "@/lib/sharing/store";
import { useCollectionCtx } from "../CollectionContext";
import { CardEditor } from "./CardEditor";
import { VisibilityPicker } from "./VisibilityPicker";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const AUDIENCES: Audience[] = ["friends", "public"];
const VISIBILITIES: Visibility[] = ["private", "friends", "public"];

type Checks = Record<Audience, string[]>;

const sameChecks = (a: Checks, b: Checks) =>
  AUDIENCES.every((au) => a[au].length === b[au].length && a[au].every((f) => b[au].includes(f)));

export function LibrarySharingDialog({ store, onClose }: { store: SharingStore; onClose(): void }) {
  const { cfg, collection, items, actions } = useCollectionCtx();
  const { openSettings } = useShell();
  const c = SHARED_COLLECTIONS.find((x) => x === collection) ?? null;
  const api = useLibrarySharing(store, c);
  const { fields, sharing, profile, unsaved, error, setDefaultVisibility, saveRules } = api;

  // What was ticked, until saved (null shows the saved rules, or the suggestions while nothing is saved).
  const [edited, setEdited] = useState<Checks | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<Visibility | null>(null);

  const labels = useMemo(() => new Map(cfg.modal.groups.flatMap((g) => g.fields.map((f) => [f.key, f.label] as const))), [cfg]);
  const labelOf = (key: string) => labels.get(key) ?? key;

  const loaded = fields && sharing && profile;
  const editable = fields?.filter((f) => !f.locked) ?? [];
  // Locked fields the form has no label for (igdb_id, cover_id) aren't shown anywhere, so they aren't listed.
  const locked = fields?.filter((f) => f.locked && labels.has(f.key)) ?? [];

  const baseline: Checks = !sharing
    ? { friends: [], public: [] }
    : unsaved
      ? { friends: editable.filter((f) => f.defaultFriends).map((f) => f.field), public: editable.filter((f) => f.defaultPublic).map((f) => f.field) }
      : sharing.rules;
  const checks = edited ?? baseline;
  const dirty = !!sharing && !sameChecks(checks, sharing.rules);

  const toggle = (audience: Audience, field: string) => {
    setSaved(false);
    const list = checks[audience];
    setEdited({ ...checks, [audience]: list.includes(field) ? list.filter((f) => f !== field) : [...list, field] });
  };

  const save = async () => {
    const ok = await saveRules(checks);
    setSaved(ok);
    return ok;
  };

  // The first share is never empty: save the rules shown before anything becomes visible.
  // False when that save failed, and then nothing else is changed.
  const ensureRules = async () => !unsaved || (await save());

  const onDefault = async (v: Visibility) => {
    if (v !== "private" && !(await ensureRules())) return;
    await setDefaultVisibility(v);
  };

  const ids = items.map((g) => g.id);
  const counts: Record<Visibility, number> = { private: 0, friends: 0, public: 0 };
  for (const g of items) {
    const v = g.visibility;
    counts[v === "friends" || v === "public" ? v : "private"]++;
  }
  const n = items.length;
  const noun = n === 1 ? "item" : "items";

  const bulk = async (v: Visibility) => {
    setConfirm(null);
    if (!c || !actions) return;
    if (v !== "private" && !(await ensureRules())) return;
    await actions.setVisibility(ids, v, () => store.setVisibility(c, ids, v));
  };

  return (
    <Modal label="Sharing" onClose={onClose} width={520}>
      <h2 className="m-0 mb-4 text-[17px] font-semibold tracking-[-.01em]">Sharing: {LIBRARIES.find((l) => l.key === collection)?.label ?? collection}</h2>
      {error && <div className={errorBox + " mb-4"}>{error}</div>}
      {!loaded ? (
        !error && <div className="text-sm text-dim">Loading sharing…</div>
      ) : (
        <>
          <div className="mb-5 text-[12.5px] text-dim">
            {profile.isPublic ? (
              "Your profile is public."
            ) : (
              <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-wd bg-card px-[14px] py-3 text-muted">
                <span className="min-w-0 flex-1">Your profile is private: only friends see your shared items, even ones marked Public.</span>
                <button type="button" onClick={() => openSettings("profile")} className={secondaryButton + " px-3 py-1.5 text-[12.5px]"}>
                  Open Settings
                </button>
              </div>
            )}
          </div>

          <div className="mb-5">
            <Eyebrow>New items</Eyebrow>
            <VisibilityPicker
              value={sharing.defaultVisibility}
              onChange={(v) => void onDefault(v)}
              hint="Applies to items you add from now on, here and from the MCP."
            />
          </div>

          <div className="mb-5">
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
            {unsaved && <div className="mt-2 text-[11.5px] text-dim">Suggested. Not saved yet: friends and visitors see only the title until you save.</div>}
            <div className="mt-2.5 flex items-center gap-3">
              <button type="button" onClick={() => void save()} disabled={!dirty && !unsaved} className={accentButton + " px-4 py-2 text-[13px] disabled:cursor-not-allowed disabled:opacity-45"}>
                Save
              </button>
              {saved && !dirty && !unsaved && (
                <span role="status" className="text-xs text-dim">
                  Saved.
                </span>
              )}
            </div>
          </div>

          {c && (
            <div className="mb-5">
              <Eyebrow>Your card</Eyebrow>
              <CardEditor store={store} c={c} cfg={cfg} items={items} fields={fields} rulesFriends={sharing.rules.friends} />
            </div>
          )}

          <div className="mb-1">
            <Eyebrow>All items</Eyebrow>
            <div className="mb-2 text-[12.5px] text-muted">
              {n} {noun}: {counts.private} only me · {counts.friends} friends · {counts.public} public
            </div>
            <div className="flex flex-wrap gap-2">
              {VISIBILITIES.map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={!actions || n === 0}
                  onClick={() => setConfirm(v)}
                  className={secondaryButton + " px-3.5 py-1.5 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-45"}
                >
                  Make all {SHARING_VISIBILITY_LABELS[v]}
                </button>
              ))}
            </div>
            {confirm && (
              <div role="alert" className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-xl border border-wd bg-card px-[14px] py-3 text-[13px]">
                <span className="min-w-0 flex-1">
                  {confirm === "private" ? `Make all ${n} ${noun} private?` : `Make all ${n} ${noun} visible to ${SHARING_VISIBILITY_LABELS[confirm]}?`}
                </span>
                <button type="button" onClick={() => void bulk(confirm)} className={accentButton + " px-3.5 py-1.5 text-[12.5px]"}>
                  Confirm
                </button>
                <button type="button" onClick={() => setConfirm(null)} className={secondaryButton + " px-3.5 py-1.5 text-[12.5px]"}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        </>
      )}
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={onClose} className={secondaryButton + " px-4 py-2 text-[13px]"}>
          Close
        </button>
      </div>
    </Modal>
  );
}
