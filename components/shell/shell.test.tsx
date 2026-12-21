// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({}), errorMessage: (e: { message?: string }) => e?.message ?? "err" }));

const { ShellProvider, useShell, libraryFromPath } = await import("./ShellProvider");
const { LibraryPicker } = await import("@/components/home/LibraryPicker");

function Opener() {
  const { openSettings } = useShell();
  return (
    <>
      <button onClick={() => openSettings()}>open-settings</button>
      <button onClick={() => openSettings("profile")}>open-profile</button>
    </>
  );
}

function ReturnProbe() {
  const { settingsReturn } = useShell();
  return <span data-testid="ret">{settingsReturn.href + "|" + settingsReturn.label}</span>;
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

  // Profile and Settings open no library, but they aren't home: the brand must still go home.
  it.each(["/u/", "/settings/"])("goes home from %s", (from) => {
    pathname = from;
    render(
      <ShellProvider>
        <HomeLink />
      </ShellProvider>,
    );
    fireEvent.click(screen.getByText("home"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(router.push).toHaveBeenCalledWith("/");
  });

  it("does nothing when already home", () => {
    render(
      <ShellProvider>
        <HomeLink />
      </ShellProvider>,
    );
    fireEvent.click(screen.getByText("home"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(router.push).not.toHaveBeenCalled();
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

describe("settings navigation", () => {
  it("opens /settings/ as a plain route change, with no wipe", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-settings"));
    expect(router.push).toHaveBeenCalledWith("/settings/");
    expect(document.querySelector<HTMLElement>('[style*="z-wipe"]')!.style.pointerEvents).toBe("none");
  });

  it("opens a section with a hash", () => {
    renderPicker();
    fireEvent.click(screen.getByText("open-profile"));
    expect(router.push).toHaveBeenCalledWith("/settings/#profile");
  });

  it("links the header chip to /settings/", () => {
    renderPicker();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toMatch(/^\/settings\/?$/); // next.config adds the slash
  });

  it("returns to the last route that wasn't Settings", () => {
    const tree = () => (
      <ShellProvider>
        <ReturnProbe />
      </ShellProvider>
    );
    pathname = "/games/";
    const { rerender } = render(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/games/|Games");
    pathname = "/settings/";
    rerender(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/games/|Games");
    pathname = "/u/";
    window.history.replaceState(null, "", "/u/?h=bob");
    rerender(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/u/?h=bob|profile");
    pathname = "/settings/";
    rerender(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/u/?h=bob|profile");
    window.history.replaceState(null, "", "/");
  });

  it("treats paths without the trailing slash the same", () => {
    const tree = () => (
      <ShellProvider>
        <ReturnProbe />
      </ShellProvider>
    );
    pathname = "/u";
    window.history.replaceState(null, "", "/u?h=bob");
    const { rerender } = render(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/u/?h=bob|profile");
    pathname = "/settings";
    rerender(tree());
    expect(screen.getByTestId("ret").textContent).toBe("/u/?h=bob|profile");
    window.history.replaceState(null, "", "/");
  });

  it("falls back to the libraries when there was no previous page", () => {
    pathname = "/settings/";
    render(
      <ShellProvider>
        <ReturnProbe />
      </ShellProvider>,
    );
    expect(screen.getByTestId("ret").textContent).toBe("/|libraries");
  });
});

describe("libraryFromPath", () => {
  it.each([
    ["/", null], ["/games/", "games"], ["/trips/", "trips"], ["/dev/", null], [null, null],
  ])("%s → %s", (p, k) => expect(libraryFromPath(p)).toBe(k));
});
