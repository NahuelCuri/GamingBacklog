// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_UID } from "@/config/libraries";
import { memorySharingStore } from "@/lib/sharing/store";

// ---- mocks: router, auth and supabase (as in shell.test.tsx)
const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/settings/" }));

const auth = {
  status: "signedIn" as const,
  user: { id: "someone", email: "me@example.com" } as { id: string; email: string } | null,
  submit: vi.fn(),
  signOut: vi.fn(),
};
vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));

const rpc = vi.fn(async () => ({ data: { total_bytes: 1024 * 1024, users: [{ user_id: ADMIN_UID, email: "admin@x", bytes: 1024 }] }, error: null }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc }), errorMessage: (e: { message?: string }) => e?.message ?? "err" }));

const { ShellProvider } = await import("@/components/shell/ShellProvider");
const { SettingsPage } = await import("./SettingsPage");

const renderPage = (withSharing = true) =>
  render(
    <ShellProvider>
      <SettingsPage sharing={withSharing ? memorySharingStore() : null} />
    </ShellProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  auth.user = { id: "someone", email: "me@example.com" };
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const navLinks = () => within(screen.getAllByRole("navigation", { name: "Settings sections" })[0]).getAllByRole("link").map((a) => a.textContent);

describe("settings page", () => {
  it("shows the sections and a nav link for each", async () => {
    renderPage();
    await act(async () => {});
    expect(headings()).toEqual(["Account", "Profile", "Friends", "Sharing", "Appearance", "Libraries"]);
    expect(navLinks()).toEqual(["Account", "Profile", "Friends", "Sharing", "Appearance", "Libraries"]);
    expect(screen.getAllByText("me@example.com").length).toBeGreaterThan(0);
  });

  it("hides Profile, Friends and Sharing without a sharing store", () => {
    renderPage(false);
    expect(headings()).toEqual(["Account", "Appearance", "Libraries"]);
    expect(navLinks()).toEqual(["Account", "Appearance", "Libraries"]);
  });

  it("toggles libraries, persists them, and keeps at least one", () => {
    renderPage(false);
    for (const name of ["Books", "Movies", "Expenses", "Trips"]) {
      fireEvent.click(screen.getByRole("switch", { name: new RegExp("^" + name) }));
    }
    expect(JSON.parse(localStorage.getItem("backlog:libs:someone")!)).toEqual(["games"]);
    expect(screen.getByText("At least one library must stay visible.")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: /^Games/ }));
    expect(JSON.parse(localStorage.getItem("backlog:libs:someone")!)).toEqual(["games"]);
  });

  it("switches theme using the shared key", () => {
    renderPage(false);
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(localStorage.getItem("backlog:theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows a theme change made in another tab", () => {
    renderPage(false);
    expect(screen.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed")).toBe("true");
    act(() => {
      localStorage.setItem("backlog:theme", "light");
      window.dispatchEvent(new StorageEvent("storage", { key: "backlog:theme", newValue: "light" }));
    });
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows Administration and storage usage only to the admin", async () => {
    renderPage(false);
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: "Administration" })).toBeNull();
    cleanup();

    auth.user = { id: ADMIN_UID, email: "admin@x" };
    renderPage(false);
    await act(async () => {});
    expect(rpc).toHaveBeenCalledWith("admin_usage");
    expect(screen.getByRole("heading", { name: "Administration" })).toBeTruthy();
    expect(screen.getByText("1.0 MB")).toBeTruthy();
  });

  it("links back to the page the user came from", () => {
    renderPage(false);
    const back = screen.getByRole("link", { name: /Back to/ });
    expect(back.textContent).toBe("← Back to libraries");
    expect(back.getAttribute("href")).toBe("/");
  });

  it("scrolls to the section in the URL hash once rendered", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState(null, "", "/settings/#libraries");
    renderPage(false);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("libraries"));
    expect(within(screen.getAllByRole("navigation", { name: "Settings sections" })[0]).getByRole("link", { name: "Libraries" }).getAttribute("aria-current")).toBe("true");
    window.history.replaceState(null, "", "/");
  });

  it("signs out", () => {
    renderPage(false);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});
