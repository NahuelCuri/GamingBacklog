// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memorySharingStore, type MemorySharingState } from "@/lib/sharing/store";

const shell = vi.hoisted(() => ({ settingsReturn: { href: "/GamingBacklog/games/", label: "Games" } }));
vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => shell }));

const { SharingSection } = await import("./SharingSection");

beforeEach(() => {
  shell.settingsReturn = { href: "/GamingBacklog/games/", label: "Games" };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

const fields: MemorySharingState["fields"] = {
  games: [
    { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
    { field: "hours", key: "hours", locked: false, defaultFriends: true, defaultPublic: false },
  ],
  books: [
    { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "pages", key: "pages", locked: false, defaultFriends: true, defaultPublic: false },
  ],
  movies: [],
};

const setup = (init: Partial<MemorySharingState> = {}) => {
  const store = memorySharingStore({ fields, ...init });
  render(<SharingSection store={store} />);
  return store;
};

const box = (field: RegExp, audience: "Friends" | "Public") => screen.getByLabelText<HTMLInputElement>(new RegExp(`^${field.source}.*\\(${audience}\\)$`));
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("SharingSection", () => {
  it("starts on the library in settingsReturn, else Games", async () => {
    shell.settingsReturn = { href: "/GamingBacklog/books/", label: "Books" };
    setup();
    await screen.findByText("Always shown: Title");
    expect(pressed("Books")).toBe("true");
    expect(pressed("Games")).toBe("false");
    box(/Pages/, "Friends");
    cleanup();

    shell.settingsReturn = { href: "/", label: "libraries" };
    setup();
    await screen.findByText("Always shown: Title");
    expect(pressed("Games")).toBe("true");
  });

  it("loads the rules of the library picked in the switch", async () => {
    const store = setup({ rules: { games: { friends: ["score"], public: [] }, books: { friends: [], public: ["pages"] }, movies: { friends: [], public: [] } } });
    await screen.findByText("Always shown: Title");
    expect(box(/Score/, "Friends").checked).toBe(true);
    expect(box(/Hours/, "Friends").checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Books" }));
    await waitFor(() => expect(box(/Pages/, "Public").checked).toBe(true));
    expect(box(/Pages/, "Friends").checked).toBe(false);
    expect(screen.queryByLabelText(/^Score/)).toBeNull();
    expect(store.state.rules.games.friends).toEqual(["score"]);
  });

  it("shows the suggestions while unsaved, and the first toggle saves them plus the change", async () => {
    const store = setup();
    await screen.findByText(/Suggested, not saved yet/);
    expect(box(/Score/, "Friends").checked).toBe(true);
    expect(box(/Hours/, "Public").checked).toBe(false);

    fireEvent.click(box(/Hours/, "Public"));
    await screen.findByRole("status");
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public.slice().sort()).toEqual(["hours", "score"]);
    expect(screen.queryByText(/Suggested, not saved yet/)).toBeNull();
  });

  it("Use these saves the suggestions as they are", async () => {
    const store = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Use these" }));
    await screen.findByRole("status");
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
    expect(screen.queryByText(/Suggested, not saved yet/)).toBeNull();
  });

  it("saves just the toggled box when rules are saved", async () => {
    const store = setup({ rules: { games: { friends: ["score"], public: ["score"] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } } });
    await screen.findByText("Always shown: Title");
    expect(screen.queryByText(/Suggested, not saved yet/)).toBeNull();
    fireEvent.click(box(/Score/, "Public"));
    await screen.findByRole("status");
    expect(store.state.rules.games.friends).toEqual(["score"]);
    expect(store.state.rules.games.public).toEqual([]);
  });

  it("keeps both of two quick toggles, before the first save is back", async () => {
    const store = setup({ rules: { games: { friends: ["score"], public: [] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } } });
    await screen.findByText("Always shown: Title");
    fireEvent.click(box(/Hours/, "Friends"));
    expect(box(/Hours/, "Friends").checked).toBe(true);
    fireEvent.click(box(/Score/, "Public"));
    await screen.findByRole("status");
    expect([...store.state.rules.games.friends].sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("unticking the last box leaves everything unticked, not the suggestions", async () => {
    const store = setup({ rules: { games: { friends: ["score"], public: [] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } } });
    await screen.findByText("Always shown: Title");
    fireEvent.click(box(/Score/, "Friends"));
    await screen.findByRole("status");
    expect(store.state.rules.games.friends).toEqual([]);
    expect(box(/Score/, "Friends").checked).toBe(false);
    expect(box(/Hours/, "Friends").checked).toBe(false);
    expect(screen.queryByText(/Suggested, not saved yet/)).toBeNull();
  });

  it("saves the suggested rules before the first default visibility", async () => {
    const store = setup();
    await screen.findByText(/Suggested, not saved yet/);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name: "Friends" }));
    await waitFor(() => expect(store.state.settings.games).toBe("friends"));
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("sets Only me without saving rules", async () => {
    const store = setup();
    await screen.findByText(/Suggested, not saved yet/);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name: "Only me" }));
    await waitFor(() => expect(store.state.settings.games).toBe("private"));
    expect(store.state.rules.games.friends).toEqual([]);
  });

  it("shows the private-profile note with a link to Profile settings, and not for a public profile", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Profile settings" }));
    expect(window.location.hash).toBe("#profile");
    cleanup();
    setup({ profile: { userId: "me", handle: "me_user", displayName: null, isPublic: true } });
    await screen.findByText("Always shown: Title");
    expect(screen.queryByRole("button", { name: "Profile settings" })).toBeNull();
  });
});
