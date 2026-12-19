"use client";

import { useShell } from "@/components/shell/ShellProvider";
import { Eyebrow, Modal } from "@/components/ui/Modal";
import { accentButton } from "@/components/ui/Pills";
import { isAdmin } from "@/config/libraries";
import { useAuth } from "@/lib/auth";
import { useSharingStore } from "@/lib/sharing/useSharing";
import { AdminUsagePanel } from "./AdminUsagePanel";
import { AppearanceSection } from "./AppearanceSection";
import { FriendsSection } from "./FriendsSection";
import { LibrariesSection } from "./LibrariesSection";
import { ProfileSection } from "./ProfileSection";

export function SettingsModal() {
  const { closeSettings } = useShell();
  const { user } = useAuth();
  const sharing = useSharingStore();

  return (
    <Modal onClose={closeSettings} label="Settings">
      <div className="mb-1 flex items-baseline gap-[9px]">
        <span className="text-lg font-bold tracking-[-.02em]">Settings</span>
        <span className="max-w-[220px] truncate font-mono text-[11px] text-dim">{"// " + (user?.email ?? "")}</span>
      </div>
      <div className="mb-[18px] text-[12.5px] text-muted">Personalize your home screen.</div>

      <Eyebrow>Appearance</Eyebrow>
      <div className="mb-5">
        <AppearanceSection />
      </div>

      {sharing && (
        <>
          <div className="mb-5">
            <Eyebrow>Profile</Eyebrow>
            <ProfileSection store={sharing} />
          </div>
          <div className="mb-5">
            <Eyebrow>Friends</Eyebrow>
            <FriendsSection store={sharing} />
          </div>
        </>
      )}

      <Eyebrow>Libraries</Eyebrow>
      <LibrariesSection />

      {isAdmin(user?.id) && (
        <div className="mt-[22px] border-t border-wf pt-5">
          <div className="mb-[3px] flex items-center gap-[9px]">
            <span className="text-[15px] font-bold tracking-[-.01em]">Administration</span>
            <span className="rounded-[5px] bg-accent px-1.5 py-[2px] text-[9px] font-bold tracking-[.08em] text-on-accent uppercase">Admin</span>
          </div>
          <div className="mb-4 text-[12.5px] text-muted">Supabase database storage — total &amp; per user.</div>
          <AdminUsagePanel uid={user!.id} />
        </div>
      )}

      <div className="mt-[14px] flex justify-end">
        <button type="button" onClick={closeSettings} className={accentButton + " px-5 py-[9px] text-[13px] font-bold"}>
          Done
        </button>
      </div>
    </Modal>
  );
}
