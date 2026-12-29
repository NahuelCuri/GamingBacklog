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
import type { CollectionCtx } from "./CollectionContext";
import type { ModalState } from "./ItemModal";

vi.mock("@/lib/sharing/useSharing", async (orig) => ({ ...(await orig<typeof import("@/lib/sharing/useSharing")>()), useSharingStore: () => null }));

afterEach(cleanup);

type Key = "games" | "books" | "expenses";

/** Imported per call, so a test can start from fresh modules. */
async function setup(key: Key, item: Item, save = vi.fn(async () => {})) {
  const { ItemModal } = await import("./ItemModal");
  const { CollectionContext } = await import("./CollectionContext");
  function Form() {
    const [modal, setModal] = useState<ModalState | null>(() => ({ mode: "edit", draft: draftFromItem(COLLECTIONS[key], item) }));
    return modal && <ItemModal modal={modal} setModal={setModal} onClose={vi.fn()} />;
  }
  const ctx: CollectionCtx = {
    collection: key, cfg: COLLECTIONS[key], data: { ...initialCollectionState, status: "ready", items: [item], full: true }, items: [item],
    actions: { save } as unknown as CollectionCtx["actions"], goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
  };
  render(
    <CollectionContext.Provider value={ctx}>
      <Form />
    </CollectionContext.Provider>,
  );
  return save;
}

const reviewField = COLLECTIONS.games.detail.reviewField;
const bold = () => screen.queryAllByRole("button", { name: "Bold" });
/** The first load of the editor's modules can take seconds when every test file runs at once. */
const SLOW = { timeout: 10_000 };

describe("item form: review editor", () => {
  it("has its buttons once for a book, by the review and not the synopsis", async () => {
    await setup("books", { id: "b1", title: "Book" });
    expect(await screen.findAllByRole("button", { name: "Spoiler" }, SLOW)).toHaveLength(1);
    expect(bold()).toHaveLength(1);
  });

  it("isn't used for expenses", async () => {
    await setup("expenses", { id: "e1", title: "x" });
    expect(screen.queryByRole("button", { name: "Spoiler" })).toBeNull();
    expect(bold()).toHaveLength(0);
  });

  it("saves an untouched review as it was", async () => {
    const review = "* one\n\n>!two!<>!three!<";
    const save = await setup("games", { id: "g1", title: "Game", status: "playing", [reviewField]: review });
    await screen.findByRole("button", { name: "Bold" }, SLOW);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ [reviewField]: review }));
  });

  it("leaves a working text box if the editor can't load", async () => {
    vi.resetModules();
    vi.doMock("./ReviewEditor", () => {
      throw new Error("offline");
    });
    const save = await setup("games", { id: "g1", title: "Game", status: "playing", [reviewField]: "old" });
    const box = screen.getByDisplayValue<HTMLTextAreaElement>("old");
    await vi.dynamicImportSettled();
    fireEvent.change(box, { target: { value: "new" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ [reviewField]: "new" }));
    expect(box.isConnected).toBe(true);
    expect(bold()).toHaveLength(0);
    vi.doUnmock("./ReviewEditor");
  });
});
