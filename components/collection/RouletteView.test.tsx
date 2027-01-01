// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { currentMonthKey } from "@/lib/collection";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memoryProfileReader, memorySharingStore, type ProfileReader, type SharingStore } from "@/lib/sharing/store";
import { useFriendItems } from "@/lib/sharing/useSharing";
import { usd } from "@/lib/spending";
import { CollectionContext, type CollectionCtx } from "./CollectionContext";
import { RouletteView } from "./RouletteView";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));

// Reduced motion: the spin lands at once.
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mine: Item[] = [
  { id: "m1", title: "Hades", status: "backlog" },
  { id: "m2", title: "Alone", status: "backlog" },
];

function ana() {
  return {
    store: memorySharingStore({ friends: [{ userId: "ana", handle: "ana_x", displayName: "Ana", status: "accepted", incoming: false }] }),
    reader: memoryProfileReader({
      items: { ana: [{ ownerId: "ana", collection: "games", audience: "friends", item: { id: "a1", title: "hades", status: "played", score: 9 } }] },
    }),
  };
}

function renderRoulette(shared?: { store: SharingStore; reader: ProfileReader }) {
  const ctx: CollectionCtx = {
    collection: "games", cfg: COLLECTIONS.games, data: { ...initialCollectionState, status: "ready", items: mine, full: true }, items: mine,
    actions: null, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: currentMonthKey(), setMonth: () => {}, openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
  };
  function Harness() {
    const friendItems = useFriendItems(shared?.store ?? null, shared?.reader ?? null, shared ? "games" : null);
    return (
      <CollectionContext.Provider value={{ ...ctx, friendItems: shared ? friendItems : undefined }}>
        <RouletteView />
      </CollectionContext.Provider>
    );
  }
  render(<Harness />);
}

/** Spins and lands on the item at `at` in the pool. */
async function spin(at: 0 | 1, button = "Spin") {
  vi.spyOn(Math, "random").mockReturnValue(at === 0 ? 0 : 0.99);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: button }));
  });
}

const winner = (title: string) => screen.getByText(`Winner: ${title}`);
const nameButton = () => screen.findByRole("button", { name: "See Ana's card for Hades" });
const anyName = () => screen.queryByRole("button", { name: /'s card for/ });

describe("friends line in the roulette", () => {
  it("loads on the first spin, not before", async () => {
    const s = ana();
    const asked = vi.spyOn(s.store, "friends");
    renderRoulette(s);
    expect(asked).not.toHaveBeenCalled();

    await spin(0);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("shows for a winner a friend has, and not for one nobody has", async () => {
    renderRoulette(ana());
    await spin(0);
    winner("Hades");
    expect((await nameButton()).closest("p")!.textContent).toContain("Ana played this");

    await spin(1, "Spin again");
    winner("Alone");
    expect(anyName()).toBeNull();
  });

  it("opens the friend's card and returns to the same winner on Escape", async () => {
    renderRoulette(ana());
    await spin(0);
    const name = await nameButton();
    name.focus();
    fireEvent.click(name);
    const dialog = screen.getByRole("dialog", { name: "Ana's card for hades" });
    expect(within(dialog).getByText("Played")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    winner("Hades");
    expect(document.activeElement).toBe(name);
  });

  it("shows no line without friends' items", async () => {
    renderRoulette();
    await spin(0);
    winner("Hades");
    expect(anyName()).toBeNull();
  });

  it("loads once over two spins", async () => {
    const s = ana();
    const asked = vi.spyOn(s.store, "friends");
    const read = vi.spyOn(s.reader, "sharedItemsOf");
    renderRoulette(s);
    await spin(0);
    await nameButton();
    await spin(0, "Spin again");
    await waitFor(() => expect(anyName()).not.toBeNull());
    expect(asked).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
