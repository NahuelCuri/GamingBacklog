// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { draftFromItem, blankDraft } from "@/lib/collection";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memorySharingStore, type SharingStore } from "@/lib/sharing/store";
import { usd } from "@/lib/spending";
import { CollectionContext } from "./CollectionContext";
import type { ModalState } from "./ItemModal";

let current: SharingStore | null = null;
vi.mock("@/lib/sharing/useSharing", async (orig) => ({ ...(await orig<typeof import("@/lib/sharing/useSharing")>()), useSharingStore: () => current }));

const { ItemModal } = await import("./ItemModal");

afterEach(() => {
  cleanup();
  current = null;
});

const priv: Item = { id: "g1", title: "Secret", status: "playing", visibility: "private" };
const shared: Item = { id: "g2", title: "Shared", status: "playing", visibility: "friends" };

function setup(modal: ModalState, store: SharingStore | null, key: "games" | "expenses" = "games") {
  current = store;
  const items = [priv, shared];
  render(
    <CollectionContext.Provider
      value={{
        collection: key, cfg: COLLECTIONS[key], data: { ...initialCollectionState, status: "ready", items, full: true }, items,
        actions: null, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
        month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
      }}
    >
      <ItemModal modal={modal} setModal={vi.fn()} onClose={vi.fn()} />
    </CollectionContext.Provider>,
  );
}

const edit = (g: Item): ModalState => ({ mode: "edit", draft: draftFromItem(COLLECTIONS.games, g) });

describe("item form: Feature on my card", () => {
  it("features a saved item at once, then offers Remove", async () => {
    const store = memorySharingStore();
    await store.setCard("games", { featuredId: null, stats: ["count:"] });
    setup(edit(shared), store);
    fireEvent.click(await screen.findByRole("button", { name: "Feature on my card" }));
    await screen.findByText("Featured on your card");
    expect(await store.myCard("games")).toEqual({ featuredId: "g2", stats: ["count:"] });
    expect(screen.queryByText(/Only you can see this item/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await screen.findByRole("button", { name: "Feature on my card" });
    expect((await store.myCard("games"))?.featuredId).toBeNull();
  });

  it("hints that a private item isn't visible to friends", async () => {
    setup(edit(priv), memorySharingStore());
    await screen.findByRole("button", { name: "Feature on my card" });
    screen.getByText(/Only you can see this item\. Friends see your card's automatic pick/);
  });

  it("tells the user to save first when the item isn't in the database yet", async () => {
    const store = memorySharingStore();
    store.setCard = async () => "not_found";
    setup(edit(shared), store);
    fireEvent.click(await screen.findByRole("button", { name: "Feature on my card" }));
    await screen.findByText("Save the item first, then try again.");
  });

  it("shows nothing for a new item, without a sharing store, or for expenses", async () => {
    setup({ mode: "add", draft: blankDraft(COLLECTIONS.games) }, memorySharingStore());
    await waitFor(() => expect(screen.getByText("Visible to")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Feature on my card" })).toBeNull();
    cleanup();

    setup(edit(shared), null);
    expect(screen.queryByRole("button", { name: "Feature on my card" })).toBeNull();
    cleanup();

    setup({ mode: "edit", draft: draftFromItem(COLLECTIONS.expenses, { id: "e1", title: "x" }) }, memorySharingStore(), "expenses");
    expect(screen.queryByRole("button", { name: "Feature on my card" })).toBeNull();
  });
});
