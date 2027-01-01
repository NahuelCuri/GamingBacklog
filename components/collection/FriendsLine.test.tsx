// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { currentMonthKey } from "@/lib/collection";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE, type UrlState } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memoryProfileReader, memorySharingStore, type Friend, type ProfileReader, type SharingStore } from "@/lib/sharing/store";
import { useFriendItems } from "@/lib/sharing/useSharing";
import { usd } from "@/lib/spending";
import { seed } from "@/tests/seeds";
import { CollectionContext, type CollectionCtx } from "./CollectionContext";
import { LibraryView } from "./LibraryView";

afterEach(cleanup);

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));

const mine: Item[] = [
  { id: "m1", title: "Hades", status: "backlog" },
  { id: "m2", title: "Alone", status: "backlog" },
];

const friend = (userId: string, displayName: string | null): Friend => ({ userId, handle: userId + "_x", displayName, status: "accepted", incoming: false });
const theirs = (ownerId: string, item: Item) => ({ ownerId, collection: "games" as const, audience: "friends" as const, item });

function sources(friends: Friend[], items: Record<string, Item>) {
  return {
    store: memorySharingStore({ friends }),
    reader: memoryProfileReader({ items: Object.fromEntries(Object.entries(items).map(([id, item]) => [id, [theirs(id, item)]])) }),
  };
}

const ana = () =>
  sources([friend("ana", "Ana")], {
    ana: { id: "a1", title: "hades", status: "played", score: 9, platform: "Switch", review: "Great. >!He gets out!<." },
  });

function renderLibrary(key: CollectionKey, items: Item[], shared?: { store: SharingStore; reader: ProfileReader }) {
  const ctx: CollectionCtx = {
    collection: key, cfg: COLLECTIONS[key], data: { ...initialCollectionState, status: "ready", items, full: true }, items,
    actions: null, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: currentMonthKey(), setMonth: () => {}, openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
  };
  function Harness() {
    const [url, setUrlState] = useState<UrlState>(DEFAULT_URL_STATE);
    const friendItems = useFriendItems(shared?.store ?? null, shared?.reader ?? null, shared ? "games" : null);
    const setUrl = (p: Partial<UrlState> | ((s: UrlState) => Partial<UrlState>)) => setUrlState((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) }));
    return (
      <CollectionContext.Provider value={{ ...ctx, url, setUrl, friendItems: shared ? friendItems : undefined }}>
        <LibraryView />
      </CollectionContext.Provider>
    );
  }
  render(<Harness />);
}

const row = (title: string) => screen.getByRole("button", { name: title });
const nameButton = (name: string) => screen.findByRole("button", { name: `See ${name}'s card for Hades` });
const anyName = () => screen.queryByRole("button", { name: /'s card for/ });
const open = async (title: string) => {
  await act(async () => {
    fireEvent.click(row(title));
  });
};

describe("friends line", () => {
  it("appears once the first row opens, not before, and only for items a friend has", async () => {
    const s = ana();
    const asked = vi.spyOn(s.store, "friends");
    renderLibrary("games", mine, s);
    expect(asked).not.toHaveBeenCalled();
    expect(anyName()).toBeNull();

    await open("Alone");
    expect(asked).toHaveBeenCalledTimes(1);
    expect(anyName()).toBeNull();

    await open("Hades");
    const name = await nameButton("Ana");
    expect(name.getAttribute("aria-haspopup")).toBe("dialog");
    expect(name.closest("p")!.textContent).toBe("Ana played this, 9/10");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("shows nothing while loading", async () => {
    const s = ana();
    vi.spyOn(s.reader, "sharedItemsOf").mockImplementation(() => new Promise(() => {}));
    renderLibrary("games", mine, s);
    await open("Hades");
    expect(anyName()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows nothing after an error", async () => {
    const s = ana();
    const read = vi.spyOn(s.reader, "sharedItemsOf").mockRejectedValue(new Error("offline"));
    renderLibrary("games", mine, s);
    await open("Hades");
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(anyName()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows nothing in a library without friends' items (expenses)", async () => {
    const tx = seed("expenses").map((t) => ({ ...t, date: currentMonthKey() + "-01" })).slice(0, 1);
    renderLibrary("expenses", tx);
    const first = screen.getAllByRole("button").find((b) => b.getAttribute("aria-controls")?.startsWith("detail-"))!;
    await act(async () => {
      fireEvent.click(first);
    });
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(anyName()).toBeNull();
  });

  it("gives a score only for the friends who share one", async () => {
    const s = sources([friend("ana", "Ana"), friend("bea", "Bea")], {
      ana: { id: "a1", title: "Hades", status: "played", score: 7.5 },
      bea: { id: "b1", title: "Hades", status: "playing" },
    });
    renderLibrary("games", mine, s);
    await open("Hades");
    const name = await nameButton("Ana");
    expect(name.closest("p")!.textContent).toBe("Ana played this, 7.5/10 · Bea is playing this");
    // Not part of the name.
    expect(name.textContent).toBe("Ana");
  });

  it("names two friends, then shows the rest and focuses the first of them", async () => {
    const people = ["Ana", "Bea", "Cal", "Dee"];
    const s = sources(
      people.map((n) => friend(n.toLowerCase(), n)),
      Object.fromEntries(people.map((n) => [n.toLowerCase(), { id: n, title: "Hades", status: "played" }])),
    );
    renderLibrary("games", mine, s);
    await open("Hades");
    const line = (await nameButton("Ana")).closest("p")!;
    expect(line.textContent).toBe("Ana played this · Bea played this · +2 more");
    fireEvent.click(within(line).getByRole("button", { name: "+2 more" }));
    expect(line.textContent).toBe("Ana played this · Bea played this · Cal played this · Dee played this");
    expect(document.activeElement).toBe(await nameButton("Cal"));
  });

  it("opens the friend's card with what they share, and closes back to the open row", async () => {
    renderLibrary("games", mine, ana());
    await open("Hades");
    const name = await nameButton("Ana");
    name.focus();
    fireEvent.click(name);

    const dialog = screen.getByRole("dialog", { name: "Ana's card for hades" });
    const card = within(dialog);
    expect(card.getByRole("heading", { level: 2, name: "hades" })).toBeTruthy();
    expect(card.getByText("@ana_x")).toBeTruthy();
    expect(card.getByText("Played")).toBeTruthy();
    expect(card.getByText("9")).toBeTruthy();
    expect(card.getByText("Switch")).toBeTruthy();
    expect(card.getByRole("button", { name: "Spoiler, show" }).textContent).toBe("He gets out");
    // Their words, not mine.
    expect(card.getByText("Review")).toBeTruthy();
    expect(card.queryByText("My thoughts")).toBeNull();
    // Not shared: no label, no dash.
    for (const label of ["Tags", "Release", "Price", "Owned"]) expect(card.queryByText(label)).toBeNull();
    expect(card.queryByText("—")).toBeNull();
    expect(card.getByRole("link", { name: "See their library" }).getAttribute("href")).toBe("/GamingBacklog/u/?h=ana_x&t=games");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row("Hades").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(name);
  });

  it("says so when a friend only shares the title", async () => {
    renderLibrary("games", mine, sources([friend("bo", null)], { bo: { id: "b1", title: "Hades" } }));
    await open("Hades");
    const name = await nameButton("@bo_x");
    expect(name.closest("p")!.textContent).toBe("@bo_x has this");
    fireEvent.click(name);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("@bo_x only shares the title.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
