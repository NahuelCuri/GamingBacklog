// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_UID } from "@/config/libraries";

// ---- mocks: router, auth and supabase
const router = { push: vi.fn(), replace: vi.fn() };
let pathname = "/";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));

const auth = {
  status: "signedIn" as const,
  user: { id: "someone", email: "me@example.com" } as { id: string; email: string } | null,
  submit: vi.fn(),
  signOut: vi.fn(),
};
vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));

const rpc = vi.fn(async () => ({ data: { total_bytes: 1024 * 1024, users: [{ user_id: ADMIN_UID, email: "admin@x", bytes: 1024 }] }, error: null }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc }), errorMessage: (e: { message?: string }) => e?.message ?? "err" }));

const { ShellProvider, useShell, libraryFromPath } = await import("./ShellProvider");
const { LibraryPicker } = await import("@/components/home/LibraryPicker");

function Opener() {
  const { openSettings } = useShell();
  return <button onClick={openSettings}>open-settings</button>;
}

function HomeLink() {
  const { navigate } = useShell();
  return <button onClick={() => navigate(null)}>home</button>;
}

const renderPicker = () =>
  render(
    <ShellProvider>
      <LibraryPicker />
      <Opener />
    </ShellProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  pathname = "/";
  auth.user = { id: "someone", email: "me@example.com" };
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** Library tiles in grid order (the library opened last comes first). */
const cardNames = () => screen.getAllByRole("button", { name: /^Open / }).map((b) => b.getAttribute("aria-label")!.replace(/^Open /, ""));

describe("library picker", () => {
  it("shows every library, trips included, to every user", () => {
    renderPicker();
    expect(cardNames()).toEqual([
      expect.stringMatching(/^Games/), expect.stringMatching(/^Books/),
      expect.stringMatching(/^Movies/), expect.stringMatching(/^Expenses/), expect.stringMatching(/^Trips/),
    ]);
  });

  it("puts the library opened last first, with the numbers it saved on this device", () => {
    localStorage.setItem(
      "bl_home:someone",
      JSON.stringify({ last: "movies", libs: { movies: { metrics: [{ value: "87", label: "titles" }], at: 1 } } }),
    );
    renderPicker();
    expect(cardNames()[0]).toBe("Movies");
    const movies = screen.getByRole("button", { name: "Open Movies" });
    expect(within(movies).getByText("Continue")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1000); // numbers count up
    });
    expect(movies.textContent).toContain("87");
    expect(movies.textContent).toContain("titles");
  });

  it("navigates behind the wipe: cover, push, reveal", () => {
    renderPicker();
    fireEvent.click(screen.getByRole("button", { name: "Open Books" }));
    expect(router.push).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(430);
    });
    expect(router.push).toHaveBeenCalledWith("/books/");
  });

  it("keeps the cover up until the new page is actually there", () => {
    const { rerender } = renderPicker();
    const overlay = () => document.querySelector<HTMLElement>('[style*="z-wipe"]')!;
    fireEvent.click(screen.getByRole("button", { name: "Open Books" }));
    act(() => {
      vi.advanceTimersByTime(430);
    });
    expect(router.push).toHaveBeenCalledWith("/books/");
    // The route hasn't changed yet (slow page): the old one must stay hidden.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(overlay().style.pointerEvents).toBe("auto");
    pathname = "/books/";
    rerender(
      <ShellProvider>
        <LibraryPicker />
        <Opener />
      </ShellProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(430);
    });
    expect(overlay().style.pointerEvents).toBe("none");
  });

  it("lifts the going-home cover as soon as the route arrives, not before", () => {
    pathname = "/games/";
    const tree = () => (
      <ShellProvider>
        <HomeLink />
      </ShellProvider>
    );
    const { rerender } = render(tree());
    const overlay = () => document.querySelector<HTMLElement>('[style*="z-wipe"]')!;
    fireEvent.click(screen.getByText("home"));
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(router.push).toHaveBeenCalledWith("/");
    expect(overlay().style.pointerEvents).toBe("auto");
    pathname = "/movies/"; // some other route: not the target
    rerender(tree());
    expect(overlay().style.pointerEvents).toBe("auto");
    pathname = "/";
    rerender(tree());
    expect(overlay().style.pointerEvents).toBe("none"); // revealed
  });

  it("goes home from a library after its colour covers the page, and remembers it for the big tile", () => {
    pathname = "/games/";
    render(
      <ShellProvider>
        <HomeLink />
      </ShellProvider>,
    );
    fireEvent.click(screen.getByText("home"));
    expect(router.push).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(router.push).toHaveBeenCalledWith("/");
    expect(JSON.parse(localStorage.getItem("bl_home:someone")!).last).toBe("games");
  });

  it("opens the only visible library right after sign-in", () => {
    // Saved before Wines was removed: the stale key is ignored.
    localStorage.setItem("backlog:libs:someone", '["wines","movies"]');
    localStorage.setItem("backlog:libsSeen:someone", '["games","books","wines","movies","expenses","trips","trips:open"]');
    renderPicker();
    expect(router.replace).toHaveBeenCalledWith("/movies/");
  });
});

