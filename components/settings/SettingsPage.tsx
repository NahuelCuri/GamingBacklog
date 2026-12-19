"use client";

// /settings/: theme, profile, friends, libraries and (for the admin) storage usage. Everything saves as it changes.
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { useShell } from "@/components/shell/ShellProvider";
import { isAdmin } from "@/config/libraries";
import { useAuth } from "@/lib/auth";
import type { SharingStore } from "@/lib/sharing/store";
import { AccountSection } from "./AccountSection";
import { AdminUsagePanel } from "./AdminUsagePanel";
import { AppearanceSection } from "./AppearanceSection";
import { FriendsSection } from "./FriendsSection";
import { LibrariesSection } from "./LibrariesSection";
import { ProfileSection } from "./ProfileSection";
import { SettingsNav } from "./SettingsNav";
import { SharingSection } from "./SharingSection";
import { SETTINGS_SECTIONS, SettingsSection, type SettingsKey } from "./SettingsSection";

const rise = (i: number) => ({ "--i": i }) as CSSProperties;

const keyFromHash = (hash: string): SettingsKey | null => SETTINGS_SECTIONS.find((s) => s.key === hash.replace(/^#/, ""))?.key ?? null;

export function SettingsPage({ sharing }: { sharing: SharingStore | null }) {
  const { settingsReturn } = useShell();
  const { user } = useAuth();
  const admin = isAdmin(user?.id);
  const sections = SETTINGS_SECTIONS.filter((s) => (s.key === "profile" || s.key === "friends" || s.key === "sharing" ? !!sharing : s.key === "admin" ? admin : true));
  const [hashKey, setHashKey] = useState<SettingsKey | null>(() => (typeof location === "undefined" ? null : keyFromHash(location.hash)));
  const current = sections.find((s) => s.key === hashKey)?.key ?? sections[0].key;
  const keys = sections.map((s) => s.key).join(",");

  useEffect(() => {
    const onHash = () => setHashKey(keyFromHash(location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // The browser's own jump to #section runs before this page renders (it waits for AuthGate), so do it here.
  // Before the observer below, so its first report already sees the scrolled position.
  useEffect(() => {
    const key = keyFromHash(location.hash);
    if (key) document.getElementById(key)?.scrollIntoView?.();
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).at(-1);
        if (hit) setHashKey(keyFromHash(hit.target.id));
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    for (const key of keys.split(",")) {
      const el = document.getElementById(key);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [keys]);

  return (
    <main className="mx-auto max-w-[1080px] px-[22px] pb-16">
      <div className="mt-2 mb-7 md:mb-9">
        <Link href={settingsReturn.href} className="g-rise mb-2 inline-block font-mono text-[12px] text-dim hover:text-text" style={rise(0)}>
          ← Back to {settingsReturn.label}
        </Link>
        <h1 className="g-rise m-0 text-[34px] leading-none font-bold tracking-[-.035em] md:text-[46px]" style={rise(1)}>
          Settings
        </h1>
        <p className="g-rise mt-3 mb-0 font-mono text-[11px] text-dim" style={rise(2)}>
          {"// " + (user?.email ?? "") + " · Changes save as you make them."}
        </p>
      </div>

      <div className="md:flex md:gap-10">
        <SettingsNav sections={sections} current={current} />
        <div className="max-w-[640px] min-w-0 flex-1">
          <SettingsSection id="account" title="Account" description="The account you're signed in with.">
            <AccountSection />
          </SettingsSection>
          {sharing && (
            <SettingsSection id="profile" title="Profile" description="Your handle and display name, and whether anyone can open your profile.">
              <ProfileSection store={sharing} />
            </SettingsSection>
          )}
          {sharing && (
            <SettingsSection id="friends" title="Friends" description="Friends see what you share with them. Add someone by their handle.">
              <FriendsSection store={sharing} />
            </SettingsSection>
          )}
          {sharing && (
            <SettingsSection id="sharing" title="Sharing" description="What friends and visitors see in each library, and who new items are visible to.">
              <SharingSection store={sharing} />
            </SettingsSection>
          )}
          <SettingsSection id="appearance" title="Appearance" description="How the app looks on this device.">
            <AppearanceSection />
          </SettingsSection>
          <SettingsSection id="libraries" title="Libraries" description="Choose which libraries show on your home screen.">
            <LibrariesSection />
          </SettingsSection>
          {admin && user && (
            <SettingsSection id="admin" title="Administration" description="Supabase database storage, total and per user.">
              <AdminUsagePanel uid={user.id} />
            </SettingsSection>
          )}
        </div>
      </div>
    </main>
  );
}
