// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { draftFromItem } from "@/lib/collection";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { usd } from "@/lib/spending";
import { CollectionContext } from "./CollectionContext";
import type { ModalState } from "./ItemModal";

vi.mock("@/lib/sharing/useSharing", async (orig) => ({ ...(await orig<typeof import("@/lib/sharing/useSharing")>()), useSharingStore: () => null }));

const { ItemModal } = await import("./ItemModal");

afterEach(cleanup);

function Form({ cfgKey, item }: { cfgKey: "games" | "books" | "expenses"; item: Item }) {
  const [modal, setModal] = useState<ModalState | null>(() => ({ mode: "edit", draft: draftFromItem(COLLECTIONS[cfgKey], item) }));
  return modal && <ItemModal modal={modal} setModal={setModal} onClose={vi.fn()} />;
}

function setup(key: "games" | "books" | "expenses", item: Item) {
  render(
    <CollectionContext.Provider
      value={{
        collection: key, cfg: COLLECTIONS[key], data: { ...initialCollectionState, status: "ready", items: [item], full: true }, items: [item],
        actions: null, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
        month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
      }}
    >
      <Form cfgKey={key} item={item} />
    </CollectionContext.Provider>,
  );
}

const reviewField = COLLECTIONS.games.detail.reviewField;

describe("item form: Spoiler button", () => {
  it("wraps the selected words, and unwraps them when pressed again", () => {
    setup("games", { id: "g1", title: "Game", status: "playing", [reviewField]: "The butler did it" });
    const box = screen.getByDisplayValue<HTMLTextAreaElement>("The butler did it");
    box.setSelectionRange(4, 10);

    fireEvent.click(screen.getByRole("button", { name: "Spoiler" }));
    expect(box.value).toBe("The >!butler!< did it");
    expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("butler");
    expect(document.activeElement).toBe(box);

    fireEvent.click(screen.getByRole("button", { name: "Spoiler" }));
    expect(box.value).toBe("The butler did it");
    expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("butler");
  });

  it("is there once for a book, by the review and not the synopsis", () => {
    setup("books", { id: "b1", title: "Book" });
    expect(screen.getAllByRole("button", { name: "Spoiler" })).toHaveLength(1);
  });

  it("isn't offered for expenses", () => {
    setup("expenses", { id: "e1", title: "x" });
    expect(screen.queryByRole("button", { name: "Spoiler" })).toBeNull();
  });
});
