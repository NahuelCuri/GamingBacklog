"use client";

import { secondaryButton } from "@/components/ui/Pills";
import { useAuth } from "@/lib/auth";

export function AccountSection() {
  const { user, signOut } = useAuth();
  return (
    <div className="flex items-center gap-[13px] rounded-xl border border-wd bg-card px-[14px] py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[11.5px] text-muted">Email</div>
        <div className="truncate font-mono text-[12.5px]">{user?.email}</div>
      </div>
      <button type="button" onClick={signOut} className={secondaryButton + " shrink-0 px-3 py-1.5 text-xs"}>
        Sign out
      </button>
    </div>
  );
}
