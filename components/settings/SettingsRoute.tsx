"use client";

// /settings/: signed-in users only.
import { AuthGate } from "@/components/auth/AuthGate";
import { TopBar } from "@/components/shell/TopBar";
import { useSharingStore } from "@/lib/sharing/useSharing";
import { SettingsPage } from "./SettingsPage";

export function SettingsRoute() {
  const sharing = useSharingStore();
  return (
    <AuthGate>
      <div className="min-h-dvh">
        <TopBar kicker="// settings" />
        <SettingsPage sharing={sharing} />
      </div>
    </AuthGate>
  );
}
