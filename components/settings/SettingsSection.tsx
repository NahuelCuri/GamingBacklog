import type { ReactNode } from "react";

export type SettingsKey = "account" | "profile" | "friends" | "sharing" | "appearance" | "libraries" | "admin";

export const SETTINGS_SECTIONS: { key: SettingsKey; label: string }[] = [
  { key: "account", label: "Account" },
  { key: "profile", label: "Profile" },
  { key: "friends", label: "Friends" },
  { key: "sharing", label: "Sharing" },
  { key: "appearance", label: "Appearance" },
  { key: "libraries", label: "Libraries" },
  { key: "admin", label: "Administration" },
];

export function SettingsSection({ id, title, description, children }: { id: SettingsKey; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={"settings-" + id} className="mb-9 scroll-mt-6">
      <h2 id={"settings-" + id} className="m-0 mb-[3px] text-[15px] font-bold tracking-[-.01em]">
        {title}
      </h2>
      {description && <p className="mt-0 mb-4 text-[12.5px] text-muted">{description}</p>}
      {!description && <div className="mb-4" />}
      {children}
    </section>
  );
}
