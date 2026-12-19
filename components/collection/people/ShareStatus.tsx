"use client";

// What friends and visitors actually see in this library, with a one-click fix when it's nothing,
// and "Change all" for the whole library. See docs/SHARING_PLAN.md, S9b.
import { useState } from "react";
import { useShell } from "@/components/shell/ShellProvider";
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import { suggestedRules } from "@/lib/sharing/rules";
import { SHARING_VISIBILITY_LABELS, type SharedCollection, type SharingStore, type Visibility } from "@/lib/sharing/store";
import type { LibrarySharingApi } from "@/lib/sharing/useSharing";
import { useCollectionCtx } from "../CollectionContext";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const line = "m-0 text-[13px] text-muted";
const linkButton = "cursor-pointer border-0 bg-transparent p-0 text-[13px] text-accent hover:underline";
const confirmBox = "flex flex-wrap items-center gap-2.5 rounded-xl border border-wd bg-card px-[14px] py-3 text-[13px]";
const VISIBILITIES: Visibility[] = ["private", "friends", "public"];

export function ShareStatus({ store, c, lib }: { store: SharingStore; c: SharedCollection; lib: LibrarySharingApi }) {
  const { cfg, items, actions } = useCollectionCtx();
  const { openSettings } = useShell();
  const [shareConfirm, setShareConfirm] = useState(false);
  const [confirm, setConfirm] = useState<Visibility | null>(null);

  const { fields, sharing, profile, unsaved, error } = lib;
  if (!fields || !sharing || !profile) return error ? <div className={errorBox}>{error}</div> : null;

  const ids = items.map((g) => g.id);
  const counts: Record<Visibility, number> = { private: 0, friends: 0, public: 0 };
  for (const g of items) {
    const v = g.visibility;
    counts[v === "friends" || v === "public" ? v : "private"]++;
  }
  const m = items.length;
  const friendsSee = counts.friends + counts.public;
  const visitorsSee = counts.public;
  const noun = m === 1 ? cfg.noun : cfg.nounPlural;

  const bulk = async (v: Visibility) => {
    setConfirm(null);
    setShareConfirm(false);
    if (!actions) return;
    if (v !== "private" && unsaved && !(await lib.saveRules(suggestedRules(fields)))) return;
    await actions.setVisibility(ids, v, () => store.setVisibility(c, ids, v));
  };

  if (m === 0) {
    return (
      <div className="flex flex-col gap-2">
        {error && <div className={errorBox}>{error}</div>}
        <p className={line}>Nothing in this library yet.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <div className={errorBox}>{error}</div>}
      {friendsSee > 0 ? (
        <p className={line}>
          Friends see {friendsSee} of your {m} {noun}.
        </p>
      ) : (
        <>
          <p className={line}>
            Friends see none of your {m} {noun}: all are Only me.
          </p>
          {shareConfirm ? (
            <div role="alert" className={confirmBox}>
              <span className="min-w-0 flex-1">
                Make all {m} {noun} visible to Friends?
              </span>
              <button type="button" onClick={() => void bulk("friends")} className={accentButton + " px-3.5 py-1.5 text-[12.5px]"}>
                Confirm
              </button>
              <button type="button" onClick={() => setShareConfirm(false)} className={secondaryButton + " px-3.5 py-1.5 text-[12.5px]"}>
                Cancel
              </button>
            </div>
          ) : (
            <div>
              <button
                type="button"
                disabled={!actions}
                onClick={() => {
                  setConfirm(null);
                  setShareConfirm(true);
                }}
                className={accentButton + " px-3.5 py-1.5 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-45"}
              >
                Share with friends
              </button>
            </div>
          )}
        </>
      )}
      {unsaved && friendsSee > 0 && (
        <p className={line}>
          They see only titles: nothing else is chosen yet.{" "}
          <button type="button" onClick={() => openSettings("sharing")} className={linkButton}>
            Choose what they see
          </button>
        </p>
      )}
      {profile.isPublic ? (
        <p className={line}>
          Visitors see {visitorsSee} of your {m} {noun}.
        </p>
      ) : (
        <p className={line}>
          Your profile is private, so visitors see nothing.{" "}
          <button type="button" onClick={() => openSettings("profile")} className={linkButton}>
            Profile settings
          </button>
        </p>
      )}

      <details className="mt-1">
        <summary className="cursor-pointer text-[13px] text-muted">
          Change all {m} {noun}
        </summary>
        <div className="mt-2.5">
          <div className="mb-2 text-[12.5px] text-muted">
            {m} {noun}: {counts.private} only me · {counts.friends} friends · {counts.public} public
          </div>
          <div className="flex flex-wrap gap-2">
            {VISIBILITIES.map((v) => (
              <button
                key={v}
                type="button"
                disabled={!actions}
                onClick={() => {
                  setShareConfirm(false);
                  setConfirm(v);
                }}
                className={secondaryButton + " px-3.5 py-1.5 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-45"}
              >
                Make all {SHARING_VISIBILITY_LABELS[v]}
              </button>
            ))}
          </div>
          {confirm && (
            <div role="alert" className={confirmBox + " mt-2.5"}>
              <span className="min-w-0 flex-1">
                {confirm === "private" ? `Make all ${m} ${noun} private?` : `Make all ${m} ${noun} visible to ${SHARING_VISIBILITY_LABELS[confirm]}?`}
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
      </details>
    </div>
  );
}