describe("per-user libraries", () => {
  it("loads each user's own libraries when the signed-in user changes", () => {
    localStorage.setItem("backlog:libs:other", '["books","movies"]');
    localStorage.setItem("backlog:libsSeen:other", '["games","books","movies","expenses","trips","trips:open"]');
    const tree = () => (
      <ShellProvider>
        <LibraryPicker />
      </ShellProvider>
    );
    const { rerender } = render(tree());
    expect(cardNames()).toHaveLength(5);
    auth.user = { id: "other", email: "o@example.com" };
    rerender(tree());
    expect(cardNames()).toEqual([expect.stringMatching(/^Books/), expect.stringMatching(/^Movies/)]);
    auth.user = { id: "someone", email: "me@example.com" };
    rerender(tree());
    expect(cardNames()).toHaveLength(5);
  });
});

describe("theme", () => {
  const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

  it("shows the theme saved on this device", () => {
    localStorage.setItem("backlog:theme", "light");
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    expect(pressed("Light")).toBe("true");
    expect(pressed("Dark")).toBe("false");
  });

  it("follows a change made in another tab", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    expect(pressed("Dark")).toBe("true");
    act(() => {
      localStorage.setItem("backlog:theme", "light");
      window.dispatchEvent(new StorageEvent("storage", { key: "backlog:theme", newValue: "light" }));
    });
    expect(pressed("Light")).toBe("true");
  });

  it("shows a theme picked in Settings", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(pressed("Light")).toBe("true");
  });
});

describe("settings", () => {
  it("toggles libraries, persists them with the legacy key, and keeps at least one", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    for (const name of ["Books", "Movies", "Expenses", "Trips"]) {
      fireEvent.click(within(dialog).getByRole("switch", { name: new RegExp("^" + name) }));
    }
    expect(JSON.parse(localStorage.getItem("backlog:libs:someone")!)).toEqual(["games"]);
    expect(within(dialog).getByText("At least one library must stay visible.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("switch", { name: /^Games/ }));
    expect(JSON.parse(localStorage.getItem("backlog:libs:someone")!)).toEqual(["games"]);
    expect(cardNames()).toEqual([expect.stringMatching(/^Games/)]);
  });

  it("switches theme using the shared legacy key", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(localStorage.getItem("backlog:theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("closes on Escape", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows storage usage only to the admin", async () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    expect(screen.queryByText("Administration")).toBeNull();
    cleanup();

    auth.user = { id: ADMIN_UID, email: "admin@x" };
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    await act(async () => {});
    expect(rpc).toHaveBeenCalledWith("admin_usage");
    expect(screen.getByText("Administration")).toBeTruthy();
    expect(screen.getByText("1.0 MB")).toBeTruthy();
  });
});

describe("libraryFromPath", () => {
  it.each([
    ["/", null], ["/games/", "games"], ["/trips/", "trips"], ["/dev/", null], [null, null],
  ])("%s → %s", (p, k) => expect(libraryFromPath(p)).toBe(k));
});
