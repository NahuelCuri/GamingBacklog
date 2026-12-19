"use client";

import { useState } from "react";
import { Eyebrow, Switch } from "@/components/ui/Modal";
import { textInput } from "@/components/ui/Pills";
import { withBase } from "@/lib/paths";
import { useProfile } from "@/lib/sharing/useSharing";
import { normalizeHandle, type SharingStore } from "@/lib/sharing/store";

const row = "flex items-center gap-[13px] rounded-xl border border-wd bg-card px-[14px] py-3";
const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";

export function ProfileSection({ store }: { store: SharingStore }) {
  const { profile, error, save } = useProfile(store);
  // What was typed, until it is saved (null shows the saved value).
  const [handleDraft, setHandleDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [handleMsg, setHandleMsg] = useState<string | null>(null);

  const commitHandle = async () => {
    if (!profile || handleDraft === null) return;
    if (normalizeHandle(handleDraft) === profile.handle) {
      setHandleDraft(null);
      setHandleMsg(null);
      return;
    }
    const result = await save({ handle: handleDraft });
    if (result === "ok") {
      setHandleDraft(null);
      setHandleMsg(null);
    } else if (result === "invalid") setHandleMsg("Use 3–20 lowercase letters, numbers or _.");
    else if (result === "taken") setHandleMsg("That handle is taken.");
  };

  const commitName = async () => {
    if (!profile || nameDraft === null) return;
    const next = nameDraft.trim() || null;
    if (next === profile.displayName) {
      setNameDraft(null);
      return;
    }
    const result = await save({ displayName: next });
    if (result === "ok") setNameDraft(null);
  };

  const onEnter = (commit: () => Promise<void>) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void commit();
  };

  return (
    <div className="mb-5">
      <Eyebrow>Profile</Eyebrow>
      {!profile ? (
        error ? (
          <div className={errorBox}>{error}</div>
        ) : (
          <div className={row + " text-dim"}>Loading profile…</div>
        )
      ) : (
        <div className="flex flex-col gap-[9px]">
          <div className={row + " flex-col items-stretch gap-1.5"}>
            <label className="text-[11.5px] text-muted" htmlFor="profile-handle">
              Handle
            </label>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-sm text-dim">@</span>
              <input
                id="profile-handle"
                aria-label="Handle"
                className={textInput}
                value={handleDraft ?? profile.handle}
                onChange={(e) => setHandleDraft(e.target.value)}
                onBlur={() => void commitHandle()}
                onKeyDown={onEnter(commitHandle)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={40}
              />
            </div>
            {handleMsg ? (
              <div className="text-[11.5px] text-neg">{handleMsg}</div>
            ) : (
              <div className="text-[11.5px] text-dim">3–20 lowercase letters, numbers or _</div>
            )}
            <a href={withBase("/u/?h=" + profile.handle)} className="text-[11.5px] text-accent hover:underline">
              View profile
            </a>
          </div>
          <div className={row + " flex-col items-stretch gap-1.5"}>
            <label className="text-[11.5px] text-muted" htmlFor="profile-name">
              Display name
            </label>
            <input
              id="profile-name"
              aria-label="Display name"
              className={textInput}
              placeholder="Optional"
              maxLength={50}
              value={nameDraft ?? profile.displayName ?? ""}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={onEnter(commitName)}
            />
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={profile.isPublic}
            onClick={() => void save({ isPublic: !profile.isPublic })}
            className={row + " cursor-pointer text-left"}
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Public profile</div>
              <div className="text-[11.5px] text-muted">
                Anyone can see your profile and the items you mark public. Friends always see what you share with friends.
              </div>
            </div>
            <Switch on={profile.isPublic} />
          </button>
        </div>
      )}
      {error && profile && <div className={errorBox + " mt-[9px]"}>{error}</div>}
    </div>
  );
}
