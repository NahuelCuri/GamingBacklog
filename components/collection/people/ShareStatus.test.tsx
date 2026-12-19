// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memorySharingStore, type MemorySharingState, type Profile } from "@/lib/sharing/store";
import { useLibrarySharing } from "@/lib/sharing/useSharing";
import { usd } from "@/lib/spending";
import { CollectionContext, type CollectionCtx } from "../CollectionContext";

const openSettings = vi.fn();
vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => ({ libs: ["games"], navigate: vi.fn(), openSettings }) }));

const { ShareStatus } = await import("./ShareStatus");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const allPrivate: Item[] = [{ id: "g1", title: "One" }, { id: "g2", title: "Two", visibility: "private" }, { id: "g3", title: "Three" }];
const mixed: Item[] = [{ id: "g1", title: "One" }, { id: "g2", title: "Two", visibility: "friends" }, { id: "g3", title: "Three", visibility: "public" }];

const fields: MemorySharingState["fields"] = {
  games: [
    { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
    { field: "hours", key: "hours", locked: false, defaultFriends: true, defaultPublic: false },
  ],
  books: [],
  movies: [],
};

const publicProfile: Profile = { userId: "me", handle: "me_user", displayName: null, isPublic: true };

function Harness({ store }: { store: ReturnType<typeof memorySharingStore> }) {
  const lib = useLibrarySharing(store, "games");
  return <ShareStatus store={store} c="games" lib={lib} />;
}

function setup(items: Item[], init: Partial<MemorySharingState> = {}) {
  const store = memorySharingStore({ fields, ...init });
  const setVisibility = vi.fn(async (_ids: string[], _v: string, save: () => Promise<void>) => save());
  const value: CollectionCtx = {
    collection: "games", cfg: COLLECTIONS.games, data: { ...initialCollectionState, status: "ready", items, full: true }, items,
    actions: { setVisibility } as never, goals: null, money: usd, isMobile: false, peopleAvailable: true, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
  };
  render(
    <CollectionContext.Provider value={value}>
      <Harness store={store} />
    </CollectionContext.Provider>,
  );
  return { store, setVisibility };
}

describe("ShareStatus", () => {
  it("offers Share with friends when friends see none, and asks first", async () => {
    const { setVisibility } = setup(allPrivate);
    await screen.findByText("Friends see none of your 3 games: all are Only me.");
    fireEvent.click(screen.getByRole("button", { name: "Share with friends" }));
    screen.getByText("Make all 3 games visible to Friends?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(setVisibility).not.toHaveBeenCalled();
    screen.getByRole("button", { name: "Share with friends" });
  });

  it("saves the suggested rules, then makes every item visible to friends", async () => {
    const { setVisibility, store } = setup(allPrivate);
    await screen.findByText("Friends see none of your 3 games: all are Only me.");
    fireEvent.click(screen.getByRole("button", { name: "Share with friends" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setVisibility).toHaveBeenCalledWith(["g1", "g2", "g3"], "friends", expect.any(Function)));
    await waitFor(() => expect(store.state.visibility["games/g2"]).toBe("friends"));
    expect(store.state.rules.games.friends.slice().sort()).toEqual(["hours", "score"]);
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("changes nothing when saving the suggested rules fails", async () => {
    const { setVisibility, store } = setup(allPrivate);
    await screen.findByText("Friends see none of your 3 games: all are Only me.");
    store.setShareRules = async () => {
      throw { message: "rules failed" };
    };
    fireEvent.click(screen.getByRole("button", { name: "Share with friends" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("rules failed");
    expect(setVisibility).not.toHaveBeenCalled();
    expect(store.state.visibility["games/g2"]).toBeUndefined();
  });

  it("says how many friends see when it's more than none, with no Share button", async () => {
    setup(mixed, { rules: { games: { friends: ["score"], public: [] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } } });
    await screen.findByText("Friends see 2 of your 3 games.");
    expect(screen.queryByRole("button", { name: "Share with friends" })).toBeNull();
    expect(screen.queryByText(/They see only titles/)).toBeNull();
  });

  it("with nothing chosen yet, says they see only titles and links to Settings", async () => {
    setup(mixed);
    await screen.findByText(/They see only titles: nothing else is chosen yet\./);
    fireEvent.click(screen.getByRole("button", { name: "Choose what they see" }));
    expect(openSettings).toHaveBeenCalledWith("sharing");
  });

  it("counts visitors for a public profile, and explains a private one", async () => {
    setup(mixed, { profile: publicProfile });
    await screen.findByText("Visitors see 1 of your 3 games.");
    cleanup();
    setup(mixed);
    await screen.findByText(/Your profile is private, so visitors see nothing\./);
    fireEvent.click(screen.getByRole("button", { name: "Profile settings" }));
    expect(openSettings).toHaveBeenCalledWith("profile");
  });

  it("Change all asks with the wording, then calls setVisibility", async () => {
    const { setVisibility, store } = setup(mixed);
    const summary = await screen.findByText("Change all 3 games");
    fireEvent.click(summary);
    screen.getByText("3 games: 1 only me · 1 friends · 1 public");
    fireEvent.click(screen.getByRole("button", { name: "Make all Public" }));
    screen.getByText("Make all 3 games visible to Public?");
    expect(setVisibility).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setVisibility).toHaveBeenCalledWith(["g1", "g2", "g3"], "public", expect.any(Function)));
    await waitFor(() => expect(store.state.visibility["games/g2"]).toBe("public"));
    expect(store.state.rules.games.public).toEqual(["score"]);
  });

  it("shows only a line for an empty library", async () => {
    setup([]);
    await screen.findByText("Nothing in this library yet.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/Friends see/)).toBeNull();
  });
});
