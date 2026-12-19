// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memorySharingStore, type MemorySharingState } from "@/lib/sharing/store";
import { usd } from "@/lib/spending";
import { CollectionContext } from "../CollectionContext";

const openSettings = vi.fn();
vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => ({ libs: ["games"], navigate: vi.fn(), openSettings }) }));

const { LibrarySharingDialog } = await import("./LibrarySharingDialog");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const games: Item[] = [{ id: "g1", title: "One" }, { id: "g2", title: "Two", visibility: "friends" }, { id: "g3", title: "Three" }];

const fields: MemorySharingState["fields"] = {
  games: [
    { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
    { field: "hours", key: "hours", locked: false, defaultFriends: true, defaultPublic: false },
  ],
  books: [],
  movies: [],
};

function setup(init: Partial<MemorySharingState> = {}) {
  const store = memorySharingStore({ fields, ...init });
  const setVisibility = vi.fn(async (_ids: string[], _v: string, save: () => Promise<void>) => save());
  const actions = { setVisibility };
  render(
    <CollectionContext.Provider
      value={{
        collection: "games", cfg: COLLECTIONS.games, data: { ...initialCollectionState, status: "ready", items: games, full: true }, items: games,
        actions: actions as never, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
        month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
      }}
    >
      <LibrarySharingDialog store={store} onClose={vi.fn()} />
    </CollectionContext.Provider>,
  );
  return { store, setVisibility };
}

const box = (field: RegExp, audience: "Friends" | "Public") =>
  screen.getByLabelText<HTMLInputElement>(new RegExp(`^${field.source}.*\\(${audience}\\)$`));

describe("LibrarySharingDialog", () => {
  it("shows the suggested fields while nothing is saved", async () => {
    setup();
    await screen.findByText("Always shown: Title");
    expect(box(/Score/, "Friends").checked).toBe(true);
    expect(box(/Score/, "Public").checked).toBe(true);
    expect(box(/Hours/, "Friends").checked).toBe(true);
    expect(box(/Hours/, "Public").checked).toBe(false);
    expect(screen.getByText(/Not saved yet/)).toBeTruthy();
  });

  it("shows the Your card section once loaded", async () => {
    setup();
    await screen.findByText("Your card");
    await screen.findByText("Stats on your card");
    screen.getByRole("button", { name: "Save card" });
  });

  it("saves both audiences' rules", async () => {
    const { store } = setup();
    await screen.findByText(/Not saved yet/);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("status");
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
  });

  it("saves the suggested rules before the first default visibility", async () => {
    const { store } = setup();
    await screen.findByText(/Not saved yet/);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name: "Friends" }));
    await waitFor(() => expect(store.state.settings.games).toBe("friends"));
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("shows the notice for a private profile only", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Open Settings" }));
    expect(openSettings).toHaveBeenCalledWith("profile");
    cleanup();
    setup({ profile: { userId: "me", handle: "me_user", displayName: null, isPublic: true } });
    await screen.findByText("Your profile is public.");
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  });

  it("bulk change asks first, then calls setVisibility with every id", async () => {
    const { setVisibility, store } = setup();
    await screen.findByText("3 items: 2 only me · 1 friends · 0 public");
    fireEvent.click(screen.getByRole("button", { name: "Make all Public" }));
    expect(setVisibility).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(setVisibility).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Make all Public" }));
    screen.getByText("Make all 3 items visible to Public?");
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setVisibility).toHaveBeenCalledWith(["g1", "g2", "g3"], "public", expect.any(Function)));
    await waitFor(() => expect(store.state.visibility["games/g2"]).toBe("public"));
    // The first share saved the suggested rules.
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("changes nothing when saving the suggested rules fails", async () => {
    const { setVisibility, store } = setup();
    await screen.findByText(/Not saved yet/);
    store.setShareRules = async () => {
      throw { message: "rules failed" };
    };
    fireEvent.click(screen.getByRole("button", { name: "Make all Friends" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("rules failed");
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name: "Public" }));
    await screen.findByText("rules failed");
    expect(setVisibility).not.toHaveBeenCalled();
    expect(store.state.settings.games).toBeUndefined();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
